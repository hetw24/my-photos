/**
 * 站点启用了访问密码(Worker Secret ACCESS_PASSWORD)时,CI 脚本请求 /gd/* 会被 401。
 * 这里用同一个密码(GitHub Secret ACCESS_PASSWORD,通过环境变量传入)换取签名 Cookie。
 * 没设置密码或站点没开门禁时返回空字符串,调用方照常请求即可。
 */
import process from 'node:process'

export async function getAccessGateCookie(baseUrl) {
  const password = process.env.ACCESS_PASSWORD
  if (!password) {
    return ''
  }
  try {
    const response = await fetch(`${baseUrl}/api/access-gate/unlock`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ password }),
      signal: AbortSignal.timeout(20_000),
    })
    const setCookie = response.headers.get('set-cookie') ?? ''
    const cookie = setCookie.split(';')[0]
    if (!response.ok || !cookie.startsWith('afm_gate=')) {
      console.log(`[access-gate] 解锁失败(HTTP ${response.status}),继续以未登录状态请求`)
      return ''
    }
    return cookie
  }
  catch (error) {
    console.log(`[access-gate] 解锁请求失败:${error.message}`)
    return ''
  }
}
