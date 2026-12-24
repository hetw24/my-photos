import type { Plugin } from 'vite'

import { siteConfig } from '../../../../site.config'

/** index.html 中的注释占位符,构建时由本插件替换为遥测脚本或移除 */
const TELEMETRY_PLACEHOLDER = '<!-- vibeloft-telemetry -->'

const TELEMETRY_SRC = 'https://vibeloft.ai/telemetry/v1.js'
const TELEMETRY_PRODUCT_ID = 'e99696d9-d5af-492b-8768-67d12f09af2c'
const TELEMETRY_AUTH_KEY = 'vl_web.cXoOzToLqG2I4TrBn6p0KViwbFjw3DhQ0AWkGp5Xixs'

/**
 * 遥测脚本不再直接写在 `<head>` 里,而是装进一个引导脚本:
 * 等 `load`(首屏脚本与首屏图片都下完)之后的空闲时段才真正插入 `<script src>`。
 *
 * 它是第三方跨域资源 —— 既设不了缓存头、SW 也管不到,`async` 也只能保证"不阻塞解析",
 * 下载本身仍然和首屏模块脚本、相册缩略图抢带宽。延后到首屏之后就没有这个竞争了。
 *
 * 兜底:`load` 迟迟不来(比如首屏图片很慢)时,最多等 4s 就发,避免整页没有上报。
 */
const TELEMETRY_SCRIPT = `<script id="vibeloft-telemetry-loader">
      (function () {
        var fired = false
        function inject() {
          if (fired) return
          fired = true
          var el = document.createElement('script')
          el.id = 'vibeloft-telemetry'
          el.async = true
          el.src = '${TELEMETRY_SRC}'
          el.setAttribute('data-vl-product-id', '${TELEMETRY_PRODUCT_ID}')
          el.setAttribute('data-vl-auth-key', '${TELEMETRY_AUTH_KEY}')
          document.head.appendChild(el)
        }
        function schedule() {
          if ('requestIdleCallback' in window) window.requestIdleCallback(inject, { timeout: 1500 })
          else setTimeout(inject, 500)
        }
        if (document.readyState === 'complete') schedule()
        else window.addEventListener('load', schedule, { once: true })
        setTimeout(inject, 4000)
      })()
    </script>`

/**
 * VibeLoft 遥测 opt-out 插件。
 *
 * 与 manifest-inject 一样用字符串替换处理 index.html:
 * - enabled(默认):把 `<!-- vibeloft-telemetry -->` 占位注释替换为遥测引导脚本
 * - disabled(config.json 设置 telemetry.vibeloft: false):占位注释替换为空,产物完全不含遥测
 * 静态与 server-serve 构建都会执行(SaaS 默认按仓库 config.json 保留脚本)。
 */
export function vibeloftTelemetryPlugin(): Plugin {
  const enabled = siteConfig.telemetry?.vibeloft !== false

  return {
    name: 'vibeloft-telemetry',

    transformIndexHtml(html) {
      if (enabled) {
        return html.replace(TELEMETRY_PLACEHOLDER, TELEMETRY_SCRIPT)
      }

      return html.replace(TELEMETRY_PLACEHOLDER, '')
    },
  }
}
