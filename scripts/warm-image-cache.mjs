#!/usr/bin/env node
/**
 * 图片边缘缓存预热脚本。
 *
 * 读取 photos-manifest.json,逐个请求 /gd/ 代理路由,触发 Worker
 * 回源 Drive 并写入边缘缓存。之后同一节点(边缘机房)的访问直接命中缓存。
 *
 * 用法:
 *   node scripts/warm-image-cache.mjs [站点地址]
 *   站点地址缺省读 config.json 的 url,兜底 https://afilmory-web.pages.dev
 */
import fs from 'node:fs/promises'
import process from 'node:process'

import { getAccessGateCookie } from './access-gate-cookie.mjs'

const manifestPath = new URL('../apps/web/src/data/photos-manifest.json', import.meta.url)
const configPath = new URL('../config.json', import.meta.url)

function stripTrailingSlash(value) {
  return value.replace(/\/+$/, '')
}

async function resolveBaseUrl() {
  if (process.argv[2]) {
    return stripTrailingSlash(process.argv[2])
  }
  try {
    const config = JSON.parse(await fs.readFile(configPath, 'utf-8'))
    if (config.url && /^https?:\/\//.test(config.url)) {
      return stripTrailingSlash(config.url)
    }
  }
  catch {
    // config.json 缺失或未配置时回退
  }
  return 'https://afilmory-web.pages.dev'
}

/** 单条请求超时:慢回源/代理挂起的最坏情况也就 45 秒,不该拖死整个 worker */
const REQUEST_TIMEOUT_MS = 45_000

/** 整个脚本的总截止时间:CI 里宁可提前收工,也不能卡到 job 超时白白烧 Actions 分钟数 */
const SCRIPT_DEADLINE_MS = 10 * 60_000

const scriptStartedAt = Date.now()

/** 站点开了访问密码时用于请求 /gd/* 的 Cookie */
let gateCookie = ''

async function warmOnce(url) {
  const startedAt = Date.now()
  try {
    const response = await fetch(url, {
      method: 'GET',
      headers: gateCookie ? { Cookie: gateCookie } : {},
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    })
    const ms = Date.now() - startedAt
    if (!response.ok) {
      return { url, ok: false, ms, info: `HTTP ${response.status}` }
    }
    const cacheStatus = response.headers.get('cf-cache-status') ?? '-'
    return { url, ok: true, ms, info: `${cacheStatus} ${(Number(response.headers.get('content-length')) / 1024).toFixed(0)}KB` }
  }
  catch (error) {
    return { url, ok: false, ms: Date.now() - startedAt, info: error.message }
  }
}

/** 单条失败自动重试一次(偶发瞬断/限流时显著提高成功率) */
async function warm(url) {
  const first = await warmOnce(url)
  if (first.ok) {
    return first
  }
  await new Promise(resolve => setTimeout(resolve, 1500))
  const second = await warmOnce(url)
  return second.ok ? second : { ...second, info: `${second.info}(重试后仍失败)` }
}

async function main() {
  const baseUrl = await resolveBaseUrl()
  gateCookie = await getAccessGateCookie(baseUrl)
  const manifest = JSON.parse(await fs.readFile(manifestPath, 'utf-8'))
  // 只预热 /gd 代理;/thumbs 静态缩略图随部署已在全球边缘节点
  const urls = manifest.data
    .flatMap(item => [item.thumbnailUrl, item.originalUrl])
    .filter(path => typeof path === 'string' && path.startsWith('/gd/'))
    .map(path => baseUrl + path)

  if (urls.length === 0) {
    console.log('manifest 为空,没有可预热的内容')
    return
  }

  console.log(`预热 ${urls.length} 个图片请求 → ${baseUrl}`)

  let ok = 0
  let failed = 0
  const queue = [...urls]

  const urlRetries = new Map()

  async function worker() {
    while (Date.now() - scriptStartedAt < SCRIPT_DEADLINE_MS) {
      const url = queue.shift()
      if (!url) {
        break
      }
      const result = await warm(url)
      if (result.ok) {
        ok++
        console.log(`  ✓ ${result.ms}ms [${result.info}] ${url}`)
      }
      else {
        // 每条 URL 最多重试 3 轮(`warm()` 内部已含一次重试),防止死链被刷到底
        const attempts = (urlRetries.get(url) ?? 0) + 1
        urlRetries.set(url, attempts)
        failed++
        console.log(`  ✗ ${result.ms}ms [${result.info}] ${url}`)
        if (attempts < 3 && Date.now() - scriptStartedAt < SCRIPT_DEADLINE_MS) {
          queue.push(url)
        }
      }
    }
  }

  await Promise.all([worker(), worker(), worker(), worker(), worker(), worker(), worker(), worker()])

  const remaining = queue.length
  console.log(`预热完成:成功 ${ok},失败 ${failed}${remaining > 0 ? `(${remaining} 条因总时长限制跳过)` : ''}`)
  // 关键:undici 全局 fetch 的 keep-alive 连接会悬挂事件循环,进程不退出,
  // job 会一直卡到 workflow 的 timeout-minutes 才被杀——这段时间全部计费。
  // 必须带状态码显式退出。
  process.exit(failed > 0 ? 1 : 0)
}

await main()
