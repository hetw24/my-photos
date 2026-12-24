import type { BuilderPluginConfigEntry } from '../plugins/types.js'
import type { StorageConfig } from '../storage/interfaces.js'

export interface LoggingConfig {
  verbose: boolean
  level: 'info' | 'warn' | 'error' | 'debug'
  outputToFile: boolean
  logFilePath?: string
}

export interface WorkerPerformanceConfig {
  timeout: number
  useClusterMode: boolean
  workerConcurrency: number
  workerCount: number
}

export interface XmpProcessingSettings {
  keywords: boolean
  regions: boolean
}

export interface SystemProcessingSettings {
  defaultConcurrency: number
  enableLivePhotoDetection: boolean
  xmp?: XmpProcessingSettings
  supportedFormats?: Set<string>
  digestSuffixLength?: number
  /**
   * Do not process input images where the number of pixels (width x height) exceeds this limit.
   * - `number`: An integral Number of pixels as the limit
   * - `false` or `0`: Remove limit entirely
   * - `true` or `undefined`: Use sharp's default limit of 268402689 (0x3FFF x 0x3FFF)
   * @default undefined (uses sharp's default: 268402689)
   */
  limitInputPixels?: number | boolean
  /**
   * 缩略图（网页展示图）的输出宽度（像素，等比缩放）。
   * 不发布原图时（如 Google Photos 的 publishOriginals: false 模式），
   * 调大此值可保证查看器清晰度，代价是仓库与站点体积变大。
   * @default 600
   */
  thumbnailWidth?: number
  /**
   * 缩略图（网页展示图）的 JPEG 质量（1-100）。
   * 输出尺寸较大时（如 2560），85 左右可在肉眼无差别的前提下显著减小体积。
   * @default 100
   */
  thumbnailQuality?: number
}

export interface SystemObservabilitySettings {
  showProgress: boolean
  showDetailedStats: boolean
  logging: LoggingConfig
  performance: {
    worker: WorkerPerformanceConfig
  }
}

export interface SystemBuilderSettings {
  processing: SystemProcessingSettings
  observability: SystemObservabilitySettings
}

export interface UserBuilderSettings {
  storage: StorageConfig | null
}

export interface BuilderConfig {
  system: SystemBuilderSettings
  user: UserBuilderSettings | null
  plugins: BuilderPluginConfigEntry[]
}

type DeepPartial<T> = T extends object
  ? {
      [P in keyof T]?: DeepPartial<T[P]>
    }
  : T

export type BuilderConfigInput = {
  storage?: StorageConfig | null
  user?: DeepPartial<UserBuilderSettings>
  system?: DeepPartial<SystemBuilderSettings>
  plugins?: BuilderPluginConfigEntry[]
}
