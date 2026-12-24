import fs from 'node:fs/promises'
import path from 'node:path'
import process from 'node:process'
import { fileURLToPath } from 'node:url'

import { Semaphore } from '@afilmory/utils'
import consola from 'consola'

import type { GooglePhotosConfig } from '../storage/interfaces.js'
import {
  GooglePhotosClient,
  parsePollInterval,
  sanitizeFilename,
} from './client.js'

const logger = consola.withTag('GOOGLE_PHOTOS')

export interface GooglePhotosSyncOptions {
  /** 轮询会话状态的超时时间（毫秒），默认 30 分钟 */
  pollTimeoutMs?: number
  /** 并发下载数，默认取配置 downloadConcurrency 或 4 */
  downloadConcurrency?: number
}

export interface GooglePhotosSyncResult {
  totalPicked: number
  downloaded: number
  skipped: number
  failed: number
  cachePath: string
  indexPath: string
}

/** 导入索引条目：纯 JSON 元数据，不含任何图片内容 */
export interface GooglePhotosIndexEntry {
  key: string
  size?: number
  lastModified?: string
  etag?: string
}

/** 从 builder 配置解析凭据，未配置的字段回退到 GOOGLE_PHOTOS_* 环境变量 */
export function resolveGooglePhotosCredentials(config: GooglePhotosConfig): {
  clientId: string
  clientSecret: string
  refreshToken: string
} {
  const clientId = config.clientId || process.env.GOOGLE_PHOTOS_CLIENT_ID || ''
  const clientSecret = config.clientSecret || process.env.GOOGLE_PHOTOS_CLIENT_SECRET || ''
  const refreshToken = config.refreshToken || process.env.GOOGLE_PHOTOS_REFRESH_TOKEN || ''

  return { clientId, clientSecret, refreshToken }
}

/** 将相对路径解析为仓库根目录下的绝对路径 */
export function resolveGooglePhotosCachePath(config: GooglePhotosConfig): string {
  return resolveProjectPath(config.cachePath && config.cachePath.trim() !== '' ? config.cachePath : 'photos-cache')
}

/** 导入索引文件（仓库根，需提交进仓库） */
export function resolveGooglePhotosIndexPath(config: GooglePhotosConfig): string {
  return resolveProjectPath(config.indexFile ?? 'photos-index.json')
}

function resolveProjectPath(target: string): string {
  if (path.isAbsolute(target)) {
    return target
  }
  const __dirname = path.dirname(fileURLToPath(import.meta.url))
  const projectRoot = path.resolve(__dirname, '../../../../')
  return path.resolve(projectRoot, target)
}

/**
 * 完整的 Picker 同步流程：
 * 创建会话 → 用户在浏览器勾选 → 轮询直到完成 → 分页列出 → 并发下载原图到缓存目录。
 *
 * 下载会按 mediaItemId + 文件名落盘，已存在的条目跳过（增量）；
 * 文件 mtime 会被设置为 Google 侧的拍摄时间，供 EXIF 缺失时兜底。
 */
export async function syncGooglePhotos(
  config: GooglePhotosConfig,
  options: GooglePhotosSyncOptions = {},
): Promise<GooglePhotosSyncResult> {
  const { clientId, clientSecret, refreshToken } = resolveGooglePhotosCredentials(config)

  if (!clientId || !clientSecret) {
    throw new Error('缺少 OAuth 凭据：请在 builder.config.ts 或环境变量中配置 GOOGLE_PHOTOS_CLIENT_ID / GOOGLE_PHOTOS_CLIENT_SECRET')
  }
  if (!refreshToken) {
    throw new Error('缺少刷新令牌：请先运行 pnpm --filter @afilmory/builder google-photos:auth 获取 refreshToken')
  }

  const cachePath = resolveGooglePhotosCachePath(config)
  await fs.mkdir(cachePath, { recursive: true })

  const client = new GooglePhotosClient({ clientId, clientSecret, refreshToken })

  // 1. 创建 Picker 会话
  const session = await client.createPickerSession()
  logger.info('已创建 Photo Picker 会话')
  logger.box({
    title: '请在浏览器中完成照片勾选',
    message: [
      `打开以下链接，勾选要导入图库的照片后点击确认：`,
      ``,
      session.pickerUri,
      ``,
      session.expireTime ? `会话过期时间：${session.expireTime}` : '',
    ].filter(Boolean).join('\n'),
  })

  // 2. 轮询直到用户完成勾选
  const pollIntervalMs = parsePollInterval(session.pollingConfig?.pollInterval)
  const pollTimeoutMs = options.pollTimeoutMs ?? 30 * 60 * 1000
  const deadline = Date.now() + pollTimeoutMs

  let confirmed = false
  while (Date.now() < deadline) {
    const status = await client.getPickerSession(session.id)

    if (status.mediaItemsSet) {
      confirmed = true
      break
    }

    if (status.expireTime) {
      const expireAt = Date.parse(status.expireTime)
      if (Number.isFinite(expireAt) && expireAt - 30_000 < Date.now()) {
        throw new Error('Picker 会话即将过期且用户尚未完成勾选，请重新运行同步')
      }
    }

    await new Promise(resolve => setTimeout(resolve, pollIntervalMs))
  }

  if (!confirmed) {
    throw new Error('等待用户勾选超时，请重新运行同步')
  }

  // 3. 分页列出所有被勾选的媒体项
  const pickedItems: Array<{ id: string, filename: string, baseUrl: string, mimeType?: string, creationTime?: string }> = []
  let pageToken: string | undefined

  do {
    const page = await client.listPickedMediaItems(session.id, pageToken)
    for (const item of page.mediaItems ?? []) {
      const mediaFile = item.mediaFile
      if (!mediaFile?.baseUrl) {
        logger.warn(`媒体项缺少可下载的 baseUrl，跳过：${item.id}`)
        continue
      }
      if (item.type === 'VIDEO') {
        logger.warn(`跳过视频媒体项（图库仅支持照片）：${mediaFile.filename ?? item.id}`)
        continue
      }
      pickedItems.push({
        id: item.id,
        filename: sanitizeFilename(mediaFile.filename || fallbackFilename(mediaFile.mimeType)),
        baseUrl: mediaFile.baseUrl,
        mimeType: mediaFile.mimeType,
        creationTime: mediaFile.mediaFileMetadata?.creationTime,
      })
    }
    pageToken = page.nextPageToken
  } while (pageToken)

  if (pickedItems.length === 0) {
    logger.warn('本次会话没有可导入的照片')
    return { totalPicked: 0, downloaded: 0, skipped: 0, failed: 0, cachePath, indexPath: resolveGooglePhotosIndexPath(config) }
  }

  logger.info(`共勾选 ${pickedItems.length} 个照片媒体项，开始下载原图...`)

  // 4. 并发下载到缓存目录
  const concurrency = Math.max(1, options.downloadConcurrency ?? config.downloadConcurrency ?? 4)
  const semaphore = new Semaphore(concurrency)

  let downloaded = 0
  let skipped = 0
  let failed = 0
  let completed = 0
  const indexEntries = new Map<string, GooglePhotosIndexEntry>()

  await Promise.all(
    pickedItems.map(async (item) => {
      await semaphore.run(async () => {
        const key = `${item.id}/${item.filename}`
        try {
          const targetDir = path.join(cachePath, item.id)
          const targetFile = path.join(targetDir, item.filename)

          const exists = await fs
            .stat(targetFile)
            .then(stats => stats.isFile() && stats.size > 0)
            .catch(() => false)
          if (exists) {
            skipped++
            indexEntries.set(key, await buildEntryFromDisk(key, targetFile))
            return
          }

          const buffer = await client.downloadOriginal(item.baseUrl, item.mimeType)
          await fs.mkdir(targetDir, { recursive: true })
          await fs.writeFile(targetFile, buffer)

          // mtime 兜底为 Google 侧的拍摄时间，EXIF 缺失时管线可用
          const creationMs = item.creationTime ? Date.parse(item.creationTime) : Number.NaN
          if (Number.isFinite(creationMs)) {
            await fs.utimes(targetFile, new Date(), new Date(creationMs))
          }

          const lastModifiedMs = Number.isFinite(creationMs) ? creationMs : Date.now()
          indexEntries.set(key, {
            key,
            size: buffer.length,
            lastModified: new Date(lastModifiedMs).toISOString(),
            etag: `${lastModifiedMs}-${buffer.length}`,
          })
          downloaded++
        }
        catch (error) {
          failed++
          logger.error(`下载失败 ${item.filename}（${item.id}）：${error instanceof Error ? error.message : String(error)}`)
        }
        finally {
          completed++
          if (completed % 10 === 0 || completed === pickedItems.length) {
            logger.info(`下载进度：${completed}/${pickedItems.length}`)
          }
        }
      })
    }),
  )

  await mergeIndexFile(resolveGooglePhotosIndexPath(config), indexEntries)

  logger.success(`同步完成：新增 ${downloaded}，跳过 ${skipped}，失败 ${failed}，缓存目录 ${cachePath}`)

  return { totalPicked: pickedItems.length, downloaded, skipped, failed, cachePath, indexPath: resolveGooglePhotosIndexPath(config) }
}

async function buildEntryFromDisk(key: string, filePath: string): Promise<GooglePhotosIndexEntry> {
  const stats = await fs.stat(filePath)
  return {
    key,
    size: stats.size,
    lastModified: stats.mtime.toISOString(),
    etag: `${stats.mtime.getTime()}-${stats.size}`,
  }
}

/**
 * 把本次会话的条目合并进导入索引（已有条目保持不变，保证增量构建稳定）。
 * 索引是纯 JSON 元数据，"无原图模式"下作为清单来源与删除入口，需要提交进仓库。
 */
async function mergeIndexFile(indexPath: string, newEntries: Map<string, GooglePhotosIndexEntry>): Promise<void> {
  const existing = new Map<string, GooglePhotosIndexEntry>()
  try {
    const raw = JSON.parse(await fs.readFile(indexPath, 'utf-8'))
    for (const entry of raw?.photos ?? []) {
      if (typeof entry?.key === 'string' && entry.key !== '') {
        existing.set(entry.key, entry)
      }
    }
  }
  catch {
    // 首次同步或索引缺失，从空开始
  }

  for (const [key, entry] of newEntries) {
    existing.set(key, entry)
  }

  const index = {
    version: 1,
    updatedAt: new Date().toISOString(),
    photos: [...existing.values()],
  }

  await fs.writeFile(indexPath, `${JSON.stringify(index, null, 2)}\n`)
  logger.info(`导入索引已更新：${indexPath}（共 ${index.photos.length} 条）`)
}

function fallbackFilename(mimeType: string | undefined): string {
  const ext = mimeType?.split('/')[1]?.replaceAll(/[^a-z0-9]/gi, '') || 'jpg'
  return `photo.${ext}`
}
