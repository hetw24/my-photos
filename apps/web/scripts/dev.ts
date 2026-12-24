import path from 'node:path'
import process from 'node:process'
import { fileURLToPath } from 'node:url'

import { $ } from 'execa'

import { precheck } from './precheck'

const shouldSkipPrecheck = (): boolean => {
  const value = process.env.AFILMORY_SKIP_PRECHECK
  return value === '1' || value?.toLowerCase() === 'true'
}

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const workdir = path.resolve(__dirname, '..')

async function main() {
  if (shouldSkipPrecheck()) {
    console.log('[dev] AFILMORY_SKIP_PRECHECK=1，跳过照片管线预检，使用现有 photos-manifest.json')
  }
  else {
    await precheck()
  }
  // Get command line arguments excluding node and script name
  const args = process.argv.slice(2)
  await $({ cwd: workdir, stdio: 'inherit' })`vite --host ${args}`
}

main()
