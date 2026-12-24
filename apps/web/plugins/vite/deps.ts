import type { Plugin, UserConfig } from 'vite'

/**
 * 依赖分组：数组形式按下标命名（`vendor/0`、`vendor/1`…），
 * 对象形式可指定稳定名字（`vendor/heic`），便于在 PWA 预缓存等别处按名字引用。
 */
export type DependencyGroup = string[] | { deps: string[]; name: string }

export function createDependencyChunksPlugin(groups: DependencyGroup[]): Plugin {
  const namedGroups = groups.map((group, index) => (Array.isArray(group) ? { deps: group, name: `${index}` } : group))

  return {
    name: 'dependency-chunks',
    config(config: UserConfig) {
      config.build = config.build || {}
      config.build.rollupOptions = config.build.rollupOptions || {}
      config.build.rollupOptions.output = config.build.rollupOptions.output || {}

      const { output } = config.build.rollupOptions
      const outputConfig = Array.isArray(output) ? output[0] : output
      outputConfig.assetFileNames = 'assets/[name].[hash:6][extname]'
      outputConfig.chunkFileNames = (chunkInfo) => {
        return chunkInfo.name.startsWith('vendor/') ? '[name]-[hash].js' : 'assets/[name]-[hash].js'
      }

      outputConfig.manualChunks = (id: string, { getModuleInfo }) => {
        const moduleInfo = getModuleInfo(id)
        if (moduleInfo?.dynamicImporters?.length && moduleInfo?.importers?.length) {
          return null
        }

        const matchedGroup = namedGroups.find((group) => {
          return group.deps.some((d) => {
            const pattern = `/node_modules/${d}/`
            return id.includes(pattern) && !id.includes(`${pattern}node_modules/`)
          })
        })

        if (matchedGroup) {
          return `vendor/${matchedGroup.name}`
        }

        return null
      }
    },
  }
}
