/**
 * 访问密码(服务端门禁)。
 *
 * 密码只存在于 Cloudflare Worker 的 ACCESS_PASSWORD Secret 里,前端不再保存任何密码或哈希。
 * Worker 在首页 HTML 里注入 window.__ACCESS_GATE__ = { enabled, unlocked }:
 *   - 未解锁时首页内嵌的照片清单是空的,/gd/* 与 /thumbs/* 返回 401,绕过前端也看不到照片;
 *   - 解锁成功后 Worker 下发 HttpOnly Cookie,整页刷新即可拿到完整清单。
 * 本地 vite dev 没有 Worker,门禁自动视为关闭。
 */

/** 是否启用了访问密码 */
export const isAccessGateEnabled = (): boolean => Boolean(window.__ACCESS_GATE__?.enabled)

/** 当前浏览器是否已解锁(以服务端签名 Cookie 为准) */
export const isAccessGateUnlocked = (): boolean => Boolean(window.__ACCESS_GATE__?.unlocked)

/** 把密码交给 Worker 校验;成功时 Worker 已写好 Cookie */
export const unlockAccessGate = async (input: string): Promise<boolean> => {
  try {
    const response = await fetch('/api/access-gate/unlock', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'same-origin',
      body: JSON.stringify({ password: input }),
    })
    return response.ok
  }
  catch {
    return false
  }
}
