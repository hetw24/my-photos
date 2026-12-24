import { join } from 'node:path'

import '../load-root-env.js'
import process from 'node:process'
import { fileURLToPath } from 'node:url'

import { loadBuilderConfig } from '../config/index.js'
import { logger } from '../logger/index.js'
import type { GooglePhotosConfig } from '../storage/interfaces.js'
import { resolveGooglePhotosCachePath, syncGooglePhotos } from './sync.js'

/**
 * Google Photos Picker 同步命令。
 *
 * 创建 Picker 会话并等待用户在浏览器中勾选照片，然后在会话有效期内
 * 把选中的原图下载到本地缓存。完成后照常运行 `pnpm build:manifest`
 * 即可基于缓存离线构建 manifest 与缩略图。
 */
async function main() {
  const builderConfig = await loadBuilderConfig({
    cwd: join(fileURLToPath(import.meta.url), '../../../../..'),
  })

  const storage = builderConfig.user?.storage
  if (!storage || storage.provider !== 'google-photos') {
    logger.main.error('当前 builder.config.ts 的 storage.provider 不是 \'google-photos\'。')
    logger.main.info('请在 storage 配置中设置 provider: \'google-photos\' 并填入 OAuth 凭据后再运行本命令。')
    process.exit(1)
  }

  const result = await syncGooglePhotos(storage as GooglePhotosConfig)

  if (result.totalPicked === 0) {
    return
  }

  logger.main.info('')
  logger.main.info('下一步：运行 pnpm build:manifest 处理缓存中的照片并生成 manifest 与缩略图。')
  logger.main.info(`缓存目录：${resolveGooglePhotosCachePath(storage as GooglePhotosConfig)}`)
}

main().catch((error) => {
  logger.main.error(error instanceof Error ? error.message : String(error))
  process.exit(1)
})
