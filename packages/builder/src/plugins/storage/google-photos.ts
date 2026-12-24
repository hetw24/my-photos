import type { GooglePhotosConfig } from '../../storage/interfaces.js'
import { GooglePhotosProvider } from '../../storage/providers/google-photos-provider.js'
import type { BuilderPlugin } from '../types.js'

export interface GooglePhotosStoragePluginOptions {
  provider?: string
}

export default function googlePhotosStoragePlugin(options: GooglePhotosStoragePluginOptions = {}): BuilderPlugin {
  const providerName = options.provider ?? 'google-photos'

  return {
    name: `afilmory:storage:${providerName}`,
    hooks: {
      onInit: ({ registerStorageProvider }) => {
        registerStorageProvider(
          providerName,
          (config) => {
            return new GooglePhotosProvider(config as GooglePhotosConfig)
          },
          { category: 'local' },
        )
      },
    },
  }
}
