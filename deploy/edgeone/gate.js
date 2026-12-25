// 访问密码(服务端门禁),与 Cloudflare 版 apps/web/worker.js 行为一致:
//   - ACCESS_PASSWORD 为空 = 相册公开;
//   - 解锁后下发 HttpOnly 签名 Cookie(30 天),改密码即全部失效。

import { GATE_REQUIRED } from './generated/config.js'

export const GATE_COOKIE = 'afm_gate'
const GATE_MAX_AGE = 30 * 24 * 3600
const encoder = new TextEncoder()

function hasPassword(env) {
  return typeof env?.ACCESS_PASSWORD === 'string' && env.ACCESS_PASSWORD.length > 0
}

/** 构建时设了密码(GATE_REQUIRED)但运行时读不到 = 配置出错,宁可全锁也不公开 */
export function gateEnabled(env) {
  return GATE_REQUIRED || hasPassword(env)
}

async function hmacHex(secret, message) {
  const key = await crypto.subtle.importKey('raw', encoder.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])
  const signature = await crypto.subtle.sign('HMAC', key, encoder.encode(message))
  return Array.from(new Uint8Array(signature), byte => byte.toString(16).padStart(2, '0')).join('')
}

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

export function json(data, init = {}) {
  const headers = new Headers(init.headers ?? {})
  headers.set('Content-Type', 'application/json; charset=utf-8')
  headers.set('Cache-Control', 'no-store')
  return new Response(JSON.stringify(data), { status: init.status ?? 200, headers })
}

export async function isUnlocked(request, env) {
  if (!gateEnabled(env)) {
    return true
  }
  if (!hasPassword(env)) {
    return false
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

export async function handleUnlock(request, env) {
  if (request.method !== 'POST') {
    return new Response('Method Not Allowed', { status: 405, headers: { Allow: 'POST' } })
  }
  const { isForm, password, returnTo } = await readUnlockRequest(request)
  const passed = !gateEnabled(env) || (password && hasPassword(env) && (await safeEqual(password, env.ACCESS_PASSWORD)))
  // EdgeOne 边缘函数里 setTimeout 会让脚本报错,所以这里不像 Cloudflare 版那样故意延迟
  if (!passed) {
    if (isForm) {
      return new Response(null, { status: 303, headers: new Headers({ 'Location': '/login?error=1', 'Cache-Control': 'no-store' }) })
    }
    return json({ ok: false }, { status: 401 })
  }
  const headers = { 'Cache-Control': 'no-store' }
  if (hasPassword(env)) {
    const exp = Math.floor(Date.now() / 1000) + GATE_MAX_AGE
    const token = `${exp}.${await hmacHex(env.ACCESS_PASSWORD, `gate:${exp}`)}`
    headers['Set-Cookie'] = `${GATE_COOKIE}=${token}; Max-Age=${GATE_MAX_AGE}; Path=/; HttpOnly; Secure; SameSite=Lax`
  }
  if (isForm) {
    return new Response(null, { status: 303, headers: new Headers({ ...headers, Location: safeReturnPath(returnTo) }) })
  }
  return json({ ok: true }, { headers })
}

export function handleLock() {
  return json({ ok: true }, {
    headers: { 'Set-Cookie': `${GATE_COOKIE}=; Max-Age=0; Path=/; HttpOnly; Secure; SameSite=Lax` },
  })
}
