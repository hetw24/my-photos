import type { Buffer } from 'node:buffer'
import path from 'node:path'
import process from 'node:process'

import { CompatibleLoggerAdapter } from '@afilmory/builder/photo/logger-adapter.js'
import consola from 'consola'
import { Semaphore } from '@afilmory/utils'

import { SUPPORTED_FORMATS } from '../../constants/index.js'
import { type DriveFileMeta, FOLDER_MIME_TYPE, GoogleDriveClient } from '../../google-drive/client.js'
import type { GoogleDriveConfig, StorageObject, StorageProvider, StorageUploadOptions } from '../interfaces'

const logger = new CompatibleLoggerAdapter(consola.withTag('GOOGLE_DRIVE'))

interface DriveEntry {
  key: string
  fileId: string
  name: string
  size?: number
  lastModified?: Date
  etag?: string
}

/**
 * Google Drive 存储提供商(远程、只读)。
 *
 * 照片存放于 Drive 的一个文件夹(可含多级子文件夹,子文件夹名由插件注入为标签)。
 * 仓库与站点不保存任何图片字节:
 * - 构建(build:manifest)时临时下载原图提取 EXIF / 生成 blurhash,随后即弃;
 * - 访客查看时由 CF Pages Function(`/gd/{fileId}`)实时从 Drive 流式取回。
 */
export class GoogleDriveProvider implements StorageProvider {
  private config: GoogleDriveConfig
  private client: GoogleDriveClient
  private excludeRegex: RegExp | null
  /** key -> Drive 文件映射,首次枚举时建立 */
  private entries: DriveEntry[] | null = null
  private listingPromise: Promise<DriveEntry[]> | null = null

  constructor(config: GoogleDriveConfig) {
    const { clientId, clientSecret, refreshToken } = resolveGoogleDriveCredentials(config)
    if (!config.folderId || config.folderId.trim() === '') {
      throw new Error('GoogleDriveProvider: folderId 不能为空')
    }
    if (!clientId || !clientSecret) {
      throw new Error('GoogleDriveProvider: 缺少 OAuth 凭据,请在配置或环境变量中提供 GOOGLE_DRIVE_CLIENT_ID / GOOGLE_DRIVE_CLIENT_SECRET')
    }
    if (!refreshToken) {
      throw new Error('GoogleDriveProvider: 缺少刷新令牌,请先运行 google-drive:auth 获取')
    }
    if (config.maxFileLimit && config.maxFileLimit <= 0) {
      throw new Error('GoogleDriveProvider: maxFileLimit 必须大于 0')
    }

    try {
      this.excludeRegex = config.excludeRegex ? new RegExp(config.excludeRegex) : null
    }
    catch (error) {
      throw new Error(`GoogleDriveProvider: excludeRegex 不是有效的正则表达式: ${error}`)
    }

    this.config = config
    this.client = new GoogleDriveClient({ clientId, clientSecret, refreshToken })
  }

  async getFile(key: string): Promise<Buffer | null> {
    try {
      const entry = await this.findEntry(key)
      if (!entry) {
        logger.warn(`列表中不存在文件：${key}`)
        return null
      }
      const startTime = Date.now()
      const buffer = await this.client.downloadFile(entry.fileId)
      const sizeKB = Math.round(buffer.length / 1024)
      logger.success(`读取完成：${key} (${sizeKB}KB, ${Date.now() - startTime}ms)`)
      return buffer
    }
    catch (error) {
      const errorMessage = error instanceof Error ? error.message : String(error)
      logger.error(`读取文件失败：${key} - ${errorMessage}`)
      return null
    }
  }

  async listImages(): Promise<StorageObject[]> {
    const allFiles = await this.listAllFiles()
    return allFiles.filter((file) => {
      const ext = path.extname(file.key).toLowerCase()
      return SUPPORTED_FORMATS.has(ext)
    })
  }

  async listAllFiles(progressCallback?: (progress: { currentPath: string, filesScanned: number, totalFiles?: number }) => void): Promise<StorageObject[]> {
    const entries = await this.ensureListing()

    progressCallback?.({ currentPath: '/', filesScanned: entries.length })

    const filtered = this.excludeRegex ? entries.filter(entry => !this.excludeRegex?.test(entry.key)) : entries

    if (this.config.maxFileLimit && filtered.length > this.config.maxFileLimit) {
      logger.warn(`文件数量超过限制 ${this.config.maxFileLimit}，截取前 ${this.config.maxFileLimit} 个文件`)
      return filtered.slice(0, this.config.maxFileLimit).map(toStorageObject)
    }

    return filtered.map(toStorageObject)
  }

  /** 访客通过 CF Pages Function 实时取原图 */
  generatePublicUrl(key: string): string {
    const fileId = this.fileIdOf(key)
    if (!fileId) {
      logger.warn(`无法为未知文件生成代理 URL：${key}`)
      return ''
    }
    return `/gd/${fileId}`
  }

  /** 访客通过 CF Pages Function 实时取缩略图(Drive 自带缩略图渲染) */
  getRemoteThumbnailUrl(key: string): string | null {
    const fileId = this.fileIdOf(key)
    if (!fileId) {
      return null
    }
    return `/gd/${fileId}?w=600`
  }

  detectLivePhotos(_allObjects: StorageObject[]): Map<string, StorageObject> {
    return new Map()
  }

  async deleteFile(_key: string): Promise<void> {
    throw new Error('GoogleDriveProvider: 只读提供商，不支持删除文件操作')
  }

  async deleteFolder(_prefix: string): Promise<void> {
    throw new Error('GoogleDriveProvider: 只读提供商，不支持删除目录操作')
  }

  async uploadFile(_key: string, _data: Buffer, _options?: StorageUploadOptions): Promise<StorageObject> {
    throw new Error('GoogleDriveProvider: 只读提供商，不支持上传文件操作')
  }

  async moveFile(_sourceKey: string, _targetKey: string): Promise<StorageObject> {
    throw new Error('GoogleDriveProvider: 只读提供商，不支持移动文件操作')
  }

  private fileIdOf(key: string): string | null {
    return this.entries?.find(entry => entry.key === key)?.fileId ?? null
  }

  private async findEntry(key: string): Promise<DriveEntry | null> {
    const entries = await this.ensureListing()
    return entries.find(entry => entry.key === key) ?? null
  }

  /** 递归枚举根文件夹下的所有图片文件(结果缓存在实例内) */
  private ensureListing(): Promise<DriveEntry[]> {
    if (this.entries) {
      return Promise.resolve(this.entries)
    }
    this.listingPromise ??= this.walkFolder(this.config.folderId, '').then(async (entries) => {
      // Drive 的 list 与 get 之间存在删除传播延迟:列表里可能残留实际已删除的
      // "幽灵条目"(代理访问时会 404)。逐个轻量校验,确定性地剔除。
      if (entries.length > 0) {
        const semaphore = new Semaphore(8)
        const checks = await Promise.all(
          entries.map(entry =>
            semaphore.run(async () => ({
              entry,
              reachable: await this.client.verifyFile(entry.fileId).catch(() => false),
            })),
          ),
        )
        const ghosts = checks.filter(check => !check.reachable)
        entries = checks.filter(check => check.reachable).map(check => check.entry)
        for (const ghost of ghosts) {
          logger.warn(`条目已不可获取（Drive 上已删除），已从清单剔除：${ghost.entry.key}`)
        }
      }

      this.entries = entries
      logger.success(`Drive 枚举完成：共 ${entries.length} 个文件`)
      return entries
    })
    return this.listingPromise
  }

  private async walkFolder(folderId: string, relativePath: string): Promise<DriveEntry[]> {
    logger.info(`扫描 Drive 文件夹：${relativePath || '(根)'}`)
    const children = await this.client.listChildren(folderId)
    const entries: DriveEntry[] = []

    for (const child of children) {
      if (child.mimeType === FOLDER_MIME_TYPE) {
        const childPath = `${relativePath}${child.name}/`
        entries.push(...await this.walkFolder(child.id, childPath))
        continue
      }

      const ext = path.extname(child.name).toLowerCase()
      if (!SUPPORTED_FORMATS.has(ext)) {
        continue
      }

      const key = `${relativePath}${child.name}`
      const lastModified = parseDriveDate(child)
      const size = typeof child.size === 'string' ? Number.parseFloat(child.size) : child.size
      const mtimeMs = lastModified?.getTime()

      entries.push({
        key,
        fileId: child.id,
        name: child.name,
        size: Number.isFinite(size) ? size : undefined,
        lastModified,
        etag: child.md5Checksum ?? (mtimeMs && Number.isFinite(size) ? `${mtimeMs}-${size}` : undefined),
      })
    }

    return entries
  }
}

/**
 * Drive 的 imageMediaMetadata.time 常为 EXIF 原始格式("2026:05:01 12:34:56"),
 * new Date() 无法解析会产生 Invalid Date,导致管线 toISOString 抛 "Invalid time value"。
 * 这里依次尝试:EXIF 时间(冒号规范化)→ createdTime → 当前时间。
 */
function parseDriveDate(file: DriveFileMeta): Date {
  const candidates: Array<string | undefined> = [
    file.imageMediaMetadata?.time?.replaceAll(':', '-').replace(/ (\d{2})-(\d{2})-(\d{2})$/, 'T$1:$2:$3'),
    file.imageMediaMetadata?.time,
    file.createdTime,
  ]

  for (const candidate of candidates) {
    if (!candidate) {
      continue
    }
    const parsed = new Date(candidate)
    if (!Number.isNaN(parsed.getTime())) {
      return parsed
    }
  }

  return new Date()
}

function toStorageObject(entry: DriveEntry): StorageObject {
  return {
    key: entry.key,
    size: entry.size,
    lastModified: entry.lastModified,
    etag: entry.etag,
  }
}

/** 从 builder 配置解析凭据，未配置的字段回退到 GOOGLE_DRIVE_* 环境变量 */
export function resolveGoogleDriveCredentials(config: GoogleDriveConfig): {
  clientId: string
  clientSecret: string
  refreshToken: string
} {
  const clientId = config.clientId || process.env.GOOGLE_DRIVE_CLIENT_ID || ''
  const clientSecret = config.clientSecret || process.env.GOOGLE_DRIVE_CLIENT_SECRET || ''
  const refreshToken = config.refreshToken || process.env.GOOGLE_DRIVE_REFRESH_TOKEN || ''

  return { clientId, clientSecret, refreshToken }
}
