import path from 'node:path'
import { fileURLToPath } from 'node:url'

const dirname = path.dirname(fileURLToPath(import.meta.url))
// 直接读取 builder 输出的规范 manifest（apps/web/src/data/photos-manifest.json），
// 不依赖 packages/data 下的 git 符号链接（Windows zip 解压会丢失链接语义）
export const MANIFEST_PATH = path.resolve(dirname, '../../../src/data/photos-manifest.json')

export const MONOREPO_ROOT_PATH = path.resolve(dirname, '../../../../..')
