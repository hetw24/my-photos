// 站点展示配置:默认值在此定义,品牌信息由同目录 config.json 合并覆盖
import { merge } from 'es-toolkit/compat'

import userConfig from './config.json'

export interface SiteConfig {
  name: string
  title: string
  description: string
  url: string
  accentColor: string
  viewer?: ViewerConfig
  author: Author
  social?: Social
  map?: MapConfig
  mapStyle?: string
  mapProjection?: 'globe' | 'mercator'
  beian?: BeianConfig
  /**
   * 登录页壁纸（桌面端）。填完整 URL 即可，站点不再打包壁纸文件。
   * - 支持 `https://...`、`//...`、`data:...`，或以 `/` 开头的站内路径
   * - 留空则退回仓库内的 `nayuta.avif`；两者都没有时使用纯渐变背景
   */
  wallpaper?: string
  /**
   * 登录页壁纸（移动端，宽度 < 1024px 时使用）。
   * 留空时回退到 `wallpaper`；同样支持外链或站内路径。
   */
  wallpaperMobile?: string
  telemetry?: {
    vibeloft?: boolean
  }
}

/**
 * ICP备案配置（中国大陆网站备案）
 */
interface ICPBeian {
  /** 是否启用ICP备案显示 */
  enabled?: boolean
  /** ICP备案号 */
  number?: string
  /** ICP备案查询链接（默认：https://beian.miit.gov.cn/） */
  link?: string
}

/**
 * 公安备案配置
 */
interface PoliceBeian {
  /** 是否启用公安备案显示 */
  enabled?: boolean
  /** 公安备案号文本 */
  number?: string
  /** 公安备案代码（用于查询链接） */
  code?: string
  /** 公安备案图标链接 */
  icon?: string
}

/**
 * 备案配置（中国大陆网站需要）
 */
interface BeianConfig {
  /** ICP备案配置 */
  icp?: ICPBeian
  /** 公安备案配置 */
  police?: PoliceBeian
}

/**
 * Map configuration - can be either:
 * - A string for a single provider: 'maplibre'
 * - An array for multiple providers in priority order: ['maplibre']
 */
type MapConfig = 'maplibre'[]

interface Author {
  name: string
  url: string
  avatar?: string
}
interface Social {
  twitter?: string
  github?: string
}

interface ViewerConfig {
  regions?: {
    accentSource?: 'system' | 'photo'
    labelPlacement?: 'edge' | 'floating'
  }
}

/**
 * 静态站访问密码门禁（仅 useCloud=false 的静态部署生效；cloud 模式走真实登录）。
 * password 必须是密码的 SHA-256 十六进制值（64 位），不要写明文：
 *   node -e "const c=require('node:crypto');console.log(c.createHash('sha256').update(process.argv[1]).digest('hex'))" 你的密码
 * 注意：前端门禁属于"防一般的访客"，密码会随构建产物暴露，无法防范技术性绕过。
 */
const defaultConfig: SiteConfig = {
  name: 'New Afilmory',
  title: 'New Afilmory',
  description: 'A modern photo gallery website.',
  url: 'https://afilmory.art',
  accentColor: '#007bff',
  viewer: {
    regions: {
      accentSource: 'system',
      labelPlacement: 'edge',
    },
  },
  author: {
    name: 'Afilmory',
    url: 'https://afilmory.art/',
    avatar: 'https://cdn.jsdelivr.net/gh/Afilmory/Afilmory@main/logo.jpg',
  },
  telemetry: {
    vibeloft: true,
  },
}
export const siteConfig = merge(defaultConfig, userConfig) as SiteConfig

export default siteConfig
