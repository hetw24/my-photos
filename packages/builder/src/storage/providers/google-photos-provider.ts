import type { Buffer } from 'node:buffer'
import type { Stats } from 'node:fs'
import fs from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

import { CompatibleLoggerAdapter } from '@afilmory/builder/photo/logger-adapter.js'
import consola from 'consola'

import { SUPPORTED_FORMATS } from '../../constants/index.js'
import type { GooglePhotosConfig, StorageObject, StorageProvider, StorageUploadOptions } from '../interfaces'

const logger = new CompatibleLoggerAdapter(consola.withTag('GOOGLE_PHOTOS'))

/**
 * Google Photos 存储提供商（只读）。
 *
 * 原图通过 `google-photos:sync` 命令经 Photo Picker API 下载到本地缓存目录，
 * 本提供商只负责枚举 / 读取缓存并把原图发布到 dist 目录，使静态站点自包含。
 */
export class GooglePhotosProvider implements StorageProvider {
  private config: GooglePhotosConfig
  private cachePath: string
  private distPath?: string
  private excludeRegex: RegExp | null
  private publishOriginals: boolean

  constructor(config: GooglePhotosConfig) {
    if (!config.clientId || config.clientId.trim() === '') {
      throw new Error('GooglePhotosProvider: clientId 不能为空')
    }
    if (!config.clientSecret || config.clientSecret.trim() === '') {
      throw new Error('GooglePhotosProvider: clientSecret 不能为空')
    }
    if (!config.refreshToken || config.refreshToken.trim() === '') {
      throw new Error('GooglePhotosProvider: refreshToken 不能为空，请先运行 google-photos:auth 获取')
    }

    if (config.maxFileLimit && config.maxFileLimit <= 0) {
      throw new Error('GooglePhotosProvider: maxFileLimit 必须大于 0')
    }

    try {
      this.excludeRegex = config.excludeRegex ? new RegExp(config.excludeRegex) : null
    }
    catch (error) {
      throw new Error(`GooglePhotosProvider: excludeRegex 不是有效的正则表达式: ${error}`)
    }

    this.config = config
    this.publishOriginals = config.publishOriginals ?? true
    this.cachePath = resolveProjectPath(config.cachePath ?? 'photos-cache')
    this.distPath = !this.publishOriginals
      ? undefined
      : config.distPath === undefined || config.distPath.trim() === ''
        ? resolveProjectPath('apps/web/public/photos')
        : resolveProjectPath(config.distPath)

    if (this.distPath) {
      void this.copyCacheToDist()
    }
  }

  async getFile(key: string): Promise<Buffer | null> {
    try {
      const filePath = this.resolveSafePath(key)

      const exists = await fs
        .stat(filePath)
        .then(stats => stats.isFile())
        .catch(() => false)
      if (!exists) {
        logger.warn(`缓存中不存在文件：${key}，请先运行 google-photos:sync`)
        return null
      }

      const startTime = Date.now()
      const buffer = await fs.readFile(filePath)
      const sizeKB = Math.round(buffer.length / 1024)
      logger.success(`读取完成：${key} (${sizeKB}KB, ${Date.now() - startTime}ms)`)
      return buffer
    }
    catch (error) {
      const errorMessage = error instanceof Error ? error.message : String(error)
      logger.error(`读取缓存文件失败：${key} - ${errorMessage}`)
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
    const files: StorageObject[] = []
    const excludeRegex = this.excludeRegex

    // 无原图模式：原图文件已丢弃，导入索引是清单与删除的唯一依据
    if (!this.publishOriginals) {
      const indexEntries = await this.loadIndexEntries()
      if (indexEntries) {
        const filtered = excludeRegex ? indexEntries.filter(entry => !excludeRegex.test(entry.key)) : indexEntries
        if (this.config.maxFileLimit && filtered.length > this.config.maxFileLimit) {
          logger.warn(`文件数量超过限制 ${this.config.maxFileLimit}，截取前 ${this.config.maxFileLimit} 个文件`)
          return filtered.slice(0, this.config.maxFileLimit)
        }
        return filtered
      }
      logger.warn(`未找到导入索引（${this.config.indexFile ?? 'photos-index.json'}），回退为扫描缓存目录`)
    }

    try {
      const stats = await fs.stat(this.cachePath)
      if (!stats.isDirectory()) {
        logger.warn(`缓存目录不是有效目录：${this.cachePath}`)
        return files
      }
    }
    catch {
      logger.warn(`缓存目录不存在：${this.cachePath}，请先运行 google-photos:sync`)
      return files
    }

    await this.scanDirectory(this.cachePath, '', files, excludeRegex, progressCallback)

    if (this.config.maxFileLimit && files.length > this.config.maxFileLimit) {
      logger.warn(`文件数量超过限制 ${this.config.maxFileLimit}，截取前 ${this.config.maxFileLimit} 个文件`)
      return files.slice(0, this.config.maxFileLimit)
    }

    return files
  }

  generatePublicUrl(key: string): string {
    // 无原图模式：返回空串，由管线回退为网页压缩图
    if (!this.publishOriginals) {
      return ''
    }
    const baseUrl = this.config.baseUrl ?? '/photos/'
    return `${baseUrl.replace(/\/+$/, '')}/${key.replaceAll('\\', '/')}`
  }

  detectLivePhotos(_allObjects: StorageObject[]): Map<string, StorageObject> {
    // Google Photos 动图（Motion Photo）的视频内嵌在原文件中，
    // 由管线内的 motion photo 检测逻辑处理，这里无需配对独立视频。
    return new Map()
  }

  async deleteFile(_key: string): Promise<void> {
    throw new Error('GooglePhotosProvider: 只读提供商，不支持删除文件操作')
  }

  async deleteFolder(_prefix: string): Promise<void> {
    throw new Error('GooglePhotosProvider: 只读提供商，不支持删除目录操作')
  }

  async uploadFile(_key: string, _data: Buffer, _options?: StorageUploadOptions): Promise<StorageObject> {
    throw new Error('GooglePhotosProvider: 只读提供商，不支持上传文件操作')
  }

  async moveFile(_sourceKey: string, _targetKey: string): Promise<StorageObject> {
    throw new Error('GooglePhotosProvider: 只读提供商，不支持移动文件操作')
  }

  /**
   * 将缓存目录整体复制到发布目录（保持相对路径结构），构建静态站点时随 dist 一起部署。
   */
  private async copyCacheToDist(): Promise<void> {
    if (!this.distPath) {
      return
    }

    // 单副本模式：cachePath 与 distPath 指向同一目录时无需复制，
    // 下载即发布，不产生额外副本
    if (path.resolve(this.cachePath) === path.resolve(this.distPath)) {
      logger.info('缓存目录与发布目录一致，跳过复制（单副本模式）')
      return
    }

    try {
      const exists = await fs
        .stat(this.cachePath)
        .then(stats => stats.isDirectory())
        .catch(() => false)
      if (!exists) {
        return
      }

      await fs.mkdir(this.distPath, { recursive: true })
      await fs.cp(this.cachePath, this.distPath, { recursive: true, force: true })
      logger.info(`已复制缓存原图到发布目录：${this.cachePath} -> ${this.distPath}`)
    }
    catch (error) {
      logger.error(`复制缓存到发布目录失败：${this.cachePath} -> ${this.distPath}, 错误: ${error}`)
    }
  }

  /**
   * 读取导入索引（JSON 元数据，不含任何图片内容）。
   * 文件由 google-photos:sync 在每次同步后写入/合并，需要提交进仓库。
   */
  private async loadIndexEntries(): Promise<StorageObject[] | null> {
    const indexPath = resolveProjectPath(this.config.indexFile ?? 'photos-index.json')
    try {
      const raw = JSON.parse(await fs.readFile(indexPath, 'utf-8'))
      const photos = raw?.photos
      if (!Array.isArray(photos)) {
        logger.warn(`导入索引格式无效：${indexPath}`)
        return null
      }
      const entries: StorageObject[] = []
      for (const photo of photos) {
        if (typeof photo?.key !== 'string' || photo.key === '') {
          continue
        }
        entries.push({
          key: photo.key,
          size: typeof photo.size === 'number' ? photo.size : undefined,
          lastModified: typeof photo.lastModified === 'string' ? new Date(photo.lastModified) : undefined,
          etag: typeof photo.etag === 'string' ? photo.etag : undefined,
        })
      }
      logger.info(`已从导入索引读取 ${entries.length} 个条目：${indexPath}`)
      return entries
    }
    catch {
      return null
    }
  }

  private resolveSafePath(key: string): string {
    const filePath = path.join(this.cachePath, key)
    const resolvedPath = path.resolve(filePath)
    const resolvedBasePath = path.resolve(this.cachePath)

    if (!resolvedPath.startsWith(resolvedBasePath)) {
      throw new Error(`GooglePhotosProvider: 文件路径不安全：${key}`)
    }

    return resolvedPath
  }

  private async scanDirectory(
    dirPath: string,
    relativePath: string,
    files: StorageObject[],
    excludeRegex?: RegExp | null,
    progressCallback?: (progress: { currentPath: string, filesScanned: number }) => void,
  ): Promise<void> {
    progressCallback?.({ currentPath: relativePath || '/', filesScanned: files.length })

    const entries = await fs.readdir(dirPath, { withFileTypes: true })

    for (const entry of entries) {
      const fullPath = path.join(dirPath, entry.name)
      const relativeFilePath = relativePath ? path.join(relativePath, entry.name).replaceAll('\\', '/') : entry.name

      if (excludeRegex && excludeRegex.test(relativeFilePath)) {
        continue
      }

      if (entry.isDirectory()) {
        await this.scanDirectory(fullPath, relativeFilePath, files, excludeRegex, progressCallback)
      }
      else if (entry.isFile()) {
        try {
          const stats: Stats = await fs.stat(fullPath)
          files.push({
            key: relativeFilePath,
            size: stats.size,
            lastModified: stats.mtime,
            etag: `${stats.mtime.getTime()}-${stats.size}`,
          })
        }
        catch (error) {
          logger.warn(`获取文件信息失败：${relativeFilePath} - ${error instanceof Error ? error.message : String(error)}`)
        }
      }
    }
  }
}

/**
 * 将相对路径解析为仓库根目录下的绝对路径（与 LocalStorageProvider 的解析规则一致）。
 */
function resolveProjectPath(target: string): string {
  if (path.isAbsolute(target)) {
    return target
  }
  const __dirname = path.dirname(fileURLToPath(import.meta.url))
  const projectRoot = path.resolve(__dirname, '../../../../../')
  return path.resolve(projectRoot, target)
}
