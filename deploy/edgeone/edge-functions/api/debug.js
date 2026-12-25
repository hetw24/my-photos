// 临时排查用,稍后删除
export async function onRequest(context) {
  const t = new URL(context.request.url).searchParams.get('t')
  try {
    if (t === '401') return new Response('x', { status: 401 })
    if (t === 'text') return new Response('got:' + (await context.request.text()))
    if (t === 'json') return new Response('got:' + JSON.stringify(await context.request.json()))
    if (t === 'env') return new Response('has:' + Boolean(context.env && context.env.ACCESS_PASSWORD))
    if (t === 'digest') { await crypto.subtle.digest('SHA-256', new TextEncoder().encode('a')); return new Response('digest ok') }
    if (t === 'hmac') { const k = await crypto.subtle.importKey('raw', new TextEncoder().encode('a'), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']); await crypto.subtle.sign('HMAC', k, new TextEncoder().encode('b')); return new Response('hmac ok') }
    return new Response('ok')
  }
  catch (e) {
    return new Response('err:' + (e && e.stack || e))
  }
}
