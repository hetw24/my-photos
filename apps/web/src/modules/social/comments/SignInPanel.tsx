import { useTranslation } from 'react-i18next'
import { useNavigate } from 'react-router'

import { saveCurrentRouteAsLoginReturn } from '~/modules/auth'

export const SignInPanel = () => {
  const { t } = useTranslation()
  const navigate = useNavigate()

  return (
    <div className="border-accent/10 flex items-center justify-between gap-3 border-t p-4">
      <span className="shrink-0 text-xs text-white/50">{t('comments.loginRequired')}</span>
      <button
        type="button"
        className="bg-material-medium hover:bg-material-light flex h-9 shrink-0 items-center gap-1.5 rounded-full border border-white/10 px-3 text-xs text-white transition-colors duration-200 focus-visible:ring-accent/60 focus-visible:ring-2 focus-visible:outline-none"
        onClick={() => {
          saveCurrentRouteAsLoginReturn()
          navigate('/login')
        }}
      >
        <i className="i-mingcute-user-3-line text-sm" aria-hidden="true" />
        {t('action.login')}
      </button>
    </div>
  )
}
