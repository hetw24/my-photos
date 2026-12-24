#!/usr/bin/env node
/**
 * 构建期静态缩略图(只在 CI 构建前运行,产物不提交进仓库)。
 *
 * 为什么需要:
 *   清单里的缩略图默认是 /gd/{id}?w=600,由 Worker 实时向 Google Drive 取图。
 *   Drive 返回的是 1200px 左右的 JPEG(单张 100~500KB),而且 CF 边缘缓存按机房各自独立,
 *   预热任务只能热到 GitHub Actions 附近的机房,国内访客多数时候都是冷缓存,
 *   每张缩略图都要走「换 token → 查 thumbnailLink → 拉图」三次往返,首屏很慢。
 *
 * 做法:
 *   构建前把每张缩略图取下来,用 sharp 压成 720px 宽的 WebP(单张约 20~60KB),
 *   放进 apps/web/public/thumbs/,随静态资源一起部署到全球所有边缘节点;
 *   同时把(CI 工作区里的)清单 thumbnailUrl 改成 /thumbs/{id}.webp。
 *   仓库本身仍然不含任何图片;某张取图失败时保留原来的 /gd 地址兜底,不影响构建。
 *
 * 用法:
 *   node scripts/build-static-thumbs.mjs [站点地址]
 *   站点地址缺省读 config.json 的 url。产物只存在于构建机和部署后的站点里,
 *   开了访问密码时 /thumbs/* 同样需要解锁才能访问。
 */
import { Buffer } from 'node:buffer'
import fs from 'node:fs/promises'
import path from 'node:path'
import process from 'node:process'
import { fileURLToPath } from 'node:url'

import sharp from 'sharp'

import { getAccessGateCookie } from './access-gate-cookie.mjs'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const manifestPath = path.join(root, 'apps/web/src/data/photos-manifest.json')
const configPath = path.join(root, 'config.json')
const outDir = path.join(root, 'apps/web/public/thumbs')

const WIDTH = 720
const QUALITY = 72
const CONCURRENCY = 6
const TIMEOUT_MS = 45_000

async function resolveBaseUrl() {
  if (process.argv[2]) {
    return process.argv[2].replace(/\/+$/, '')
  }
  try {
    const config = JSON.parse(await fs.readFile(configPath, 'utf-8'))
    if (config.url && /^https?:\/\//.test(config.url)) {
      return config.url.replace(/\/+$/, '')
    }
  }
  catch {}
  return ''
}

async function exists(file) {
  try {
    await fs.access(file)
    return true
  }
  catch {
    return false
  }
}

let gateCookie = ''

async function fetchBuffer(url) {
  const response = await fetch(url, {
    headers: gateCookie ? { Cookie: gateCookie } : {},
    signal: AbortSignal.timeout(TIMEOUT_MS),
  })
  if (!response.ok) {
    throw new Error(`HTTP ${response.status}`)
  }
  return Buffer.from(await response.arrayBuffer())
}

async function main() {
  const baseUrl = await resolveBaseUrl()
  if (!baseUrl) {
    console.log('[thumbs] 没有站点地址(config.json 的 url),跳过,继续使用 /gd 缩略图')
    return
  }

  let manifest
  try {
    manifest = JSON.parse(await fs.readFile(manifestPath, 'utf-8'))
  }
  catch {
    console.log('[thumbs] 没有清单,跳过')
    return
  }

  await fs.mkdir(outDir, { recursive: true })
  gateCookie = await getAccessGateCookie(baseUrl)

  const items = (manifest.data ?? []).filter(item => typeof item.thumbnailUrl === 'string' && item.thumbnailUrl.startsWith('/gd/'))
  const keep = new Set()
  let made = 0
  let reused = 0
  let failed = 0
  const queue = [...items]

  async function worker() {
    for (let item = queue.shift(); item; item = queue.shift()) {
      const fileId = item.thumbnailUrl.match(/^\/gd\/([\w-]+)/)?.[1]
      if (!fileId) {
        continue
      }
      // 文件名带上 digest 前 8 位:同一 Drive 文件被替换内容后,缩略图地址也会变,不会吃到旧缓存
      const tag = (item.digest ?? '').slice(0, 8)
      const name = tag ? `${fileId}-${tag}.webp` : `${fileId}.webp`
      const file = path.join(outDir, name)
      keep.add(name)
      try {
        if (await exists(file)) {
          reused++
        }
        else {
          let source
          try {
            source = await fetchBuffer(baseUrl + item.thumbnailUrl)
          }
          catch {
            source = await fetchBuffer(baseUrl + item.thumbnailUrl)
          }
          const output = await sharp(source, { limitInputPixels: false })
            .rotate()
            .resize(WIDTH, null, { withoutEnlargement: true })
            .webp({ quality: QUALITY, effort: 5 })
            .toBuffer()
          await fs.writeFile(file, output)
          made++
          console.log(`  ✓ ${name} ${(output.length / 1024).toFixed(0)}KB`)
        }
        item.thumbnailUrl = `/thumbs/${name}`
      }
      catch (error) {
        failed++
        console.log(`  ✗ ${fileId} ${error.message}(保留 /gd 兜底)`)
      }
    }
  }

  await Promise.all(Array.from({ length: CONCURRENCY }, worker))

  // 清理已经不在清单里的旧缩略图,避免缓存目录越积越大
  for (const name of await fs.readdir(outDir)) {
    if (name.endsWith('.webp') && !keep.has(name)) {
      await fs.rm(path.join(outDir, name), { force: true })
    }
  }

  await fs.writeFile(manifestPath, JSON.stringify(manifest))
  console.log(`[thumbs] 新生成 ${made},复用 ${reused},失败 ${failed}`)
  process.exit(0)
}

await main()
