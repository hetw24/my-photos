import http from 'node:http'
import { join } from 'node:path'

import '../load-root-env.js'
import process from 'node:process'
import { fileURLToPath } from 'node:url'

import { loadBuilderConfig } from '../config/index.js'
import { logger } from '../logger/index.js'
import type { GoogleDriveConfig } from '../storage/interfaces.js'
import { resolveGoogleDriveCredentials } from '../storage/providers/google-drive-provider.js'
import { GOOGLE_DRIVE_SCOPES } from './client.js'

/**
 * Google Drive OAuth 授权助手。
 *
 * 在本机起一个临时 loopback HTTP 服务接收授权码,引导用户在浏览器完成
 * Google 登录与授权,换取长期有效的 refresh token 并打印出来。
 *
 * 前置条件:在 Google Cloud Console 创建「桌面应用」类型的 OAuth 客户端
 * 并启用 Google Drive API。loopback 重定向(127.0.0.1 任意端口)无需预注册。
 */
async function main() {
  const builderConfig = await loadBuilderConfig({
    cwd: join(fileURLToPath(import.meta.url), '../../../../..'),
  })

  const storage = builderConfig.user?.storage
  if (!storage || storage.provider !== 'google-drive') {
    logger.main.error('当前 builder.config.ts 的 storage.provider 不是 \'google-drive\'，无法执行授权流程')
    process.exit(1)
  }

  const { clientId, clientSecret, refreshToken } = resolveGoogleDriveCredentials(storage as GoogleDriveConfig)
  if (refreshToken) {
    logger.main.warn('配置中已存在 refreshToken。如需重新授权（例如切换账号），请继续。')
  }

  if (!clientId || !clientSecret) {
    logger.main.error('缺少 clientId / clientSecret：请先在 builder.config.ts 或环境变量 GOOGLE_DRIVE_CLIENT_ID / GOOGLE_DRIVE_CLIENT_SECRET 中配置')
    process.exit(1)
  }

  const server = http.createServer()
  const redirectPort = await new Promise<number>((resolve, reject) => {
    server.once('error', reject)
    server.listen(0, '127.0.0.1', () => {
      const address = server.address()
      if (address && typeof address === 'object') {
        resolve(address.port)
      }
      else {
        reject(new Error('无法分配 loopback 端口'))
      }
    })
  })
  const redirectUri = `http://127.0.0.1:${redirectPort}`

  const authUrl = new URL('https://accounts.google.com/o/oauth2/v2/auth')
  authUrl.searchParams.set('client_id', clientId)
  authUrl.searchParams.set('redirect_uri', redirectUri)
  authUrl.searchParams.set('response_type', 'code')
  authUrl.searchParams.set('scope', GOOGLE_DRIVE_SCOPES.join(' '))
  authUrl.searchParams.set('access_type', 'offline')
  authUrl.searchParams.set('prompt', 'consent')

  const authorizationCode = await new Promise<string>((resolve, reject) => {
    const timeout = setTimeout(() => {
      reject(new Error('等待授权回调超时（10 分钟），请重新运行'))
    }, 10 * 60 * 1000).unref()

    server.on('request', (req, res) => {
      const requestUrl = new URL(req.url ?? '/', redirectUri)
      const code = requestUrl.searchParams.get('code')
      const error = requestUrl.searchParams.get('error')

      if (error) {
        res.writeHead(400, { 'Content-Type': 'text/html; charset=utf-8' })
        res.end('<h1>授权失败</h1><p>已取消授权，请关闭此页面并重新运行命令。</p>')
        clearTimeout(timeout)
        reject(new Error(`Google 返回授权错误：${error}`))
        return
      }

      if (code) {
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' })
        res.end('<h1>授权成功</h1><p>已收到授权码，请回到终端查看 refresh token，然后可以关闭此页面。</p>')
        clearTimeout(timeout)
        resolve(code)
        return
      }

      res.writeHead(404, { 'Content-Type': 'text/html; charset=utf-8' })
      res.end('<h1>未知请求</h1>')
    })

    logger.main.box({
      title: 'Google Drive 授权',
      message: [
        '请在浏览器中打开以下链接并完成登录授权：',
        '',
        authUrl.toString(),
      ].join('\n'),
    })
  })

  try {
    const tokenResponse = await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: new URLSearchParams({
        client_id: clientId,
        client_secret: clientSecret,
        code: authorizationCode,
        grant_type: 'authorization_code',
        redirect_uri: redirectUri,
      }),
    })

    if (!tokenResponse.ok) {
      let detail = ''
      try {
        const body = await tokenResponse.json()
        detail = body?.error_description ?? JSON.stringify(body)
      }
      catch {
        detail = await tokenResponse.text().catch(() => '')
      }
      throw new Error(`换取令牌失败（HTTP ${tokenResponse.status}）：${detail}`)
    }

    const tokenData = (await tokenResponse.json()) as { refresh_token?: string }
    if (!tokenData.refresh_token) {
      throw new Error('Google 未返回 refresh_token。请确认使用的是首次授权（或在 Google 账号设置中移除应用授权后重试）。')
    }

    logger.main.success('授权完成！请将以下 refreshToken 填入 builder.config.ts 的 google-drive 配置：')
    logger.main.info('')
    logger.main.info(tokenData.refresh_token)
    logger.main.info('')
    logger.main.info('提示：refreshToken 属于敏感凭据，不要提交到代码仓库，可改用环境变量 GOOGLE_DRIVE_REFRESH_TOKEN。')
  }
  finally {
    server.close()
  }
}

main().catch((error) => {
  logger.main.error(error instanceof Error ? error.message : String(error))
  process.exit(1)
})
