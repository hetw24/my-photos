import { clsxm, Spring } from '@afilmory/utils'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { m } from 'motion/react'
import type { FormEvent } from 'react'
import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useNavigate } from 'react-router'

import { AuthorAvatar } from '~/components/ui/author-avatar'
import { injectConfig, siteConfig } from '~/config'
import type { SessionPayload } from '~/lib/api/auth'
import { authApi } from '~/lib/api/auth'
import { ApiError } from '~/lib/api/http'

import { isAccessGateEnabled, unlockAccessGate } from './access-gate'
import { clearLoginReturnPath, readLoginReturnPath, resolveSafeReturnPath } from './login-return'
import { LoginBackdrop } from './LoginBackdrop'

type SignInErrorKind = 'invalid' | 'generic'

const resolveSignInErrorKind = (error: unknown): SignInErrorKind => {
  if (error instanceof ApiError) {
    const code = (error.body as { code?: string } | null | undefined)?.code
    if (error.status === 401 || code === 'INVALID_EMAIL_OR_PASSWORD' || code === 'INVALID_EMAIL') {
      return 'invalid'
    }
  }
  return 'generic'
}

export const LoginPage = () => {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const [returnPath] = useState(() => readLoginReturnPath())
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [errorKind, setErrorKind] = useState<SignInErrorKind | null>(null)

  const isCloud = injectConfig.useCloud
  const isStaticGate = !isCloud && isAccessGateEnabled()
  const sessionQuery = useQuery({
    queryKey: ['session'],
    queryFn: authApi.getSession,
    enabled: isCloud,
  })
  const isSignedIn = Boolean(sessionQuery.data?.user)
  const isSessionPending = isCloud && sessionQuery.isPending

  const handleGateUnlock = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (isSubmitting) {
      return
    }
    const formData = new FormData(event.currentTarget)
    const password = String(formData.get('password') ?? '')
    if (!password) {
      return
    }
    setIsSubmitting(true)
    setErrorKind(null)
    const unlocked = await unlockAccessGate(password)
    if (unlocked) {
      clearLoginReturnPath()
      // 整页刷新:照片清单由服务端按 Cookie 注入首页 HTML,单页内跳转拿不到。
      // 加一个时间戳参数:微信等内置浏览器会复用旧页面缓存,不加会一直停在密码页
      const target = resolveSafeReturnPath(returnPath)
      const [pathAndQuery, hash = ''] = target.split('#')
      const separator = pathAndQuery.includes('?') ? '&' : '?'
      window.location.replace(`${pathAndQuery}${separator}_=${Date.now()}${hash ? `#${hash}` : ''}`)
      return
    }
    setErrorKind('generic')
    setIsSubmitting(false)
  }

  useEffect(() => {
    if (!isSignedIn) {
      return
    }
    clearLoginReturnPath()
    navigate(resolveSafeReturnPath(returnPath), { replace: true })
  }, [isSignedIn, navigate, returnPath])

  const handleSignIn = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (isSubmitting) {
      return
    }
    const formData = new FormData(event.currentTarget)
    const email = String(formData.get('email') ?? '').trim()
    const password = String(formData.get('password') ?? '')
    if (!email || !password) {
      return
    }
    setIsSubmitting(true)
    setErrorKind(null)
    try {
      const result = await authApi.signInEmail(email, password)
      if (!result.user) {
        throw new Error('Sign-in response is missing user')
      }
      queryClient.setQueryData<SessionPayload>(['session'], {
        user: result.user,
        session: result.session ?? null,
        requestedMembership: null,
      })
      queryClient.invalidateQueries({ queryKey: ['session'], refetchType: 'none' })
    }
    catch (error) {
      setErrorKind(resolveSignInErrorKind(error))
      setIsSubmitting(false)
    }
  }

  const handleBackToGallery = () => {
    clearLoginReturnPath()
    navigate('/')
  }

  return (
    <div className="bg-background relative flex min-h-svh w-full flex-col items-center justify-center overflow-hidden">
      {siteConfig.accentColor && (
        <style
          dangerouslySetInnerHTML={{
            __html: `
          :root:has(input.theme-controller[value=dark]:checked), [data-theme="dark"] {
            --color-primary: ${siteConfig.accentColor};
            --color-accent: ${siteConfig.accentColor};
            --color-secondary: ${siteConfig.accentColor};
          }
          `,
          }}
        />
      )}
      <LoginBackdrop />
      <main className="relative z-10 flex w-full flex-1 items-center justify-center px-4 pt-[calc(env(safe-area-inset-top)+1.5rem)] pb-[calc(env(safe-area-inset-bottom)+2rem)] sm:px-6">
        <m.section
          className="bg-material-thick border-accent/20 backdrop-blur-2xl w-full max-w-[400px] rounded-2xl border px-6 py-8 sm:px-8"
          initial={{ opacity: 0, y: 24, scale: 0.97 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          transition={Spring.presets.smooth}
        >
          <header className="flex flex-col items-center text-center">
            <div className="border-white/10 bg-white/10 mb-4 flex size-14 items-center justify-center overflow-hidden rounded-2xl border text-white">
              <AuthorAvatar />
            </div>
            <h1 className="text-lg font-semibold text-text">{t('login.title', { name: siteConfig.name })}</h1>
            <p className="text-text-secondary mt-1.5 text-sm">
              {isStaticGate ? t('login.accessGate.description') : t('login.description')}
            </p>
          </header>

          <div className="mt-6 flex flex-col gap-3">
            <LoginCardBody
              isCloud={isCloud}
              isStaticGate={isStaticGate}
              isSignedIn={isSignedIn}
              isSessionPending={isSessionPending}
              isSubmitting={isSubmitting}
              errorKind={errorKind}
              onSignIn={handleSignIn}
              onUnlockGate={handleGateUnlock}
            />
          </div>

          <footer className="mt-6 flex justify-center">
            <button
              type="button"
              onClick={handleBackToGallery}
              className="text-text-tertiary hover:text-text-secondary focus-visible:ring-accent/60 inline-flex items-center gap-1 rounded-lg px-2 py-1 text-xs transition-colors duration-200 focus-visible:ring-2 focus-visible:outline-none"
            >
              <i className="i-mingcute-arrow-left-line text-sm" aria-hidden="true" />
              {t('login.backToGallery')}
            </button>
          </footer>
        </m.section>
      </main>
    </div>
  )
}

const LoginCardBody = ({
  isCloud,
  isStaticGate,
  isSignedIn,
  isSessionPending,
  isSubmitting,
  errorKind,
  onSignIn,
  onUnlockGate,
}: {
  isCloud: boolean
  isStaticGate: boolean
  isSignedIn: boolean
  isSessionPending: boolean
  isSubmitting: boolean
  errorKind: SignInErrorKind | null
  onSignIn: (event: FormEvent<HTMLFormElement>) => void
  onUnlockGate: (event: FormEvent<HTMLFormElement>) => void
}) => {
  if (isCloud && isSignedIn) {
    return <ReturningState />
  }

  if (!isCloud) {
    if (isStaticGate) {
      return <AccessGateForm isSubmitting={isSubmitting} errorKind={errorKind} onUnlock={onUnlockGate} />
    }
    return <LoginDisabledState />
  }

  if (isSessionPending) {
    return <SessionFormSkeleton />
  }

  return <SignInForm isSubmitting={isSubmitting} errorKind={errorKind} onSignIn={onSignIn} />
}

const AccessGateForm = ({
  isSubmitting,
  errorKind,
  onUnlock,
}: {
  isSubmitting: boolean
  errorKind: SignInErrorKind | null
  onUnlock: (event: FormEvent<HTMLFormElement>) => void
}) => {
  const { t } = useTranslation()
  return (
    <form className="flex flex-col gap-3" onSubmit={onUnlock}>
      <div className="flex flex-col gap-1.5">
        <label className="text-text-secondary text-xs font-medium" htmlFor="gate-password">
          {t('login.accessGate.password')}
        </label>
        <input
          id="gate-password"
          name="password"
          type="password"
          autoComplete="current-password"
          required
          disabled={isSubmitting}
          className={inputClassName}
        />
      </div>
      <button
        type="submit"
        disabled={isSubmitting}
        aria-busy={isSubmitting}
        className={clsxm(
          'bg-accent hover:bg-accent/90 focus-visible:ring-accent/60',
          'relative flex h-11 w-full items-center justify-center rounded-lg px-4 text-sm font-semibold text-white transition-colors duration-200',
          'focus-visible:ring-2 focus-visible:outline-none',
          'disabled:pointer-events-none disabled:opacity-60',
        )}
      >
        <span className="absolute left-4 flex items-center">
          {isSubmitting && <i className="i-mingcute-loading-3-line animate-spin text-lg" aria-hidden="true" />}
        </span>
        {t('login.accessGate.unlock')}
      </button>
      {errorKind !== null && (
        <div
          className="flex items-center gap-2 rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-2 text-xs text-red-400"
          role="alert"
        >
          <i className="i-mingcute-warning-line size-3 shrink-0" aria-hidden="true" />
          <span>{t('login.accessGate.failed')}</span>
        </div>
      )}
    </form>
  )
}

const ReturningState = () => {
  const { t } = useTranslation()
  return (
    <div className="text-text-secondary flex h-11 items-center justify-center gap-2 text-sm" aria-live="polite">
      <i className="i-mingcute-loading-3-line animate-spin text-lg" aria-hidden="true" />
      {t('login.returning')}
    </div>
  )
}

const LoginDisabledState = () => {
  const { t } = useTranslation()
  return (
    <div className="text-text-tertiary flex h-11 items-center justify-center gap-2 text-xs sm:text-sm">
      <i className="i-mingcute-information-line text-base" aria-hidden="true" />
      {t('login.empty.title')}
    </div>
  )
}

const SessionFormSkeleton = () => (
  <>
    <div className="bg-fill h-11 w-full animate-pulse rounded-lg" />
    <div className="bg-fill h-11 w-full animate-pulse rounded-lg" />
  </>
)

const inputClassName
  = 'bg-fill border-white/10 text-text-secondary placeholder:text-text-tertiary focus-visible:ring-accent/60 focus-visible:bg-fill h-11 w-full rounded-lg border px-4 text-sm transition-colors duration-200 focus-visible:ring-2 focus-visible:outline-none disabled:pointer-events-none disabled:opacity-60'

const SignInForm = ({
  isSubmitting,
  errorKind,
  onSignIn,
}: {
  isSubmitting: boolean
  errorKind: SignInErrorKind | null
  onSignIn: (event: FormEvent<HTMLFormElement>) => void
}) => {
  const { t } = useTranslation()
  return (
    <form className="flex flex-col gap-3" onSubmit={onSignIn}>
      <div className="flex flex-col gap-1.5">
        <label className="text-text-secondary text-xs font-medium" htmlFor="login-email">
          {t('login.email')}
        </label>
        <input
          id="login-email"
          name="email"
          type="email"
          autoComplete="email"
          inputMode="email"
          required
          disabled={isSubmitting}
          placeholder="you@example.com"
          className={inputClassName}
        />
      </div>
      <div className="flex flex-col gap-1.5">
        <label className="text-text-secondary text-xs font-medium" htmlFor="login-password">
          {t('login.password')}
        </label>
        <input
          id="login-password"
          name="password"
          type="password"
          autoComplete="current-password"
          required
          disabled={isSubmitting}
          className={inputClassName}
        />
      </div>
      <button
        type="submit"
        disabled={isSubmitting}
        aria-busy={isSubmitting}
        className={clsxm(
          'bg-accent hover:bg-accent/90 focus-visible:ring-accent/60',
          'relative flex h-11 w-full items-center justify-center rounded-lg px-4 text-sm font-semibold text-white transition-colors duration-200',
          'focus-visible:ring-2 focus-visible:outline-none',
          'disabled:pointer-events-none disabled:opacity-60',
        )}
      >
        <span className="absolute left-4 flex items-center">
          {isSubmitting && <i className="i-mingcute-loading-3-line animate-spin text-lg" aria-hidden="true" />}
        </span>
        {t('login.signIn')}
      </button>
      {errorKind !== null && <SignInErrorBox kind={errorKind} />}
    </form>
  )
}

const SignInErrorBox = ({ kind }: { kind: SignInErrorKind }) => {
  const { t } = useTranslation()
  return (
    <div
      className="flex items-center gap-2 rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-2 text-xs text-red-400"
      role="alert"
    >
      <i className="i-mingcute-warning-line size-3 shrink-0" aria-hidden="true" />
      <span>{kind === 'invalid' ? t('login.invalidCredentials') : t('login.signInFailed')}</span>
    </div>
  )
}
