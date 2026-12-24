import { execSync } from 'node:child_process'
import { rmSync } from 'node:fs'
import path, { resolve } from 'node:path'
import process from 'node:process'
import { fileURLToPath } from 'node:url'

import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { codeInspectorPlugin } from 'code-inspector-plugin'
import { cyan, dim, green } from 'kolorist'
import type { PluginOption, ViteDevServer } from 'vite'
import { defineConfig } from 'vite'
import { analyzer } from 'vite-bundle-analyzer'
import { checker } from 'vite-plugin-checker'
import { createHtmlPlugin } from 'vite-plugin-html'
import { VitePWA } from 'vite-plugin-pwa'
import { routeBuilderPlugin } from 'vite-plugin-route-builder'
import tsconfigPaths from 'vite-tsconfig-paths'

import PKG from '../../package.json'
import { siteConfig } from '../../site.config'
import { astPlugin } from './plugins/vite/ast'
import { createDependencyChunksPlugin } from './plugins/vite/deps'
import { localesJsonPlugin } from './plugins/vite/locales-json'
import { manifestInjectPlugin } from './plugins/vite/manifest-inject'
import { ogImagePlugin } from './plugins/vite/og-image-plugin'
import { photosStaticPlugin } from './plugins/vite/photos-static'
import { siteConfigInjectPlugin } from './plugins/vite/site-config-inject'
import { vibeloftTelemetryPlugin } from './plugins/vite/vibeloft-telemetry'

const devPrint = (): PluginOption => ({
  name: 'dev-print',
  configureServer(server: ViteDevServer) {
    server.printUrls = () => {
      console.info(`  ${green('➜')}  ${dim('Next.js SSR')}: ${cyan('http://localhost:1924')}`)
    }
  },
})

const __dirname = path.dirname(fileURLToPath(import.meta.url))

if (process.env.CI) {
  rmSync(path.join(process.cwd(), 'src/pages/(debug)'), {
    recursive: true,
    force: true,
  })
}
const DEV_NEXT_JS = process.env.DEV_NEXT_JS === 'true'

// 提示：vibeloft-telemetry 插件以 async 方式注入遥测脚本（vibeloft-telemetry.ts），
// 避免遥测域名不可达时 defer 串行阻塞后续模块脚本、拖住 DOMContentLoaded，
// 导致静态门禁（AuthGate → /login）不挂载、应用卡在闪屏的问题。

const ReactCompilerConfig = {
  /* ... */
}

const ROOT = fileURLToPath(new URL('./', import.meta.url))
// Windows 下 resolve() 产出反斜杠路径，glob 会把 \ 当转义符导致匹配不到任何页面，
// 因此统一转成正斜杠
const toGlobPath = (target: string) => resolve(ROOT, target).replaceAll('\\', '/')
const routeGenPlugins: PluginOption[] = [
  routeBuilderPlugin({
    pagePattern: `${toGlobPath('./src/pages')}/**/*.tsx`,
    outputPath: `${toGlobPath('./src/generated-routes.ts')}`,
    enableInDev: true,

    segmentGroupOrder: ['main'],
  }),
]
const staticWebBuildPlugins: PluginOption[] = [
  manifestInjectPlugin(),
  siteConfigInjectPlugin(),
  photosStaticPlugin(),
  VitePWA({
    base: '/',
    scope: '/',
    registerType: 'autoUpdate',
    includeAssets: ['favicon.ico', 'apple-touch-icon.png', 'masked-icon.svg'],
    manifest: {
      name: siteConfig.title,
      short_name: siteConfig.name,
      description: siteConfig.description,
      theme_color: '#1c1c1e',
      background_color: '#1c1c1e',
      display: 'standalone',
      scope: '/',
      start_url: '/',
      icons: [
        {
          src: 'android-chrome-192x192.png',
          sizes: '192x192',
          type: 'image/png',
        },
        {
          src: 'android-chrome-512x512.png',
          sizes: '512x512',
          type: 'image/png',
        },
        {
          src: 'apple-touch-icon.png',
          sizes: '180x180',
          type: 'image/png',
        },
      ],
    },
    workbox: {
      maximumFileSizeToCacheInBytes: 10 * 1024 * 1024, // 10MB
      navigateFallback: '',
      // 预缓存只放图标/小图。JS/CSS 不再进预缓存：
      // 1) 它们已经被 _headers 里的 /assets/*、/vendor/* immutable 缓存了一年，比预缓存更快；
      // 2) navigateFallback 为空，离线本来就打不开页面，预缓存 3.5MB 代码没有收益；
      // 3) 预缓存带 __WB_REVISION__ 查询参数，会绕过 HTTP 缓存重新下载，首次访问后正好和
      //    相册缩略图抢带宽。
      globPatterns: ['**/*.{ico,png,svg,webp}'],
      // 忽略大图片文件;thumbs/ 是相册缩略图,浏览时按需进 images-cache,不在首次访问时一次性全量预缓存
      globIgnores: ['**/*.{jpg,jpeg}', 'thumbs/**'],
      runtimeCaching: [
        {
          // 字体已自托管（同源 /assets/*.woff2），不再需要给 Google Fonts 单独开缓存
          urlPattern: /\/assets\/.*\.woff2$/i,
          handler: 'CacheFirst',
          options: {
            cacheName: 'font-cache',
            expiration: {
              maxEntries: 10,
              maxAgeSeconds: 60 * 60 * 24 * 365, // <== 365 days
            },
          },
        },
        {
          // avif 也要覆盖：登录页壁纸是 avif，不进预缓存（只有过门禁的人才看得到），
          // 但第一次之后应该由 CacheFirst 直接命中，不再走网络
          urlPattern: /\.(?:png|jpg|jpeg|svg|webp|avif)$/,
          handler: 'CacheFirst',
          options: {
            cacheName: 'images-cache',
            expiration: {
              maxEntries: 300,
              maxAgeSeconds: 60 * 60 * 24 * 30, // <== 30 days
            },
          },
        },
      ],
    },
    devOptions: {
      enabled: false, // 开发环境不启用 PWA
    },
  }),

  ogImagePlugin({
    title: siteConfig.title,
    description: siteConfig.description,
    siteName: siteConfig.name,
    siteUrl: siteConfig.url,
  }),
  createHtmlPlugin({
    minify: {
      collapseWhitespace: true,
      keepClosingSlash: true,
      removeComments: true,
      removeRedundantAttributes: true,
      removeScriptTypeAttributes: true,
      removeStyleLinkTypeAttributes: true,
      useShortDoctype: true,
      minifyCSS: true,
      minifyJS: true,
    },
    inject: {
      data: {
        title: siteConfig.title,
        description: siteConfig.description,
      },
    },
  }),
]

const BUILD_FOR_SERVER_SERVE = process.env.BUILD_FOR_SERVER_SERVE === '1'

// 本地 dev 预览登录界面/门禁：AFILMORY_USE_CLOUD=1 时把 index.html 注入的
// `useCloud` 置为 true。仅 serve 模式生效，生产构建不受影响；无真实后端时
// 表单提交与会话查询会失败，属于预期（见 README/AGENTS 说明）。
const devCloudConfigPlugin = (): PluginOption | null => {
  if (process.env.AFILMORY_USE_CLOUD !== '1') {
    return null
  }
  return {
    name: 'dev-use-cloud-config',
    apply: 'serve',
    transformIndexHtml: (html) => html.replace('"useCloud": false', '"useCloud": true'),
  }
}
// https://vitejs.dev/config/
export default defineConfig(() => {
  return {
    base: BUILD_FOR_SERVER_SERVE ? '/static/web/' : '/',
    assetsInclude: ['**/*.wasm'],
    build: {
      rollupOptions: BUILD_FOR_SERVER_SERVE
        ? {
            input: {
              main: path.resolve(__dirname, 'index.html'),
            },
          }
        : undefined,
    },
    plugins: [
      codeInspectorPlugin({
        bundler: 'vite',
        hotKeys: ['altKey'],
      }),
      react({
        babel: {
          plugins: [['babel-plugin-react-compiler', ReactCompilerConfig]],
        },
      }),

      astPlugin,
      tsconfigPaths(),
      checker({
        typescript: true,
        // CI 部署构建跳过类型检查:提速明显,且类型错误由 build.yml 的
        // type-check 步骤负责,不阻塞发布
        enableBuild: !process.env.CI,
        root: __dirname,
      }),

      ...routeGenPlugins,
      createDependencyChunksPlugin([
        // heic-to 内含 libheif（约 3MB），只在真的遇到 HEIC 文件时才按需加载，
        // 不能出现在首屏模块图里（否则闪屏要等它下载+求值完才消失）
        { deps: ['heic-to'], name: 'heic' },
        ['react', 'react-dom'],
        ['i18next', 'i18next-browser-languagedetector', 'react-i18next'],
      ]),
      localesJsonPlugin(),
      tailwindcss(),
      ...(BUILD_FOR_SERVER_SERVE ? [] : staticWebBuildPlugins),
      vibeloftTelemetryPlugin(),
      process.env.analyzer && analyzer(),

      devPrint(),
      devCloudConfigPlugin(),
    ],
    server: {
      port: !DEV_NEXT_JS ? 1924 : 13333, // 1924 年首款 35mm 相机问世
    },
    define: {
      APP_DEV_CWD: JSON.stringify(process.cwd()),
      APP_NAME: JSON.stringify(PKG.name),
      BUILT_DATE: JSON.stringify(new Date().toLocaleDateString()),
      GIT_COMMIT_HASH: JSON.stringify(getGitHash()),
    },
  }
})

function getGitHash() {
  try {
    return execSync('git rev-parse HEAD').toString().trim()
  }
  catch (e) {
    console.error('Failed to get git hash', e)
    return ''
  }
}
