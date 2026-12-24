import type { ModalComponent } from '@afilmory/ui'
import { clsxm } from '@afilmory/utils'
import type { FormEvent } from 'react'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'

import { authApi } from '~/lib/api/auth'
import { ApiError } from '~/lib/api/http'

const MIN_PASSWORD_LENGTH = 8

const inputClassName
  = 'bg-white/5 border-white/10 text-white placeholder:text-white/40 focus-visible:ring-accent/60 h-10 w-full rounded-lg border px-3 text-sm transition-colors duration-200 focus-visible:ring-2 focus-visible:outline-none disabled:pointer-events-none disabled:opacity-60'

const resolveSubmitError = (error: unknown): 'wrongCurrent' | 'generic' => {
  if (error instanceof ApiError) {
    const code = (error.body as { code?: string } | null | undefined)?.code ?? ''
    if (error.status === 401 || code === 'INVALID_PASSWORD' || code === 'INVALID_CURRENT_PASSWORD') {
      return 'wrongCurrent'
    }
  }
  return 'generic'
}

const PasswordField = ({
  id,
  label,
  autoComplete,
  disabled,
}: {
  id: string
  label: string
  autoComplete: string
  disabled: boolean
}) => {
  const { t } = useTranslation()
  return (
    <div className="flex flex-col gap-1.5">
      <label className="text-xs font-medium text-white/50" htmlFor={id}>
        {label}
      </label>
      <input
        id={id}
        name={id}
        type="password"
        autoComplete={autoComplete}
        required
        disabled={disabled}
        minLength={id === 'current-password' ? undefined : MIN_PASSWORD_LENGTH}
        placeholder={t('auth.changePassword.placeholder', { count: MIN_PASSWORD_LENGTH })}
        className={inputClassName}
      />
    </div>
  )
}

export const ChangePasswordSheet: ModalComponent = ({ dismiss }) => {
  const { t } = useTranslation()
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [errorKind, setErrorKind] = useState<'mismatch' | 'minLength' | 'wrongCurrent' | 'generic' | null>(null)
  const errorTextByKind = {
    mismatch: t('auth.changePassword.mismatch'),
    minLength: t('auth.changePassword.minLength', { count: MIN_PASSWORD_LENGTH }),
    wrongCurrent: t('auth.changePassword.wrongCurrent'),
    generic: t('auth.changePassword.failed'),
  } as const

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (isSubmitting) {
      return
    }
    const formData = new FormData(event.currentTarget)
    const currentPassword = String(formData.get('current-password') ?? '')
    const newPassword = String(formData.get('new-password') ?? '')
    const confirmPassword = String(formData.get('confirm-password') ?? '')

    if (newPassword !== confirmPassword) {
      setErrorKind('mismatch')
      return
    }
    if (newPassword.length < MIN_PASSWORD_LENGTH) {
      setErrorKind('minLength')
      return
    }

    setIsSubmitting(true)
    setErrorKind(null)
    try {
      await authApi.changePassword(currentPassword, newPassword)
      toast.success(t('auth.changePassword.success'))
      dismiss()
    }
    catch (error) {
      setErrorKind(resolveSubmitError(error))
      setIsSubmitting(false)
    }
  }

  return (
    <form className="flex w-full flex-col gap-4 text-base" onSubmit={handleSubmit}>
      <div className="truncate text-lg font-semibold text-white">{t('auth.changePassword.title')}</div>

      <PasswordField
        id="current-password"
        label={t('auth.changePassword.currentPassword')}
        autoComplete="current-password"
        disabled={isSubmitting}
      />
      <PasswordField
        id="new-password"
        label={t('auth.changePassword.newPassword')}
        autoComplete="new-password"
        disabled={isSubmitting}
      />
      <PasswordField
        id="confirm-password"
        label={t('auth.changePassword.confirmPassword')}
        autoComplete="new-password"
        disabled={isSubmitting}
      />

      {errorKind !== null && (
        <div
          className="flex items-center gap-2 rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-2 text-xs text-red-400"
          role="alert"
        >
          <i className="i-mingcute-warning-line size-3 shrink-0" aria-hidden="true" />
          <span>{errorTextByKind[errorKind]}</span>
        </div>
      )}

      <div className="flex items-center justify-end gap-2">
        <button
          type="button"
          onClick={dismiss}
          disabled={isSubmitting}
          className="bg-white/5 hover:bg-white/10 focus-visible:ring-accent/60 h-10 rounded-lg px-4 text-sm font-medium text-white/80 transition-colors duration-200 focus-visible:ring-2 focus-visible:outline-none disabled:pointer-events-none disabled:opacity-60"
        >
          {t('action.close')}
        </button>
        <button
          type="submit"
          disabled={isSubmitting}
          aria-busy={isSubmitting}
          className={clsxm(
            'bg-accent hover:bg-accent/90 focus-visible:ring-accent/60',
            'relative flex h-10 items-center justify-center rounded-lg px-4 text-sm font-semibold text-white transition-colors duration-200',
            'focus-visible:ring-2 focus-visible:outline-none',
            'disabled:pointer-events-none disabled:opacity-60',
          )}
        >
          {isSubmitting && <i className="i-mingcute-loading-3-line mr-2 animate-spin text-base" aria-hidden="true" />}
          {t('auth.changePassword.submit')}
        </button>
      </div>
    </form>
  )
}

ChangePasswordSheet.contentClassName = 'max-w-md w-full z-1000000'
