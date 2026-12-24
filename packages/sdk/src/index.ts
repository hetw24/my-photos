import type { AnalysisDto, ReactionDto, ViewDto } from './schemas'

// zod 校验只给服务端用;拆到 schemas.ts 并标记 sideEffects:false,
// 网页端只用 Client 时打包器会把 zod 整个摇掉(约 60KB gzip)
export * from './schemas'
export { SHARE_EMBED_SCRIPT } from './share-embed-script'

export interface AnalysisResponse {
  data: {
    view: number
    reactions: Record<string, number>
  }
}

export class Client {
  constructor(private readonly baseUrl: string) {}

  private buildUrl(path: string) {
    return `${this.baseUrl}${path}`
  }

  async actView(data: ViewDto) {
    return fetch(this.buildUrl('/api/act/views'), {
      method: 'POST',
      body: JSON.stringify(data),
      headers: {
        'Content-Type': 'application/json',
      },
    })
  }

  async actReaction(data: ReactionDto) {
    return fetch(this.buildUrl('/api/reactions/add'), {
      method: 'POST',
      body: JSON.stringify(data),
      headers: {
        'Content-Type': 'application/json',
      },
    })
  }

  async analysis(data: AnalysisDto) {
    const query = new URLSearchParams(data).toString()
    return (await fetch(this.buildUrl(`/api/reactions?${query}`), {
      method: 'GET',
    }).then(res => res.json())) as Promise<AnalysisResponse>
  }
}
