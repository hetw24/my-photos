import { useQuery } from '@tanstack/react-query'
import type { FC, PropsWithChildren } from 'react'
import { useEffect } from 'react'
import { useTranslation } from 'react-i18next'
import { useNavigate } from 'react-router'

import { AuthorAvatar } from '~/components/ui/author-avatar'
import { injectConfig } from '~/config'
import { authApi } from '~/lib/api/auth'

import { isAccessGateEnabled, isAccessGateUnlocked } from './access-gate'
import { saveCurrentRouteAsLoginReturn } from './login-return'

/**
 * Route-level auth gate for gallery content (grid, photo viewer, manifest).
 * - Cloud mode: block rendering until a session is confirmed; signed-out visitors
 *   are redirected to /login with the current route saved for the return trip.
 * - Static mode: when the Worker injects `window.__ACCESS_GATE__` (ACCESS_PASSWORD secret set),
 *   visitors must unlock at /login; the password is checked server-side by the Worker.
 *   Otherwise renders children unchanged.
 */
export const AuthGate: FC<PropsWithChildren> = ({ children }) => {
  if (injectConfig.useCloud) {
    return <CloudAuthGate>{children}</CloudAuthGate>
  }
  if (isAccessGateEnabled() && !isAccessGateUnlocked()) {
    return <StaticGateRedirect>{children}</StaticGateRedirect>
  }
  return <>{children}</>
}

const StaticGateRedirect: FC<PropsWithChildren> = () => {
  const navigate = useNavigate()

  useEffect(() => {
    saveCurrentRouteAsLoginReturn()
    // navigate 必须延迟一拍:在门禁首次挂载的渲染提交前同步调用,
    // effect 内的直接调用会被 react-router 的初始导航批处理吞掉(静默无效)
    const timer = window.setTimeout(() => {
      navigate('/login', { replace: true })
    }, 0)
    return () => window.clearTimeout(timer)
  }, [navigate])

  return null
}

const CloudAuthGate: FC<PropsWithChildren> = ({ children }) => {
  const navigate = useNavigate()
  const sessionQuery = useQuery({
    queryKey: ['session'],
    queryFn: authApi.getSession,
  })
  const isSignedIn = Boolean(sessionQuery.data?.user)

  useEffect(() => {
    if (sessionQuery.isPending || sessionQuery.isError || isSignedIn) {
      return
    }
    saveCurrentRouteAsLoginReturn()
    navigate('/login', { replace: true })
  }, [isSignedIn, navigate, sessionQuery.isError, sessionQuery.isPending])

  if (sessionQuery.isError) {
    return <GateErrorState onRetry={() => void sessionQuery.refetch()} />
  }

  if (!isSignedIn) {
    return <GateLoaderState />
  }

  return <>{children}</>
}

const GateLoaderState = () => (
  <div className="bg-background flex min-h-svh w-full flex-col items-center justify-center gap-4">
    <div className="border-white/10 bg-white/10 flex size-14 items-center justify-center overflow-hidden rounded-2xl border text-white">
      <AuthorAvatar />
    </div>
    <i className="i-mingcute-loading-3-line text-text-tertiary animate-spin text-xl" aria-hidden="true" />
  </div>
)

const GateErrorState = ({ onRetry }: { onRetry: () => void }) => {
  const { t } = useTranslation()
  return (
    <div className="bg-background flex min-h-svh w-full flex-col items-center justify-center px-4">
      <div
        className="flex flex-col items-center gap-2 rounded-xl border border-red-500/30 bg-red-500/10 px-5 py-4 text-center"
        role="alert"
      >
        <i className="i-mingcute-warning-line text-lg text-red-400" aria-hidden="true" />
        <p className="text-xs text-red-400">{t('login.sessionFailed')}</p>
        <button
          type="button"
          onClick={onRetry}
          className="bg-accent/90 hover:bg-accent/80 rounded-lg px-3 py-1 text-xs text-white transition-colors duration-200 focus-visible:ring-accent/60 focus-visible:ring-2 focus-visible:outline-none"
        >
          {t('login.retry')}
        </button>
      </div>
    </div>
  )
}
