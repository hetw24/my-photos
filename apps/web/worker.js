/* global HTMLRewriter */
// Cloudflare Worker: 静态资源(SPA) + /gd/[id] 图片代理 + 服务端访问密码
//
// /gd/{fileId}        原图字节
// /gd/{fileId}?w=600  Drive 自带缩略图渲染(私有文件亦可,携带 Bearer 拉取)
//
// 需要在 Worker 环境变量中配置:
//   GOOGLE_DRIVE_CLIENT_ID / GOOGLE_DRIVE_CLIENT_SECRET / GOOGLE_DRIVE_REFRESH_TOKEN
// (与本地 builder 使用的凭据一致;Photos Picker 的令牌不可用,需 google-drive:auth 获取)
//
// 可选:ACCESS_PASSWORD(Worker Secret)= 访问密码。设置后整站上锁,校验在服务端完成:
//   - 没解锁的访客拿到的首页里照片清单是空的,/gd/* 和 /thumbs/* 一律 401;
//   - POST /api/access-gate/unlock 校验密码,通过后下发 HttpOnly 签名 Cookie(30 天);
//   - 改密码 = 换签名密钥,所有已登录的浏览器自动失效。
// 不设置则相册公开,行为与以前一致。

const OAUTH_TOKEN_URL = 'https://oauth2.googleapis.com/token'

// 浏览器按 max-age 缓存 7 天;CF 边缘(Cache API 按 s-maxage 过期)缓存 365 天,
// 配合定时预热任务让边缘长期保持热态,避免不常访问导致的冷缓存慢加载
// (同一 fileId 的图片内容基本不变,长缓存不会导致换图看不到)
const CACHE_CONTROL = 'public, max-age=604800, s-maxage=31536000'

let cachedToken = null

async function getAccessToken(env) {
  if (cachedToken && cachedToken.expiresAt > Date.now() + 60_000) {
    return cachedToken.accessToken
  }

  const response = await fetch(OAUTH_TOKEN_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      client_id: env.GOOGLE_DRIVE_CLIENT_ID,
      client_secret: env.GOOGLE_DRIVE_CLIENT_SECRET,
      refresh_token: env.GOOGLE_DRIVE_REFRESH_TOKEN,
      grant_type: 'refresh_token',
    }),
  })

  if (!response.ok) {
    return null
  }

  const data = await response.json()
  if (!data.access_token) {
    return null
  }

  cachedToken = {
    accessToken: data.access_token,
    expiresAt: Date.now() + (data.expires_in ?? 3600) * 1000,
  }
  return cachedToken.accessToken
}

function imageResponse(response, cacheControl) {
  const headers = new Headers()
  headers.set('Content-Type', response.headers.get('content-type') ?? 'image/jpeg')
  headers.set('Cache-Control', cacheControl)
  return new Response(response.body, { status: 200, headers })
}

async function handleGd(request, env, ctx, fileId) {
  if (!fileId || !/^[\w-]+$/.test(fileId)) {
    return new Response('Bad request', { status: 400 })
  }

  // 边缘缓存命中则直接返回,完全不再触碰 Google
  const cache = caches.default
  const cacheKey = new Request(request.url, { method: 'GET' })
  const hit = await cache.match(cacheKey)
  if (hit) {
    return hit
  }

  const accessToken = await getAccessToken(env)
  if (!accessToken) {
    return new Response('Drive credentials are not configured or invalid', { status: 500 })
  }

  const width = new URL(request.url).searchParams.get('w')
  let response = null

  if (width && /^\d{1,4}$/.test(width)) {
    // Drive 自带缩略图:先取短时效 thumbnailLink,再携带凭证拉取
    const metaResponse = await fetch(
      `https://www.googleapis.com/drive/v3/files/${fileId}?fields=thumbnailLink`,
      { headers: { Authorization: `Bearer ${accessToken}` } },
    )
    if (metaResponse.ok) {
      const meta = await metaResponse.json()
      if (meta.thumbnailLink) {
        const sized = meta.thumbnailLink.replace(/=s\d+$/, `=s${Math.min(Number.parseInt(width, 10) * 2, 2200)}`)
        const thumb = await fetch(sized, { headers: { Authorization: `Bearer ${accessToken}` } })
        if (thumb.ok) {
          response = imageResponse(thumb, CACHE_CONTROL)
        }
      }
    }
    // 缩略图不可用时回退为原图
  }

  if (!response) {
    const file = await fetch(
      `https://www.googleapis.com/drive/v3/files/${fileId}?alt=media`,
      { headers: { Authorization: `Bearer ${accessToken}` } },
    )

    if (!file.ok) {
      return new Response('Not found', { status: file.status === 404 ? 404 : 502 })
    }

    response = imageResponse(file, CACHE_CONTROL)
  }

  // 写入边缘缓存(异步,不阻塞响应);错误响应不缓存
  ctx.waitUntil(cache.put(cacheKey, response.clone()))

  return response
}

// ---------------- 访问密码(服务端门禁) ----------------

const GATE_COOKIE = 'afm_gate'
const GATE_MAX_AGE = 30 * 24 * 3600 // 30 天
const EMPTY_MANIFEST = '{"version":"v10","data":[],"cameras":[],"lenses":[]}'
const encoder = new TextEncoder()

function gateEnabled(env) {
  return typeof env.ACCESS_PASSWORD === 'string' && env.ACCESS_PASSWORD.length > 0
}

async function hmacHex(secret, message) {
  const key = await crypto.subtle.importKey('raw', encoder.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])
  const signature = await crypto.subtle.sign('HMAC', key, encoder.encode(message))
  return Array.from(new Uint8Array(signature), byte => byte.toString(16).padStart(2, '0')).join('')
}

/** 长度无关的常量时间比较,避免按响应时间逐位猜测 */
async function safeEqual(a, b) {
  const [ha, hb] = await Promise.all([
    crypto.subtle.digest('SHA-256', encoder.encode(a)),
    crypto.subtle.digest('SHA-256', encoder.encode(b)),
  ])
  const va = new Uint8Array(ha)
  const vb = new Uint8Array(hb)
  let diff = 0
  for (let i = 0; i < va.length; i++) {
    diff |= va[i] ^ vb[i]
  }
  return diff === 0
}

function readCookie(request, name) {
  const header = request.headers.get('Cookie') ?? ''
  for (const part of header.split(';')) {
    const [key, ...rest] = part.trim().split('=')
    if (key === name) {
      return rest.join('=')
    }
  }
  return null
}

async function isUnlocked(request, env) {
  if (!gateEnabled(env)) {
    return true
  }
  const token = readCookie(request, GATE_COOKIE)
  if (!token) {
    return false
  }
  const [exp, signature] = token.split('.')
  if (!exp || !signature || Number(exp) * 1000 < Date.now()) {
    return false
  }
  return safeEqual(signature, await hmacHex(env.ACCESS_PASSWORD, `gate:${exp}`))
}

/** 表单提交的回跳地址只允许本站路径,并带时间戳避免内置浏览器复用旧页面 */
function safeReturnPath(value) {
  const path = typeof value === 'string' ? value : '/'
  const safe = path.startsWith('/') && !path.startsWith('//') && !path.startsWith('/login') ? path : '/'
  return `${safe}${safe.includes('?') ? '&' : '?'}_=${Date.now()}`
}

/** 读取解锁请求:前端用原生表单提交(微信等内置浏览器只有整页跳转时才可靠地保存 Cookie),也兼容 JSON */
async function readUnlockRequest(request) {
  const contentType = request.headers.get('content-type') ?? ''
  const text = await request.text()
  if (contentType.includes('application/x-www-form-urlencoded')) {
    const params = new URLSearchParams(text)
    return { isForm: true, password: params.get('password') ?? '', returnTo: params.get('return') ?? '/' }
  }
  try {
    return { isForm: false, password: String(JSON.parse(text).password ?? ''), returnTo: '/' }
  }
  catch {
    return { isForm: false, password: '', returnTo: '/' }
  }
}

async function handleUnlock(request, env) {
  if (request.method !== 'POST') {
    return new Response('Method Not Allowed', { status: 405, headers: { Allow: 'POST' } })
  }
  const { isForm, password, returnTo } = await readUnlockRequest(request)
  const passed = !gateEnabled(env) || (password && (await safeEqual(password, env.ACCESS_PASSWORD)))
  if (!passed) {
    // 失败统一慢半秒,拖慢暴力尝试
    await new Promise(resolve => setTimeout(resolve, 500))
    if (isForm) {
      return new Response(null, { status: 303, headers: { 'Location': '/login?error=1', 'Cache-Control': 'no-store' } })
    }
    return Response.json({ ok: false }, { status: 401, headers: { 'Cache-Control': 'no-store' } })
  }
  const headers = { 'Cache-Control': 'no-store' }
  if (gateEnabled(env)) {
    const exp = Math.floor(Date.now() / 1000) + GATE_MAX_AGE
    const token = `${exp}.${await hmacHex(env.ACCESS_PASSWORD, `gate:${exp}`)}`
    headers['Set-Cookie'] = `${GATE_COOKIE}=${token}; Max-Age=${GATE_MAX_AGE}; Path=/; HttpOnly; Secure; SameSite=Lax`
  }
  if (isForm) {
    return new Response(null, { status: 303, headers: { ...headers, Location: safeReturnPath(returnTo) } })
  }
  return Response.json({ ok: true }, { headers })
}

function handleLock() {
  return Response.json({ ok: true }, {
    headers: {
      'Cache-Control': 'no-store',
      'Set-Cookie': `${GATE_COOKIE}=; Max-Age=0; Path=/; HttpOnly; Secure; SameSite=Lax`,
    },
  })
}

/** 首页 HTML:告诉前端门禁状态;未解锁时把内嵌的照片清单换成空清单 */
function rewriteHtml(response, enabled, unlocked) {
  const state = JSON.stringify({ enabled, unlocked })
  let rewriter = new HTMLRewriter().on('head', {
    element(element) {
      element.prepend(`<script>window.__ACCESS_GATE__=${state}</script>`, { html: true })
    },
  })
  if (!unlocked) {
    rewriter = rewriter.on('script#manifest', {
      element(element) {
        element.setInnerContent(`window.__MANIFEST__ = ${EMPTY_MANIFEST};`, { html: true })
      },
    })
  }
  const rewritten = rewriter.transform(response)
  const headers = new Headers(rewritten.headers)
  // 同一个地址对不同访客内容不同,禁止任何共享缓存
  headers.set('Cache-Control', 'private, no-store')
  headers.append('Vary', 'Cookie')
  return new Response(rewritten.body, { status: rewritten.status, headers })
}

const PUBLIC_PREFIXES = ['/assets/', '/vendor/']

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url)
    const { pathname } = url

    // 带哈希的代码资源不含照片数据,直接放行
    if (PUBLIC_PREFIXES.some(prefix => pathname.startsWith(prefix))) {
      return env.ASSETS.fetch(request)
    }

    if (pathname === '/api/access-gate/unlock') {
      return handleUnlock(request, env)
    }
    if (pathname === '/api/access-gate/lock') {
      return handleLock()
    }

    const enabled = gateEnabled(env)
    const unlocked = await isUnlocked(request, env)

    const match = pathname.match(/^\/gd\/([\w-]+)$/)
    if (match) {
      if (request.method !== 'GET') {
        return new Response('Method Not Allowed', {
          status: 405,
          headers: { Allow: 'GET' },
        })
      }
      if (!unlocked) {
        return new Response('Unauthorized', { status: 401, headers: { 'Cache-Control': 'no-store' } })
      }
      return handleGd(request, env, ctx, match[1])
    }

    if (pathname.startsWith('/thumbs/') && !unlocked) {
      return new Response('Unauthorized', { status: 401, headers: { 'Cache-Control': 'no-store' } })
    }

    const response = await env.ASSETS.fetch(request)
    if (enabled && (response.headers.get('content-type') ?? '').includes('text/html')) {
      return rewriteHtml(response, enabled, unlocked)
    }
    return response
  },
}
