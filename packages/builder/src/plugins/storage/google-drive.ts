import type { GoogleDriveConfig } from '../../storage/interfaces.js'
import { GoogleDriveProvider } from '../../storage/providers/google-drive-provider.js'
import type { BuilderPlugin } from '../types.js'

export interface GoogleDriveStoragePluginOptions {
  provider?: string
}

export default function googleDriveStoragePlugin(options: GoogleDriveStoragePluginOptions = {}): BuilderPlugin {
  const providerName = options.provider ?? 'google-drive'

  return {
    name: `afilmory:storage:${providerName}`,
    hooks: {
      onInit: ({ registerStorageProvider }) => {
        registerStorageProvider(
          providerName,
          (config) => {
            return new GoogleDriveProvider(config as GoogleDriveConfig)
          },
          { category: 'remote' },
        )
      },
      /**
       * 将 Drive 子文件夹名注入为照片标签(多级全部纳入,如 `风景/北海道/xxx.jpg`
       * 会得到标签 ["风景", "北海道"])。仅在 provider 为 google-drive 时生效。
       */
      beforeAddManifestItem: async ({ config, payload }) => {
        const { storage } = config.user ?? {}
        if (!storage || storage.provider !== 'google-drive') {
          return
        }

        const driveConfig = storage as GoogleDriveConfig
        if (driveConfig.folderAsTag === false) {
          return
        }

        const folderSegments = payload.item.s3Key.split('/').slice(0, -1).filter(Boolean)
        if (folderSegments.length > 0) {
          const merged = new Set([...(payload.item.tags ?? []), ...folderSegments])
          payload.item.tags = Array.from(merged)
        }
      },
    },
  }
}
