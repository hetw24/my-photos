// CI 用的照片同步配置(.github/workflows/sync-photos.yml 会把它复制成 builder.config.ts)。
// 凭据与文件夹 ID 全部来自仓库 Secrets,本文件不含任何私密信息。
import { defineBuilderConfig } from '@afilmory/builder'

export default defineBuilderConfig(() => ({
  storage: {
    provider: 'google-drive',
    folderId: process.env.GOOGLE_DRIVE_FOLDER_ID ?? '',
    clientId: process.env.GOOGLE_DRIVE_CLIENT_ID,
    clientSecret: process.env.GOOGLE_DRIVE_CLIENT_SECRET,
    refreshToken: process.env.GOOGLE_DRIVE_REFRESH_TOKEN,
  },
  system: {
    processing: {
      // 与本地 builder.config.ts 保持一致:照片 ID 带 8 位摘要后缀,否则所有照片链接都会变
      digestSuffixLength: 8,
      enableLivePhotoDetection: true,
      xmp: {
        keywords: true,
        regions: true,
      },
    },
  },
}))
