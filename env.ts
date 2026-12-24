import 'dotenv-expand/config'

import { createEnv } from '@t3-oss/env-core'
import { z } from 'zod'

export const env = createEnv({
  server: {
    S3_REGION: z.string().default('us-east-1'),
    S3_ACCESS_KEY_ID: z.string().min(1).optional(),
    S3_SECRET_ACCESS_KEY: z.string().min(1).optional(),
    S3_ENDPOINT: z
      .string()
      .default('https://s3.us-east-1.amazonaws.com')
      .optional(),
    S3_BUCKET_NAME: z.string().min(1).optional(),
    S3_PREFIX: z.string().default('').optional(),
    S3_CUSTOM_DOMAIN: z.string().default('').optional(),
    S3_EXCLUDE_REGEX: z.string().optional(),

    PG_CONNECTION_STRING: z.string().min(1).optional(),

    // Google Drive (photo source) credentials for the builder pipeline
    // 允许空值:未配置时由各命令给出明确指引,而不是整体校验失败
    GOOGLE_DRIVE_CLIENT_ID: z.string().optional(),
    GOOGLE_DRIVE_CLIENT_SECRET: z.string().optional(),
    GOOGLE_DRIVE_REFRESH_TOKEN: z.string().optional(),

    // Google Photos (Photo Picker) credentials for the builder pipeline
    GOOGLE_PHOTOS_CLIENT_ID: z.string().optional(),
    GOOGLE_PHOTOS_CLIENT_SECRET: z.string().optional(),
    GOOGLE_PHOTOS_REFRESH_TOKEN: z.string().optional(),

    // Git token for uploading updated manifest to remote repository
    GIT_TOKEN: z.string().optional(),
  },
  runtimeEnv: process.env,
  isServer: typeof window === 'undefined',
})
