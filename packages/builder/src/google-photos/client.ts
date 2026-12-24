import { Buffer } from 'node:buffer'

import { backoffDelay, sleep } from '@afilmory/utils'
import consola from 'consola'

const logger = consola.withTag('GOOGLE_PHOTOS')

const OAUTH_TOKEN_URL = 'https://oauth2.googleapis.com/token'
const PICKER_API_BASE = 'https://photospicker.googleapis.com/v1'

/**
 * Photo Picker 的只读权限。
 * 2025-03 起 Library API 全库读取 scope 已停止发放，这是官方仅存的
 * 面向新应用的读取途径（用户手动勾选照片）。
 */
export const GOOGLE_PHOTOS_SCOPES = ['https://www.googleapis.com/auth/photospicker.mediaitems.readonly']

export interface GooglePhotosCredentials {
  clientId: string
  clientSecret: string
  refreshToken: string
}

export interface PickerSession {
  /** 会话 ID */
  id: string
  /** 用户在浏览器中打开并勾选照片的入口链接 */
  pickerUri: string
  /** 会话过期时间（ISO 8601） */
  expireTime?: string
  /** 用户是否已完成勾选 */
  mediaItemsSet?: boolean
  pollingConfig?: {
    pollInterval?: string
  }
}

export interface PickedMediaItem {
  id: string
  type?: 'PHOTO' | 'VIDEO'
  mediaFile?: {
    baseUrl?: string
    mimeType?: string
    filename?: string
    mediaFileMetadata?: {
      creationTime?: string
      width?: number
      height?: number
    }
  }
}

export interface GoogleTokenCache {
  accessToken: string
  expiresAt: number
}

/** Google API 返回错误时抛出的异常，附带状态码便于针对性处理 */
export class GoogleApiError extends Error {
  status: number

  constructor(message: string, status: number) {
    super(message)
    this.name = 'GoogleApiError'
    this.status = status
  }
}

async function parseErrorResponse(response: Response): Promise<never> {
  let detail = ''
  try {
    const body = await response.json()
    detail = body?.error?.message ?? JSON.stringify(body)
  }
  catch {
    detail = await response.text().catch(() => '')
  }
  throw new GoogleApiError(`Google API 请求失败（HTTP ${response.status}）：${detail}`, response.status)
}

export class GooglePhotosClient {
  private credentials: GooglePhotosCredentials
  private tokenCache: GoogleTokenCache | null = null

  constructor(credentials: GooglePhotosCredentials) {
    this.credentials = credentials
  }

  /** 用刷新令牌换取访问令牌，带过期缓存（提前 60 秒刷新） */
  async getAccessToken(): Promise<string> {
    if (this.tokenCache && this.tokenCache.expiresAt > Date.now() + 60_000) {
      return this.tokenCache.accessToken
    }

    const response = await fetch(OAUTH_TOKEN_URL, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: new URLSearchParams({
        client_id: this.credentials.clientId,
        client_secret: this.credentials.clientSecret,
        refresh_token: this.credentials.refreshToken,
        grant_type: 'refresh_token',
      }),
    })

    if (!response.ok) {
      await parseErrorResponse(response)
    }

    const data = (await response.json()) as { access_token?: string, expires_in?: number }
    if (!data.access_token) {
      throw new Error('Google API 未返回 access_token，请检查 OAuth 凭据')
    }

    this.tokenCache = {
      accessToken: data.access_token,
      expiresAt: Date.now() + (data.expires_in ?? 3600) * 1000,
    }
    return this.tokenCache.accessToken
  }

  /** 创建一个 Photo Picker 会话 */
  async createPickerSession(): Promise<PickerSession> {
    const accessToken = await this.getAccessToken()
    const response = await fetch(`${PICKER_API_BASE}/sessions`, {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({}),
    })

    if (!response.ok) {
      await parseErrorResponse(response)
    }

    return (await response.json()) as PickerSession
  }

  /** 查询 Picker 会话状态 */
  async getPickerSession(sessionId: string): Promise<PickerSession> {
    const accessToken = await this.getAccessToken()
    const response = await fetch(`${PICKER_API_BASE}/sessions/${encodeURIComponent(sessionId)}`, {
      headers: {
        Authorization: `Bearer ${accessToken}`,
      },
    })

    if (!response.ok) {
      await parseErrorResponse(response)
    }

    return (await response.json()) as PickerSession
  }

  /** 分页列出会话中被勾选的媒体项 */
  async listPickedMediaItems(sessionId: string, pageToken?: string): Promise<{
    mediaItems: PickedMediaItem[]
    nextPageToken?: string
  }> {
    const accessToken = await this.getAccessToken()
    const params = new URLSearchParams({
      sessionId,
      pageSize: '50',
    })
    if (pageToken) {
      params.set('pageToken', pageToken)
    }

    const response = await fetch(`${PICKER_API_BASE}/mediaItems?${params.toString()}`, {
      headers: {
        Authorization: `Bearer ${accessToken}`,
      },
    })

    if (!response.ok) {
      await parseErrorResponse(response)
    }

    return (await response.json()) as { mediaItems?: PickedMediaItem[], nextPageToken?: string } as {
      mediaItems: PickedMediaItem[]
      nextPageToken?: string
    }
  }

  /**
   * 下载原图字节（附带 EXIF 等元数据）。
   * baseUrl 仅约 60 分钟有效，必须在会话有效期内尽快下载。
   */
  async downloadOriginal(baseUrl: string, mimeType?: string): Promise<Buffer> {
    // 视频：=dv；图片：=d（含元数据的原始字节）
    const suffix = mimeType?.startsWith('video/') ? '=dv' : '=d'
    const url = `${baseUrl}${suffix}`

    for (let attempt = 1; attempt <= 3; attempt++) {
      try {
        const response = await fetch(url)
        if (!response.ok) {
          throw new GoogleApiError(`原图下载失败（HTTP ${response.status}）`, response.status)
        }
        const buffer = Buffer.from(await response.arrayBuffer())
        if (buffer.length === 0) {
          throw new GoogleApiError('原图下载内容为空', response.status)
        }
        return buffer
      }
      catch (error) {
        if (attempt === 3) {
          throw error
        }
        logger.warn(`下载原图失败（第 ${attempt} 次），重试中：${error instanceof Error ? error.message : String(error)}`)
        await sleep(backoffDelay(attempt))
      }
    }

    throw new Error('unreachable')
  }
}

/** 将 pollInterval（如 "5s"）解析为毫秒 */
export function parsePollInterval(interval: string | undefined): number {
  const match = interval?.match(/^(\d+(?:\.\d+)?)s$/)
  if (match) {
    return Math.max(1000, Number.parseFloat(match[1]) * 1000)
  }
  return 3000
}

/** 清理文件名中的非法字符，避免落到不同文件系统时出问题 */
export function sanitizeFilename(filename: string): string {
  const cleaned = filename
    .replaceAll(/[\\/:*?"<>|]/g, '_')
    .replaceAll(/\p{Cc}/gu, '')
    .trim()
  return cleaned === '' || cleaned === '.' || cleaned === '..' ? '_' : cleaned
}
