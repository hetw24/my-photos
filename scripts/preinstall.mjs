#!/usr/bin/env node
/**
 * 安装前引导：仓库缺少本地配置文件时，从模板复制一份。
 *
 * 跨平台替代原先的 `scripts/preinstall.sh`（Windows 上没有 `sh`，
 * 会让 `pnpm install` 直接失败）。
 *
 * 两个文件都是「存在即跳过」，不会覆盖你已经改过的配置。
 */
import { copyFileSync, existsSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')

/** [目标文件, 模板文件] */
const SEEDS = [
  ['config.json', 'config.example.json'],
  ['builder.config.ts', 'builder.config.default.ts'],
]

for (const [target, template] of SEEDS) {
  const targetPath = resolve(root, target)
  if (existsSync(targetPath)) {
    continue
  }

  const templatePath = resolve(root, template)
  if (!existsSync(templatePath)) {
    console.warn(`[preinstall] 跳过 ${target}：模板 ${template} 不存在`)
    continue
  }

  copyFileSync(templatePath, targetPath)
  console.log(`[preinstall] 已从 ${template} 生成 ${target}`)
}
