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
  const headers = new Headers(init.headers)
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

export async function handleUnlock(request, env) {
  if (request.method !== 'POST') {
    return new Response('Method Not Allowed', { status: 405, headers: { Allow: 'POST' } })
  }
  if (!gateEnabled(env)) {
    return json({ ok: true })
  }
  let password = ''
  try {
    password = String((await request.json()).password ?? '')
  }
  catch {}
  if (!password || !hasPassword(env) || !(await safeEqual(password, env.ACCESS_PASSWORD))) {
    try {
      await new Promise(resolve => setTimeout(resolve, 500))
    }
    catch {}
    return json({ ok: false }, { status: 401 })
  }
  const exp = Math.floor(Date.now() / 1000) + GATE_MAX_AGE
  const token = `${exp}.${await hmacHex(env.ACCESS_PASSWORD, `gate:${exp}`)}`
  return json({ ok: true }, {
    headers: { 'Set-Cookie': `${GATE_COOKIE}=${token}; Max-Age=${GATE_MAX_AGE}; Path=/; HttpOnly; Secure; SameSite=Lax` },
  })
}

export function handleLock() {
  return json({ ok: true }, {
    headers: { 'Set-Cookie': `${GATE_COOKIE}=; Max-Age=0; Path=/; HttpOnly; Secure; SameSite=Lax` },
  })
}
