<p align="center">
  <strong>📸 我的照片画廊</strong>
</p>

<p align="center">
  基于 <a href="https://github.com/Afilmory/Afilmory">Afilmory</a> 的个人摄影画廊 · 纯静态部署在 Cloudflare Pages
</p>

---

一个现代化的照片画廊:瀑布流布局、专业 EXIF 展示、WebGL 图像查看器。照片通过 Google Photos 授权同步,整站构建为纯静态文件托管在 Cloudflare Pages 上——没有服务器、没有数据库、没有运维。

## ✨ 特性

- 🖼️ **瀑布流画廊** — 高性能虚拟化布局,网格 / 列表两种视图
- 🔍 **专业查看器** — WebGL 渲染、缩放、EXIF 参数面板、直方图分析
- 📷 **Google Drive 图源** — 照片放在自己的 Drive 文件夹,子文件夹名自动成为标签;仓库零图片
- 🔄 **Google Photos 可选** — 也可通过 Photo Picker API 导入(见 `docs/builder.md`)
- ⚡ **全静态托管** — 原图、缩略图、清单全部打进站点,访客流量 100% 走 Cloudflare Pages,不依赖任何后端
- 🚀 **自动部署** — 推送到 `main` 自动构建上线,也可在 Actions 页面一键手动部署
- 🖼️ **轻量缩略图** — 部署时把缩略图压成 720px WebP 打进静态资源,首屏不再逐张回源 Google Drive
- 🔑 **服务端访问密码(可选)** — 在仓库 Secrets 设置 `ACCESS_PASSWORD` 即整站上锁,密码由 Worker 校验,不进代码和构建产物
- 🔒 **默认禁止搜索引擎收录** — `robots.txt` + `noindex` 双保险;想被收录时移除两者并恢复 sitemap 生成即可

## 🧱 工作原理

```
Google Drive 文件夹 ── build:manifest(临时下载加工)──▶ photos-manifest.json(纯 JSON)
        ▲                                                          │
        │                                                   commit 到 GitHub
        │                                                          ▼
        └────── 实时流式取图 ◀── /gd/{fileId} 代理 ◀── GitHub Actions 构建 ◀── Cloudflare Pages
```

**仓库里没有任何图片文件**:照片的家是 Google Drive 文件夹,构建时只是临时下载用于提取 EXIF 和生成 blurhash 占位图,处理完即弃。访客查看照片时,Cloudflare Pages Function(`/gd/{fileId}`)凭你配置在 CF 环境变量里的凭据实时从 Drive 流式取回——字节从 Google 直达访客浏览器,任何地方都不留存副本。

## 🚀 快速开始

### 环境要求

- Node.js 22+
- pnpm 11(corepack 自动获取:`corepack enable`;Windows 下用 `corepack pnpm` 代替 `pnpm`)
- Git

### 首次配置

```bash
# 1. 安装依赖
pnpm install

# 2. 站点品牌配置(必须提交到仓库)
#    修改 name/title/description/url:url 填最终访问域名,影响 sitemap 和 OG 链接
cp config.example.json config.json

# 3. 照片源配置(含凭据,不提交)
cp builder.config.default.ts builder.config.ts
```

### 接入照片(Google Drive)

照片的家是 **Google Drive 的一个文件夹**(可含多级子文件夹,子文件夹名自动成为照片标签,如 `风景/北海道/xxx.jpg` 会得到标签 `风景`、`北海道`)。仓库与站点**不保存任何图片文件**——访客查看时由 Cloudflare Pages Function(`/gd/{fileId}`)实时从 Drive 流式取回,看完即走。

> 为什么不用 Google Photos 做图源?2025 年 3 月起 Google 关闭了全库读取 API,Picker 会话过期后媒体项即不可访问,无法实现"实时取图、不留存";Drive 则支持随时按文件 ID 取回,是 Google 家族里唯一满足该架构的图源(参考 [Apple-Photos-By-CF-and-GD](https://github.com/doublog/Apple-Photos-By-CF-and-GD) 的思路,但 Drive 文件无需设置公开权限)。

**1. Google Cloud 准备(一次性)**

- 在 [Google Cloud Console](https://console.cloud.google.com/) 同一项目里启用 **Google Drive API**
- OAuth 客户端(桌面应用)沿用,拿到 Client ID 和 Client Secret

**2. 上传照片到 Drive 文件夹**

按分类建子文件夹(子文件夹名 = 标签),从文件夹 URL `.../folders/<ID>` 复制文件夹 ID。

**3. 配置凭据(不进仓库)**

`builder.config.ts` 只填文件夹 ID;凭据走 `.env`:

```bash
pnpm --filter @afilmory/builder google-drive:auth  # 浏览器授权后终端打印 refreshToken
```

```
GOOGLE_DRIVE_CLIENT_ID=...
GOOGLE_DRIVE_CLIENT_SECRET=...
GOOGLE_DRIVE_REFRESH_TOKEN=...
```

**4. 构建 manifest**

```bash
pnpm build:manifest   # 实时枚举 Drive、临时下载原图提取 EXIF,处理完即弃
```

增删改 Drive 里的照片后重新运行即可,清单自动跟随(删除的文件自动从画廊移除)。

**5. 提交 + 配置 CF 环境变量**

```bash
git add apps/web/src/data/photos-manifest.json
git commit -m "photos: sync"
git push   # 推送后自动构建部署
```

在 Cloudflare Pages 项目(Settings → Environment variables)添加同样的三个 `GOOGLE_DRIVE_*` 变量——`/gd/{fileId}` 代理路由(Function 运行时)靠它们实时取图。

> 也可以改用其他照片源:Google Photos(Photo Picker,含"无原图模式")、S3/R2、Backblaze B2、GitHub 仓库、本地目录、Eagle 库,见 `builder.config.default.ts` 与 `docs/builder.md`。

## 🚢 部署

### 方式一:GitHub Actions(推荐)

仓库内置 [`.github/workflows/deploy-web.yml`](.github/workflows/deploy-web.yml):推送到 `main` 自动部署,也可在 **Actions → Deploy Web Gallery → Run workflow** 手动触发。

首次使用需在仓库 **Settings → Secrets and variables → Actions** 添加:

| Secret | 说明 |
| --- | --- |
| `CLOUDFLARE_API_TOKEN` | Cloudflare 仪表盘 → My Profile → API Tokens,用 "Cloudflare Pages — Edit" 模板创建 |
| `CLOUDFLARE_ACCOUNT_ID` | Cloudflare 仪表盘右侧栏的账户 ID |

Cloudflare 侧无需预先创建 Pages 项目,首次部署会自动创建(项目名 `afilmory-web`,可在工作流最后一行修改)。

### 方式二:Cloudflare Pages Git 集成

在 Cloudflare Pages 控制台连接本仓库:

- 构建命令:`pnpm install --frozen-lockfile && pnpm --filter web exec vite build`
- 输出目录:`apps/web/dist`
- 环境变量:`NODE_VERSION=22`

### 手动部署

```bash
pnpm --filter web exec vite build
pnpm dlx wrangler@4 pages deploy apps/web/dist --project-name=afilmory-web --branch=main
```

> Cloudflare Pages 限制:单文件 25 MiB、单次部署 2 万文件。照片量极大时改用 S3/R2 托管原图,见 `docs/deployment.md`。

## 🛠️ 本地开发

```bash
pnpm dev                        # 开发服务器(带 SSR 包装)
pnpm --filter web dev           # 仅前端 SPA

pnpm build:manifest             # 重建照片清单与缩略图(增量)
pnpm build:manifest -- --force  # 全量重建

pnpm --filter web type-check    # 前端类型检查
pnpm lint                       # ESLint(自动修复)
pnpm format                     # Prettier
```

本地预览生产构建:

```bash
pnpm --filter web exec vite build
pnpm --filter web exec vite preview
```

## 📁 仓库结构

```
├── config.json               # 站点品牌配置(公开信息,随仓库提交)
├── builder.config.ts         # 照片源配置(含凭据,不提交)
├── builder.config.default.ts # 配置模板与示例
├── .github/workflows/
│   └── deploy-web.yml        # Cloudflare Pages 一键部署
├── apps/web/                 # 画廊前端(Vite + React 19),部署产物
│   ├── src/data/photos-manifest.json  # 照片元数据清单(纯 JSON,随仓库提交)
│   ├── functions/gd/[id].js  #   CF Pages Function:/gd/{fileId} 实时 Drive 代理
│   └── public/_redirects     #   SPA 深链接回退规则
├── packages/builder/         # 照片管线 CLI(含 Google Photos provider)
├── packages/data/            # 照片清单加载器
├── packages/typing/          # 共享类型
└── docs/                     # 详细文档(deployment.md / builder.md)
```

## 🔁 Drive 新照片自动同步(可选)

1. 仓库 Secrets 添加 `GOOGLE_DRIVE_FOLDER_ID`、`GOOGLE_DRIVE_CLIENT_ID`、`GOOGLE_DRIVE_CLIENT_SECRET`、`GOOGLE_DRIVE_REFRESH_TOKEN`
2. 按 `scripts/apps-script/drive-watch.gs` 顶部说明,把脚本放进 Google Apps Script 并运行一次 `setup`
3. 之后 Drive 文件夹有变动,一小时内 `Sync Photos` 工作流会自动更新清单并部署;也可在 Actions 页面手动运行

## 🔑 访问密码(可选)

在仓库 **Settings → Secrets and variables → Actions** 新增 `ACCESS_PASSWORD`,下次部署时工作流会把它同步为 Worker Secret:

- 未输入密码的访客:首页照片清单为空,`/gd/*` 原图与 `/thumbs/*` 缩略图一律 401,绕过前端也拿不到照片
- 输入正确后 Worker 下发 HttpOnly 签名 Cookie,30 天有效;改密码后所有已登录浏览器自动失效
- 不设置则相册公开。要关闭已开启的密码:删掉 GitHub Secret,并执行 `cd apps/web && pnpm dlx wrangler@4 secret delete ACCESS_PASSWORD`

## 🔄 与上游 Afilmory 的差异

以下即 ANL v1.0 §4.2 要求的修改声明(修改日期:2026-09):

- ➕ 新增 `google-photos` 存储 provider(Photo Picker API 同步,详见 `docs/builder.md`)
- ➕ 新增 GitHub Actions 一键部署 Cloudflare Pages 工作流(`deploy-web.yml`)
- ➖ 移除地图模式(地图页、EXIF 面板小地图与 MapLibre 依赖)
- ➕ 服务端访问密码:Worker 校验 `ACCESS_PASSWORD`,替代原先只在浏览器里比对哈希的静态门禁
- ⚡ 构建期静态 WebP 缩略图(`scripts/build-static-thumbs.mjs`),`@afilmory/sdk` 拆出 zod、`file-type` 改按需加载以缩小首屏包
- ➖ 移除 RSS 订阅(生成逻辑、后端服务与 UI 入口),保留 `sitemap.xml`
- 🔧 修复 Windows 本地构建:Vite 插件路径解析(`fileURLToPath`)与路由生成 glob(反斜杠)问题
- 🔧 SPA 构建直接读取 `apps/web/src/data/photos-manifest.json`,不再依赖 git 符号链接
- 🔧 页脚常驻 "Powered by Afilmory" 署名(满足 ANL v1.0 §4.1 UI 署名要求)

## 📄 许可

上游 Afilmory 采用 [ANL v1.0](./LICENSE) 双轨许可:

- **库代码**(`packages/*` 等可复用模块):MIT License
- **项目代码**(`apps/web`、构建与部署脚本等):**AGPL-3.0-or-later**,附加 UI 署名要求(§4.1)——站点页脚已内置 "Powered by Afilmory" 声明,部署时请保留

照片内容版权归站点所有者所有。
