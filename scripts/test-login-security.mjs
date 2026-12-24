#!/usr/bin/env node
/**
 * 本地登录安全自测脚本（仅用于测试你自己拥有/自托管的服务）
 *
 * 用法：
 *   node scripts/test-login-security.mjs                     # 离线测试：config.json 静态门禁密码强度
 *   node scripts/test-login-security.mjs --online            # 在线测试（默认 127.0.0.1:1924）
 *   node scripts/test-login-security.mjs --online --url http://127.0.0.1:1924
 *   node scripts/test-login-security.mjs --online --email test@example.com --password Test1234!
 *
 * 说明：
 * - 离线部分：对 config.json → accessGate.password（SHA-256 hex）跑一个内置的小型弱口令表，
 *   并检查是否有静态站通用的技术性绕过。零网络请求。
 * - 在线部分：只对本地回环地址发起少量低频请求：安全响应头、未认证时 /api/auth/session
 *   是否泄露信息、错误密码是否返回 4xx 而非 5xx、连续错误尝试是否触发限速(429)。
 * - 默认拒绝任何非 localhost 的目标；没有提供 --allow-remote 之外的方式放行远程地址。
 *   该脚本定位是日常自测，不是渗透测试工具——弱口令表刻意保持很小。
 */

import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

// ---------- 小型内置弱口令表（自测规模，不是爆破工具） ----------
const WEAK_PASSWORDS = [
  'password', '123456', '123456789', 'qwerty', '111111',
  '123123', 'admin', 'admin123', 'letmein', 'password1',
  '12345678', 'abc123', 'iloveyou', '000000', 'dragon',
  'sunshine', 'princess', 'football', 'welcome', 'root',
]

// 站点常见默认值（站主没改就用这些词占位的规律）
const SITE_HINT_SUFFIXES = ['123', '1234', '2024', '2025', '2026', '!', '666']
const SITE_NAME_KEY = 'afilmory'

const sha256 = (value) => createHash('sha256').update(value).digest('hex')

const ok = (msg) => console.log(`  \x1b[32m✔\x1b[0m ${msg}`)
const warn = (msg) => console.log(`  \x1b[31m✖\x1b[0m ${msg}`)
const info = (msg) => console.log(`  \x1b[36mℹ\x1b[0m ${msg}`)
const section = (title) => console.log(`\n=== ${title} ===`)

// ---------- 解析 CLI 参数 ----------
const args = process.argv.slice(2)
const getArg = (name) => {
  const idx = args.indexOf(name)
  if (idx === -1) return undefined
  return args[idx + 1] ?? true
}
const hasFlag = (name) => args.includes(name)

const repoRoot = resolve(import.meta.dirname, '..')
const online = hasFlag('--online')
const explicitUrl = typeof getArg('--url') === 'string' ? getArg('--url') : undefined
const testEmail = typeof getArg('--email') === 'string' ? getArg('--email') : undefined
const testPassword = typeof getArg('--password') === 'string' ? getArg('--password') : undefined
const allowRemote = hasFlag('--allow-remote')

// ============================================================
// Part 1 — 离线测试：config.json 静态访问门禁
// ============================================================
function testStaticAccessGate() {
  section('1. config.json 静态访问门禁（离线，无网络请求）')

  let config
  try {
    config = JSON.parse(readFileSync(resolve(repoRoot, 'config.json'), 'utf8'))
  }
  catch (error) {
    warn(`无法读取 config.json: ${error.message}`)
    return
  }

  const gate = config.accessGate
  if (!gate?.enabled) {
    info('accessGate 未启用（enabled: false），跳过静态门禁测试。')
  }
  else {
    const hash = String(gate.password ?? '')

    if (!/^[0-9a-f]{64}$/.test(hash)) {
      warn('accessGate.password 不是 64 位 SHA-256 hex（占位符没替换或格式错误），门禁等于失效。')
    }
    else {
      // 构造站点相关候选：站点名 + 常见后缀
      const siteName = String(config.name ?? config.title ?? '').toLowerCase().replace(/\s+/g, '')
      const candidates = [...WEAK_PASSWORDS]
      candidates.push(SITE_NAME_KEY)
      if (siteName) {
        for (const suffix of SITE_HINT_SUFFIXES) candidates.push(siteName + suffix)
      }

      let cracked = null
      for (const candidate of candidates) {
        if (sha256(candidate) === hash) {
          cracked = candidate
          break
        }
      }

      if (cracked) {
        warn(`密码强度不足：命中弱口令表 → "${cracked}"。请换一个强密码（不要只用 SHA-256 复杂化）。`)
      }
      else {
        info(`已离线比对 ${candidates.length} 个常见候选（含站点名变体），无命中。`)
      }
    }
  }

  // 静态门禁的固有局限（AGENTS.md 已注明）
  info('静态站门禁提示：hash 完整内置在构建产物中，unlockKey (localStorage: afilmory:accessGate:unlocked) 无法服务端校验，只有防一般访客的用途。')
  info('若需要真正拦截：useCloud 模式走后端鉴权，或在反代 (nginx/caddy) 加 Basic Auth。')
}

// ============================================================
// Part 2 — 在线测试：本地登录 API
// ============================================================
function parseTarget(base) {
  try {
    return new URL(base)
  }
  catch {
    return null
  }
}

const sleep = (ms) => new Promise(r => setTimeout(r, ms))

async function testOnlineAuthApi() {
  section('2. 登录 API 安全体检（在线，仅小量低频请求）')

  if (!online) return

  const base = explicitUrl ?? 'http://127.0.0.1:1924'
  const target = parseTarget(base)
  if (!target) {
    warn(`--url "${base}" 不是合法 URL。`)
    return
  }

  const hostLc = target.hostname.toLowerCase()
  const isLocal = hostLc === '127.0.0.1' || hostLc === 'localhost' || hostLc === '[::1]'
  if (!isLocal && !allowRemote) {
    warn(`拒绝测试非本地地址 ${target.hostname}。确认目标是你自己的实例后，加 --allow-remote 重跑。`)
    return
  }

  console.log(`目标: ${target.origin}`)

  // --- 2.1 检查目标是否可达 ---
  let reachableAt
  try {
    reachableAt = await fetch(`${target.origin}/favicon.ico`, {
      redirect: 'manual',
      signal: AbortSignal.timeout(5000),
    })
  }
  catch {
    warn('无法连接目标服务。先起本地服务：\n  pnpm dev (SSR on :1924) 或 AFILMORY_USE_CLOUD=1 pnpm --filter web dev')
    return
  }

  const server = reachableAt.headers.get('server')
  info(`服务可达（status=${reachableAt.status}${server ? `, server=${server}` : ''}）。`)

  // --- 2.2 安全响应头 ---
  section('2.2 安全响应头')
  const htmlResp = await fetch(target.origin, { signal: AbortSignal.timeout(5000) })
  const h = htmlResp.headers
  const requiredHeaders = [
    ['x-content-type-options', 'nosniff'],
    ['x-frame-options', '(任一值: DENY/SAMEORIGIN)'],
    ['strict-transport-security', '(HSTS)'],
  ]
  let headerWarnings = 0
  for (const [name, expect] of requiredHeaders) {
    if (h.get(name)) {
      ok(`${name} = ${h.get(name)}`)
    }
    else {
      warn(`缺少 ${name}（建议值: ${expect}）`)
      headerWarnings += 1
    }
  }
  const csp = h.get('content-security-policy')
  if (csp) {
    ok(`content-security-policy 已设置`)
  }
  else {
    info('未设置 content-security-policy（静态站可接受，登录接口部署时建议加）')
  }

  // --- 2.3 未认证时 /api/auth/session ---------- ---
  section('2.3 未认证会话接口探测')
  let noBackend = false
  const sessionResp = await fetch(`${target.origin}/api/auth/session`, { signal: AbortSignal.timeout(5000) })
  let sessionBody = null
  try {
    sessionBody = await sessionResp.json()
  }
  catch {
    // 非 JSON 响应
  }

  const leaked = JSON.stringify(sessionBody) ?? ''
  const htmlFallback = typeof sessionBody !== 'object' || sessionBody === null
  if (sessionResp.status === 404 || htmlFallback) {
    info('/api/auth/session 不可用（404 或返回 HTML）——当前是纯静态模式（无后端），2.3–2.5 的接口检查仅作参考。')
    info('静态模式的登录安全重点见 2.7 静态数据暴露检测。')
    noBackend = true
  }
  else if (sessionResp.status === 401 || (sessionBody && Object.keys(sessionBody).length === 0)) {
    ok(`未携带 cookie 请求 /api/auth/session 返回 ${sessionResp.status}，无用户信息泄露`)
  }
  else if (sessionBody?.user) {
    warn(`未认证也能拿到 user 字段: ${leaked.slice(0, 200)}`)
  }
  else {
    info(`/api/auth/session 返回 ${sessionResp.status}（body 无法解析为已知 shape，请人工确认）`)
  }

  // --- 2.4 错误登录响应码检查 --- ---
  section('2.4 错误登录的响应行为')
  if (noBackend) {
    info('静态模式无后端登录接口，跳过。')
  }
  else {
    const probe = async (email, password) => {
      try {
        const resp = await fetch(`${target.origin}/api/auth/sign-in/email`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ email, password }),
          signal: AbortSignal.timeout(5000),
        })
        let bodyText = ''
        try {
          bodyText = JSON.stringify(await resp.json())
        }
        catch {
          bodyText = ''
        }
        return { status: resp.status, bodyText }
      }
      catch (error) {
        return { status: 0, error: error.message }
      }
    }

    // 测试邮箱 + 随机占位（确保不存在此账号）
    const bogusEmail = testEmail ?? `nonexistent-test-${Date.now()}@example.invalid`
    const bogusPass = testPassword ?? `random-wrong-${Math.random().toString(36).slice(2)}`

    let r = await probe(bogusEmail, bogusPass)
    if (r.status >= 500) {
      warn(`错误登录返回 5xx (${r.status}) — 服务端没有正确处理坏输入`)
    }
    else if (r.status === 400 || r.status === 401 || r.status === 422) {
      ok(`不存在的账号/错误密码返回 4xx (${r.status})`)
    }
    else {
      info(`错误登录返回 ${r.status}，请人工判断是否符合 Better Auth 惯例`)
    }

    // --- 2.5 连续错误尝试，检查限速 --- ---
    section('2.5 连续错误尝试 → 限速检查（10 次，每次间隔 150ms）')
    let rateLimited = false
    for (let i = 0; i < 10; i++) {
      r = await probe(bogusEmail, bogusPass)
      if (r.status === 429) {
        rateLimited = true
        break
      }
      if (r.status >= 500) {
        warn(`第 ${i + 1} 次尝试触发 5xx (${r.status})`)
      }
      await sleep(150)
    }
    if (rateLimited) {
      ok(`服务端对连续错误登录进行了限速（429），暴力破解防护开启`)
    }
    else {
      info('未触发限速（10 次未见 429）。自托管时可考虑在反代层加 fail2ban / Cloudflare Turnstile / Better Auth rateLimit 配置。')
    }

    // 有后端时，照片隐藏由后端鉴权负责，无需静态暴露检测
    if (headerWarnings > 0) {
      info(`有 ${headerWarnings} 处安全响应头缺失，部署公网前建议补上（反代层设置即可）。`)
    }
    info('总结：这个脚本只做常规自测。真实渗透请找具备书面授权的专业安全测试。')
    return
  }

  section('2.7 静态数据暴露检测（门禁只锁 UI，是否也锁住了数据？）')
  try {
    const home = await fetch(target.origin, { signal: AbortSignal.timeout(5000) })
    const html = await home.text()
    const hasManifest = html.includes('window.__MANIFEST__')
    if (!hasManifest) {
      ok('首页 HTML 中未直接内嵌照片 manifest。')
    }
    else {
      const gateEnabled = (() => {
        try {
          return JSON.parse(readFileSync(resolve(repoRoot, 'config.json'), 'utf8')).accessGate?.enabled === true
        }
        catch {
          return true
        }
      })()
      const photoCountMatch = html.match(/"total":\s*(\d+)/)
      const photoHint = photoCountMatch ? `（含 ~${photoCountMatch[1]} 张照片数据）` : ''
      if (gateEnabled) {
        warn(`即使门禁已启用，首页 HTML 仍内嵌了照片 manifest ${photoHint}。Photoswipe 前的原图 URL 一并暴露——门禁只拦 UI，不拦数据。`)
        info('认真隐藏照片必须走后端模式（useCloud / SSR 注入时做鉴权），或把原图放在需要鉴权的反代路径后面。')
      }
      else {
        info('首页 HTML 内嵌照片 manifest（当前门禁未启用，属预期）。')
      }
    }
  }
  catch (error) {
    info(`静态暴露检测失败: ${error.message}`)
  }

  // --- 2.6 提醒 --- ---
  if (headerWarnings > 0) {
    info(`有 ${headerWarnings} 处安全响应头缺失，部署公网前建议补上（反代层设置即可）。`)
  }

  info('总结：这个脚本只做常规自测。真实渗透请找具备书面授权的专业安全测试。')
}

// ---------- Main ----------
console.log(`\n📄 Afilmory 登录安全自测 — ${new Date().toLocaleString()}`)
console.log('提示：此脚本只测试你自己拥有/自托管的实例。\n')

try {
  testStaticAccessGate()
  await testOnlineAuthApi()
}
catch (error) {
  console.error('测试中断:', error?.message ?? error)
  process.exit(1)
}

process.on('unhandledRejection', (error) => {
  console.error('未捕获的错误:', error?.message ?? error)
  process.exit(1)
})

process.on('exit', (code) => {
  if (code === 0) {
    console.log('\n✅ 登录安全自测完成\n')
  }
})
