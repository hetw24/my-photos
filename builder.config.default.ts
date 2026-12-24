import os from 'node:os'

import { defineBuilderConfig, githubRepoSyncPlugin } from '@afilmory/builder'

import { env } from './env.js'

export default defineBuilderConfig(() => ({
  storage: {
    // "provider": "local",
    // "basePath": "./apps/web/public/photos",
    // "baseUrl": "/photos"

    // Google Drive 同步示例（仓库零图片：访客经 /gd/{fileId} 实时取图,CF 环境变量配置凭据）：
    // 照片放入 Drive 文件夹(可含多级子文件夹,子文件夹名自动成为标签)后:
    // 1. pnpm --filter @afilmory/builder google-drive:auth  获取 refreshToken
    // "provider": "google-drive",
    // "folderId": "你的 Drive 文件夹 ID",
    // "clientId": env.GOOGLE_DRIVE_CLIENT_ID,
    // "clientSecret": env.GOOGLE_DRIVE_CLIENT_SECRET,
    // "refreshToken": env.GOOGLE_DRIVE_REFRESH_TOKEN,

    // Google Photos（Photo Picker）同步示例：
    // 1. pnpm --filter @afilmory/builder google-photos:auth  获取 refreshToken
    // 2. pnpm --filter @afilmory/builder google-photos:sync  在浏览器勾选照片并下载原图
    // "provider": "google-photos",
    // "clientId": env.GOOGLE_PHOTOS_CLIENT_ID,
    // "clientSecret": env.GOOGLE_PHOTOS_CLIENT_SECRET,
    // "refreshToken": env.GOOGLE_PHOTOS_REFRESH_TOKEN,
    //
    // 不想让原图进仓库/站点？加上下面两行：
    // 原图只在同步加工阶段临时存在，仓库仅保留网页压缩图 + photos-index.json 索引
    // "publishOriginals": false,
    // （建议同时在 system.processing 里调大 thumbnailWidth，如 1920，保证查看器清晰度）

    provider: 's3',
    bucket: env.S3_BUCKET_NAME,
    region: env.S3_REGION,
    endpoint: env.S3_ENDPOINT,
    accessKeyId: env.S3_ACCESS_KEY_ID,
    secretAccessKey: env.S3_SECRET_ACCESS_KEY,
    prefix: env.S3_PREFIX,
    customDomain: env.S3_CUSTOM_DOMAIN,
    excludeRegex: env.S3_EXCLUDE_REGEX,
    maxFileLimit: 1000,
    keepAlive: true,
    maxSockets: 64,
    connectionTimeoutMs: 5_000,
    socketTimeoutMs: 30_000,
    requestTimeoutMs: 20_000,
    idleTimeoutMs: 10_000,
    totalTimeoutMs: 60_000,
    retryMode: 'standard',
    maxAttempts: 3,
    downloadConcurrency: 16,
  },
  system: {
    processing: {
      defaultConcurrency: 10,
      enableLivePhotoDetection: true,
      digestSuffixLength: 8,
      xmp: {
        keywords: true,
        regions: true,
      },
    },
    observability: {
      showProgress: true,
      showDetailedStats: true,
      logging: {
        verbose: false,
        level: 'info',
        outputToFile: false,
      },
      performance: {
        worker: {
          workerCount: os.cpus().length * 2,
          timeout: 30_000,
          useClusterMode: true,
          workerConcurrency: 2,
        },
      },
    },
  },
  // plugins: [thumbnailStoragePlugin()],
  plugins: [
    githubRepoSyncPlugin({
      repo: {
        enable: false,
        url: process.env.BUILDER_REPO_URL ?? '',
        token: env.GIT_TOKEN,
        branch: process.env.BUILDER_REPO_BRANCH ?? 'main',
      },
    }),
  ],
}))
