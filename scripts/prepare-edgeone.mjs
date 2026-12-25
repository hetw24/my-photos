#!/usr/bin/env node
/**
 * 把 vite 构建产物(apps/web/dist)整理成 EdgeOne Makers 部署包(deploy/edgeone)。
 *
 *   deploy/edgeone/public/          静态资源(去掉了 index.html)
 *   deploy/edgeone/generated/html.js 首页两个版本:完整清单 / 空清单,打包进中间件
 *
 * 为什么去掉 index.html:首页里内嵌了照片清单,放成静态文件会绕过访问密码。
 * 用法:先 vite build,再 node scripts/prepare-edgeone.mjs
 */
import fs from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const dist = path.join(root, 'apps/web/dist')
const target = path.join(root, 'deploy/edgeone')
const publicDir = path.join(target, 'public')
const generatedDir = path.join(target, 'generated')

const EMPTY_MANIFEST = '{"version":"v10","data":[],"cameras":[],"lenses":[]}'

await fs.rm(publicDir, { recursive: true, force: true })
await fs.rm(generatedDir, { recursive: true, force: true })
await fs.cp(dist, publicDir, { recursive: true })

const indexPath = path.join(publicDir, 'index.html')
const fullHtml = await fs.readFile(indexPath, 'utf8')
await fs.rm(indexPath)
// Cloudflare 专用文件,EdgeOne 用不上
await fs.rm(path.join(publicDir, '_headers'), { force: true })
await fs.rm(path.join(publicDir, '_redirects'), { force: true })

const manifestTag = /<script id="manifest">[\s\S]*?<\/script>/
if (!manifestTag.test(fullHtml)) {
  throw new Error('index.html 里找不到 <script id="manifest">,无法生成上锁版首页')
}
const lockedHtml = fullHtml.replace(manifestTag, `<script id="manifest">window.__MANIFEST__ = ${EMPTY_MANIFEST};</script>`)

await fs.mkdir(generatedDir, { recursive: true })
await fs.writeFile(
  path.join(generatedDir, 'html.js'),
  `// 自动生成,勿改\nexport const FULL_HTML = ${JSON.stringify(fullHtml)}\nexport const LOCKED_HTML = ${JSON.stringify(lockedHtml)}\n`,
)

// 构建机上设了 ACCESS_PASSWORD 就记下「必须上锁」:万一线上读不到密码,中间件会全锁而不是公开
await fs.writeFile(
  path.join(generatedDir, 'config.js'),
  `// 自动生成,勿改\nexport const GATE_REQUIRED = ${Boolean(process.env.ACCESS_PASSWORD)}\n`,
)

const leftovers = []
for await (const file of fs.glob('**/*.html', { cwd: publicDir })) {
  leftovers.push(file)
}
console.log(`EdgeOne 部署包已就绪:首页 ${(fullHtml.length / 1024).toFixed(0)} KB${leftovers.length ? `;其他 HTML:${leftovers.join(', ')}` : ''}`)
