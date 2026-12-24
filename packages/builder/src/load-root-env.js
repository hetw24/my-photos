// 将 DOTENV_CONFIG_PATH 指向仓库根目录的 .env。
// 必须在 'dotenv-expand/config' 之前导入:管线经 pnpm --filter 运行时
// cwd 是 packages/builder,默认只会读 packages/builder/.env 而漏掉根目录的。
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const repoRootEnvPath = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '../../../.env',
)

if (fs.existsSync(repoRootEnvPath)) {
  process.env.DOTENV_CONFIG_PATH = repoRootEnvPath
}
