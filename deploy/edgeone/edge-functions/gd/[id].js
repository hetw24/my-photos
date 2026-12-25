// /gd/{fileId}        原图字节
// /gd/{fileId}?w=600  Drive 自带缩略图
// 与 Cloudflare 版 apps/web/worker.js 的 handleGd 一致;门禁已在 middleware.js 里检查过。
// 环境变量:GOOGLE_DRIVE_CLIENT_ID / GOOGLE_DRIVE_CLIENT_SECRET / GOOGLE_DRIVE_REFRESH_TOKEN

const OAUTH_TOKEN_URL = 'https://oauth2.googleapis.com/token'
// 浏览器缓存 7 天;边缘缓存 1 年(同一 fileId 内容基本不变)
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
    }).toString(),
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

function imageResponse(response) {
  const headers = new Headers({})
  headers.set('Content-Type', response.headers.get('content-type') ?? 'image/jpeg')
  headers.set('Cache-Control', CACHE_CONTROL)
  return new Response(response.body, { status: 200, headers })
}

function edgeCache() {
  try {
    return globalThis.caches?.default ?? null
  }
  catch {
    return null
  }
}

export async function onRequestGet(context) {
  const { request, env, params } = context
  const fileId = Array.isArray(params.id) ? params.id[0] : params.id
  if (!fileId || !/^[\w-]+$/.test(fileId)) {
    return new Response('Bad request', { status: 400 })
  }

  const cache = edgeCache()
  const cacheKey = new Request(request.url, { method: 'GET' })
  if (cache) {
    try {
      const hit = await cache.match(cacheKey)
      if (hit) {
        return hit
      }
    }
    catch {}
  }

  const accessToken = await getAccessToken(env)
  if (!accessToken) {
    return new Response('Drive credentials are not configured or invalid', { status: 500 })
  }

  const width = new URL(request.url).searchParams.get('w')
  let response = null

  if (width && /^\d{1,4}$/.test(width)) {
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
          response = imageResponse(thumb)
        }
      }
    }
  }

  if (!response) {
    const file = await fetch(
      `https://www.googleapis.com/drive/v3/files/${fileId}?alt=media`,
      { headers: { Authorization: `Bearer ${accessToken}` } },
    )
    if (!file.ok) {
      return new Response('Not found', { status: file.status === 404 ? 404 : 502 })
    }
    response = imageResponse(file)
  }

  if (cache) {
    try {
      context.waitUntil(cache.put(cacheKey, response.clone()))
    }
    catch {}
  }
  return response
}
