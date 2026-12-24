import { clsxm } from '@afilmory/utils'
import type { FC } from 'react'
import { useState } from 'react'

import { siteConfig } from '~/config'
import { resolveSiteAsset } from '~/lib/site-asset'

interface AuthorAvatarProps {
  /** 图片附加类名 */
  className?: string
  /** 图标附加类名，仅在头像缺席或加载失败时生效 */
  iconClassName?: string
}

/**
 * 站点头像。数据源是 `config.json` → `author.avatar`
 * （站内静态资源或外链均可，见 `resolveSiteAsset`）。
 * 未配置或加载失败时退回相机图标，避免出现浏览器默认的破图。
 */
export const AuthorAvatar: FC<AuthorAvatarProps> = ({ className, iconClassName }) => {
  const { avatar, name } = siteConfig.author
  const [hasError, setHasError] = useState(false)

  const avatarSrc = resolveSiteAsset(avatar)

  if (!avatarSrc || hasError) {
    return <i className={clsxm('i-mingcute-camera-2-line text-2xl', iconClassName)} aria-hidden="true" />
  }

  return (
    <img
      src={avatarSrc}
      alt={name}
      className={clsxm('size-full object-cover', className)}
      onError={() => setHasError(true)}
    />
  )
}
