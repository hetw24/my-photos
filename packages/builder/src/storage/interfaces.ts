import type { Buffer } from 'node:buffer'

// 扫描进度接口
export interface ScanProgress {
  currentPath: string
  filesScanned: number
  totalFiles?: number
}

// 进度回调类型
export type ProgressCallback = (progress: ScanProgress) => void

// 存储对象的通用接口
export interface StorageObject {
  key: string
  size?: number
  lastModified?: Date
  etag?: string
}

export type StorageUploadStatus = 'start' | 'progress' | 'complete' | 'error'

export type StorageUploadProgress = {
  key: string
  status: StorageUploadStatus
  provider?: StorageConfig['provider']
  size?: number
  bytesUploaded?: number
  totalBytes?: number
  elapsedMs?: number
  error?: unknown
  metadata?: Record<string, unknown> | null
}

export type StorageUploadProgressHandler = (progress: StorageUploadProgress) => Promise<void> | void

export interface StorageUploadOptions {
  contentType?: string
  onProgress?: StorageUploadProgressHandler
}

// 存储提供商的通用接口
export interface StorageProvider {
  /**
   * 从存储中获取文件
   * @param key 文件的键值/路径
   * @param logger 可选的日志记录器
   * @returns 文件的 Buffer 数据，如果不存在则返回 null
   */
  getFile: (key: string) => Promise<Buffer | null>

  /**
   * 列出存储中的所有图片文件
   * @returns 图片文件对象数组
   */
  listImages: () => Promise<StorageObject[]>

  /**
   * 列出存储中的所有文件
   * @param progressCallback 可选的进度回调函数
   * @returns 所有文件对象数组
   */
  listAllFiles: (progressCallback?: ProgressCallback) => Promise<StorageObject[]>

  /**
   * 生成文件的公共访问 URL
   * @param key 文件的键值/路径
   * @returns 公共访问 URL
   */
  generatePublicUrl: (key: string) => string | Promise<string>

  /**
   * 检测 Live Photos 配对
   * @param allObjects 所有文件对象
   * @returns Live Photo 配对映射 (图片 key -> 视频对象)
   */
  detectLivePhotos: (allObjects: StorageObject[]) => Map<string, StorageObject>

  /**
   * 从存储中删除文件
   */
  deleteFile: (key: string) => Promise<void>

  /**
   * 删除指定前缀下的所有文件（通常对应一个“目录”）
   * @param prefix 需要删除的目录或前缀（不需要以 / 开头）
   */
  deleteFolder: (prefix: string) => Promise<void>

  /**
   * 向存储上传文件
   * @param key 文件的键值/路径
   * @param data 文件数据
   * @param options 上传选项
   */
  uploadFile: (key: string, data: Buffer, options?: StorageUploadOptions) => Promise<StorageObject>

  /**
   * 将存储中的文件移动到新的键值/路径
   * @param sourceKey 原文件键值
   * @param targetKey 目标键值
   * @param options 上传选项（供部分存储在复制时复用）
   */
  moveFile: (sourceKey: string, targetKey: string, options?: StorageUploadOptions) => Promise<StorageObject>

  /**
   * 可选:提供商自带的"远程缩略图"直链。
   * 返回非空 URL 时,管线用它替代本地生成的 /thumbnails/{id}.jpg,
   * 用于"仓库零图片"模式(图片字节不经仓库,由代理路由实时取自远端)。
   * 未实现或返回 null 表示使用本地缩略图。
   */
  getRemoteThumbnailUrl?: (key: string) => string | null
}

type BaseS3LikeConfig = {
  bucket?: string
  region?: string
  endpoint?: string
  accessKeyId?: string
  secretAccessKey?: string
  sessionToken?: string
  prefix?: string
  customDomain?: string
  excludeRegex?: string
  maxFileLimit?: number
  // Network tuning (optional)
  keepAlive?: boolean
  maxSockets?: number
  connectionTimeoutMs?: number
  socketTimeoutMs?: number
  requestTimeoutMs?: number
  idleTimeoutMs?: number
  totalTimeoutMs?: number
  retryMode?: 'standard' | 'adaptive' | 'legacy'
  maxAttempts?: number
  // Download concurrency limiter within a single process/worker
  downloadConcurrency?: number
  /**
   * Optional override for the SigV4 service name. Defaults to:
   * - `s3` for AWS or generic S3-compatible endpoints
   * - `oss` for Aliyun OSS
   * - `s3` for Tencent COS
   */
  sigV4Service?: string
}

export type S3Config = BaseS3LikeConfig & {
  provider: 's3'
}

export type OSSConfig = BaseS3LikeConfig & {
  provider: 'oss'
}

export type COSConfig = BaseS3LikeConfig & {
  provider: 'cos'
}

export type S3CompatibleConfig = S3Config | OSSConfig | COSConfig

export type B2Config = {
  provider: 'b2'
  applicationKeyId: string
  applicationKey: string
  bucketId: string
  bucketName?: string
  prefix?: string
  customDomain?: string
  excludeRegex?: string
  maxFileLimit?: number
  authorizationTtlMs?: number
  uploadUrlTtlMs?: number
}

export type GitHubConfig = {
  provider: 'github'
  owner: string
  repo: string
  branch?: string
  token?: string
  path?: string
  useRawUrl?: boolean
  /**
   * Optional custom CDN domain for generated URLs.
   * When set, URLs will use this domain instead of raw.githubusercontent.com.
   * Useful for jsDelivr, Cloudflare CDN, or other GitHub CDN proxies.
   * @example 'cdn.jsdelivr.net/gh/owner/repo@branch'
   * @example 'cdn.example.com'
   */
  customDomain?: string
}

export type LocalConfig = {
  provider: 'local'
  basePath: string // 本地照片存储的基础路径
  baseUrl?: string // 用于生成公共 URL 的基础 URL（可选）
  /**
   * 本地照片存储需要被复制到的目录。
   *
   * 注意：操作会覆盖目标目录下的同名文件。
   */
  distPath?: string
  excludeRegex?: string // 排除文件的正则表达式
  maxFileLimit?: number // 最大文件数量限制
}

/**
 * Google Photos 同步配置。
 *
 * 2025-03 起 Google 已关闭 Library API 的全库读取权限，唯一官方途径是
 * Photo Picker API：每次同步时账号所有者在浏览器里勾选要导入的照片，
 * builder 在会话有效期内下载原图并缓存到本地。原文件 baseUrl 仅约 60 分钟
 * 有效，无法直接写入静态 manifest，因此必须下载原图自托管。
 */
export type GooglePhotosConfig = {
  provider: 'google-photos'
  /** Google Cloud OAuth 2.0 客户端 ID（桌面应用类型） */
  clientId: string
  /** Google Cloud OAuth 2.0 客户端密钥 */
  clientSecret: string
  /** 通过 `google-photos:auth` 命令获取的离线刷新令牌 */
  refreshToken: string
  /**
   * 原图下载缓存目录。
   *
   * Defaults to `photos-cache/`
   */
  cachePath?: string
  /**
   * 原图需要被复制到的发布目录。
   *
   * Defaults to `web/public/photos/`
   */
  distPath?: string
  /**
   * 访问原文件的公共 URL 前缀。
   *
   * Defaults to `/photos/`
   */
  baseUrl?: string
  /**
   * 是否把原图发布到站点（复制到 distPath 并写入 originalUrl）。
   * 设为 false 时：原图仅在同步加工阶段临时存在于本地缓存，加工完成即可删除，
   * 仓库与站点只保留网页尺寸压缩图（缩略图）+ 导入索引（JSON）。
   * 查看器的"大图"回退为压缩图，建议配合调大 `system.processing.thumbnailWidth`。
   *
   * @default true
   */
  publishOriginals?: boolean
  /**
   * 导入索引文件路径（JSON，仓库根相对路径）。
   * 记录已导入照片的元数据（key/size/时间），是"无原图模式"下清单与删除的依据，
   * 需要提交进仓库。文件很小（每张照片约 200 字节）。
   *
   * Defaults to `photos-index.json`
   */
  indexFile?: string
  excludeRegex?: string
  maxFileLimit?: number
  downloadConcurrency?: number
}

/**
 * Google Drive 存储配置。
 *
 * 照片存放于 Drive 的一个文件夹(可含多级子文件夹),仓库与站点不保存任何图片字节:
 * 构建时临时下载原图提取 EXIF/生成 blurhash 后即弃,访客查看时由 CF Pages Function
 * (`/gd/{fileId}`)实时从 Drive 流式取回。
 */
export type GoogleDriveConfig = {
  provider: 'google-drive'
  /** Drive 根文件夹 ID(文件夹 URL `.../folders/<ID>` 中的 ID) */
  folderId: string
  /** Google Cloud OAuth 2.0 客户端 ID(桌面应用类型),未填时回退 GOOGLE_DRIVE_CLIENT_ID */
  clientId?: string
  /** OAuth 客户端密钥,未填时回退 GOOGLE_DRIVE_CLIENT_SECRET */
  clientSecret?: string
  /** 通过 `google-drive:auth` 获取的离线刷新令牌,未填时回退 GOOGLE_DRIVE_REFRESH_TOKEN */
  refreshToken?: string
  /** 子文件夹名是否作为照片标签(多级全部纳入),默认 true */
  folderAsTag?: boolean
  excludeRegex?: string
  maxFileLimit?: number
  downloadConcurrency?: number
}

export type EagleRule
  = | {
    type: 'tag'
    name: string
  }
  | {
    type: 'folder'
    /**
     * Only a folder name, not the full path.
     */
    name: string
    /**
     * Defaults to `false`.
     */
    includeSubfolder?: boolean
  }
  | {
    /**
     * Smart folders are not yet supported.
     */
    type: 'smartFolder'
  }

export type EagleConfig = {
  provider: 'eagle'
  /**
   * The path to the Eagle library.
   */
  libraryPath: string
  /**
   * The path where original files need to be stored.
   * The original files will be copied to this path during the build process.
   *
   * Defaults to `web/public/originals/`
   */
  distPath?: string
  /**
   * The base URL to access the original files.
   *
   * Defaults to `/originals/`
   */
  baseUrl?: string
  include?: EagleRule[]
  exclude?: EagleRule[]
  /**
   * When enabled, also add Eagle folder names as tags for each image.
   * Defaults to false.
   */
  folderAsTag?: boolean
  /**
   * Omit these tag names only from the manifest display (metadata) output.
   * Exact match, case-sensitive. Does not affect which images are included/excluded.
   */
  omitTagNamesInMetadata?: string[]
}

/**
 * Additional storage configuration surface that downstream projects can extend via
 * module augmentation, e.g.
 *
 * declare module '@afilmory/builder/storage/interfaces.js' {
 *   interface CustomStorageConfig {
 *     provider: 'my-provider'
 *     foo?: string
 *   }
 * }
 */
export interface CustomStorageConfig {
  provider: string
  [key: string]: unknown
}

export type RemoteStorageProviderName = 's3' | 'oss' | 'cos' | 'b2' | 'github' | 'google-drive'
export type LocalStorageProviderName = 'eagle' | 'local' | 'google-photos'

export const REMOTE_STORAGE_PROVIDERS: readonly RemoteStorageProviderName[] = [
  's3',
  'oss',
  'cos',
  'b2',
  'github',
  'google-drive',
]
export const LOCAL_STORAGE_PROVIDERS: readonly LocalStorageProviderName[] = ['eagle', 'local', 'google-photos']

export type RemoteStorageConfig = S3CompatibleConfig | B2Config | GitHubConfig | GoogleDriveConfig
export type LocalStorageConfig = EagleConfig | LocalConfig | GooglePhotosConfig

export type ManagedStorageConfig = {
  provider: 'managed'
  tenantId: string
  providerKey?: string | null
  basePrefix?: string | null
  upstream: RemoteStorageConfig
}

export type StorageConfig = RemoteStorageConfig | LocalStorageConfig | ManagedStorageConfig | CustomStorageConfig

export type StorageProviderCategory = 'remote' | 'local'
