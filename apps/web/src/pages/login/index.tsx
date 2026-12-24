import { useTranslation } from 'react-i18next'

import { useTitle } from '~/hooks/useTitle'
import { LoginPage } from '~/modules/auth'

export const Component = () => {
  const { t } = useTranslation()
  useTitle(t('action.login'))
  return <LoginPage />
}
