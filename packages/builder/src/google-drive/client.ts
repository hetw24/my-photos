import { Buffer } from 'node:buffer'

import { backoffDelay, sleep } from '@afilmory/utils'
import consola from 'consola'

const logger = consola.withTag('GOOGLE_DRIVE')

const OAUTH_TOKEN_URL = 'https://oauth2.googleapis.com/token'
const DRIVE_API_BASE = 'https://www.googleapis.com/drive/v3'

/** 只读访问 Drive 文件(含代答父文件夹查询),足以完成列表与下载 */
export const GOOGLE_DRIVE_SCOPES = ['https://www.googleapis.com/auth/drive.readonly']

export const FOLDER_MIME_TYPE = 'application/vnd.google-apps.folder'

export interface GoogleDriveCredentials {
  clientId: string
  clientSecret: string
  refreshToken: string
}

export interface DriveFileMeta {
  id: string
  name: string
  mimeType: string
  size?: string | number
  md5Checksum?: string
  createdTime?: string
  imageMediaMetadata?: {
    time?: string
    width?: number
    height?: number
  }
}

export class GoogleDriveError extends Error {
  status: number

  constructor(message: string, status: number) {
    super(message)
    this.name = 'GoogleDriveError'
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
  throw new GoogleDriveError(`Drive API 请求失败（HTTP ${response.status}）：${detail}`, response.status)
}

export class GoogleDriveClient {
  private credentials: GoogleDriveCredentials
  private tokenCache: { accessToken: string, expiresAt: number } | null = null

  constructor(credentials: GoogleDriveCredentials) {
    this.credentials = credentials
  }

  /** 用刷新令牌换访问令牌,带过期缓存(提前 60 秒刷新) */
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
      throw new Error('Google API 未返回 access_token,请检查 OAuth 凭据')
    }

    this.tokenCache = {
      accessToken: data.access_token,
      expiresAt: Date.now() + (data.expires_in ?? 3600) * 1000,
    }
    return this.tokenCache.accessToken
  }

  /** 列出文件夹直接子项(分页)。folderId 传文件夹 ID,返回文件与子文件夹 */
  async listChildren(folderId: string): Promise<DriveFileMeta[]> {
    const items: DriveFileMeta[] = []
    let pageToken: string | undefined

    do {
      const params = new URLSearchParams({
        q: `'${folderId.replaceAll('\'', '\\\'')}' in parents and trashed = false`,
        pageSize: '1000',
        fields: 'nextPageToken, files(id,name,mimeType,size,md5Checksum,createdTime,imageMediaMetadata(time,width,height))',
        orderBy: 'name_natural',
      })
      if (pageToken) {
        params.set('pageToken', pageToken)
      }

      const accessToken = await this.getAccessToken()
      const response = await fetch(`${DRIVE_API_BASE}/files?${params.toString()}`, {
        headers: { Authorization: `Bearer ${accessToken}` },
      })
      if (!response.ok) {
        await parseErrorResponse(response)
      }

      const data = (await response.json()) as { files?: DriveFileMeta[], nextPageToken?: string }
      items.push(...(data.files ?? []))
      pageToken = data.nextPageToken
    } while (pageToken)

    return items
  }

  /** 下载文件原始字节(带重试) */
  async downloadFile(fileId: string): Promise<Buffer> {
    for (let attempt = 1; attempt <= 3; attempt++) {
      try {
        const accessToken = await this.getAccessToken()
        const response = await fetch(`${DRIVE_API_BASE}/files/${encodeURIComponent(fileId)}?alt=media`, {
          headers: { Authorization: `Bearer ${accessToken}` },
        })
        if (!response.ok) {
          throw new GoogleDriveError(`文件下载失败（HTTP ${response.status}）`, response.status)
        }
        const buffer = Buffer.from(await response.arrayBuffer())
        if (buffer.length === 0) {
          throw new GoogleDriveError('文件下载内容为空', response.status)
        }
        return buffer
      }
      catch (error) {
        if (attempt === 3) {
          throw error
        }
        logger.warn(`下载失败（第 ${attempt} 次）,重试中：${error instanceof Error ? error.message : String(error)}`)
        await sleep(backoffDelay(attempt))
      }
    }

    throw new Error('unreachable')
  }

  /**
   * 轻量校验文件是否可获取(files.get 只取 id)。
   * Drive 的 list 与 get 之间存在删除传播延迟,列表里可能出现
   * 实际已删除/不可访问的"幽灵条目",用此方法在枚举后统一剔除。
   */
  async verifyFile(fileId: string): Promise<boolean> {
    const accessToken = await this.getAccessToken()
    const response = await fetch(`${DRIVE_API_BASE}/files/${encodeURIComponent(fileId)}?fields=id`, {
      headers: { Authorization: `Bearer ${accessToken}` },
    })
    return response.ok
  }

  /**
   * 获取 Drive 自带的缩略图直链(短时效,需携带 Bearer 访问)。
   * 私有文件也可用;不可用时返回 null,调用方回退为下载原图。
   */
  async getThumbnailLink(fileId: string): Promise<string | null> {
    const accessToken = await this.getAccessToken()
    const response = await fetch(
      `${DRIVE_API_BASE}/files/${encodeURIComponent(fileId)}?fields=thumbnailLink`,
      { headers: { Authorization: `Bearer ${accessToken}` } },
    )
    if (!response.ok) {
      return null
    }
    const data = (await response.json()) as { thumbnailLink?: string }
    return data.thumbnailLink ?? null
  }
}
