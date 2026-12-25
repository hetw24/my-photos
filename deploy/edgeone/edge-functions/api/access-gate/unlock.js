// 兜底路由:确保 POST 请求一定会进函数(中间件已处理时不会走到这里)
import { handleUnlock } from '../../../gate.js'

export function onRequest(context) {
  return handleUnlock(context.request, context.env)
}
