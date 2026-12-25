// EdgeOne Makers 中间件:替代 Cloudflare 版 apps/web/worker.js 的门禁与首页逻辑。
//
// 首页 HTML 不放在静态资源里(静态文件会绕过门禁直接被访问),
// 而是在部署前由 scripts/prepare-edgeone.mjs 生成进 generated/html.js,打包进中间件:
//   - 已解锁/未设密码:返回带完整照片清单的首页;
//   - 未解锁:返回照片清单为空的首页(前端显示密码框)。
// /gd/* 与 /thumbs/* 未解锁一律 401;/gd/* 解锁后交给 edge-functions/gd/[id].js 去 Drive 取图。

import { FULL_HTML, LOCKED_HTML } from './generated/html.js'
import { gateEnabled, handleLock, handleUnlock, isUnlocked } from './gate.js'

function htmlResponse(html, state) {
  const body = html.replace('<head>', `<head><script>window.__ACCESS_GATE__=${JSON.stringify(state)}</script>`)
  return new Response(body, {
    status: 200,
    headers: {
      'Content-Type': 'text/html; charset=utf-8',
      // 同一个地址对不同访客内容不同,禁止任何共享缓存
      'Cache-Control': 'private, no-store',
      'Vary': 'Cookie',
    },
  })
}

/** 没有扩展名的路径都是前端路由(/、/photos/xxx 等),返回首页 */
function isPageRoute(pathname) {
  if (pathname === '/' || pathname === '/index.html') {
    return true
  }
  if (pathname.startsWith('/api/') || pathname.startsWith('/gd/')) {
    return false
  }
  const last = pathname.slice(pathname.lastIndexOf('/') + 1)
  return !/\.[a-z0-9]{1,8}$/i.test(last)
}

export async function middleware(context) {
  const { request, env } = context
  const { pathname } = new URL(request.url)

  if (pathname === '/api/access-gate/unlock') {
    return handleUnlock(request, env)
  }
  if (pathname === '/api/access-gate/lock') {
    return handleLock()
  }

  const enabled = gateEnabled(env)
  const unlocked = await isUnlocked(request, env)

  if (pathname.startsWith('/gd/') || pathname.startsWith('/thumbs/')) {
    if (!unlocked) {
      return new Response('Unauthorized', { status: 401, headers: { 'Cache-Control': 'no-store' } })
    }
    return context.next()
  }

  if ((request.method === 'GET' || request.method === 'HEAD') && isPageRoute(pathname)) {
    return htmlResponse(unlocked ? FULL_HTML : LOCKED_HTML, { enabled, unlocked })
  }

  return context.next()
}

// 带哈希的代码资源不含照片数据,不进中间件(也省执行次数)
export const config = {
  matcher: ['^/(?!assets/|vendor/).*'],
}
