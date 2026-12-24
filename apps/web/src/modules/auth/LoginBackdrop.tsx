import { clsxm, Spring } from '@afilmory/utils'
import { m } from 'motion/react'
import { useState } from 'react'

import { siteConfig } from '~/config'
import { resolveSiteAsset } from '~/lib/site-asset'

const DESKTOP_WALLPAPER_SRC = resolveSiteAsset(siteConfig.wallpaper)
const MOBILE_WALLPAPER_SRC = resolveSiteAsset(siteConfig.wallpaperMobile)
const FALLBACK_WALLPAPER_SRC = DESKTOP_WALLPAPER_SRC ?? MOBILE_WALLPAPER_SRC

export const LoginBackdrop = () => {
  const [isImageLoaded, setIsImageLoaded] = useState(false)
  const [hasError, setHasError] = useState(false)

  const imageSrc = hasError ? null : FALLBACK_WALLPAPER_SRC
  const mobileSrc = hasError ? null : MOBILE_WALLPAPER_SRC

  return (
    <m.div
      aria-hidden="true"
      className="bg-background absolute inset-0 overflow-hidden"
      initial={{ opacity: 0, scale: 1.05 }}
      animate={{ opacity: 1, scale: 1 }}
      transition={Spring.presets.smooth}
    >
      <div className="from-accent/20 via-background to-background absolute inset-0 bg-linear-to-br" />

      {imageSrc && (
        <picture className="absolute inset-0 block size-full">
          {mobileSrc && <source media="(max-width: 1023px)" srcSet={mobileSrc} />}
          <img
            src={imageSrc}
            alt=""
            decoding="async"
            className={clsxm(
              'size-full object-cover transition-opacity duration-500',
              isImageLoaded ? 'opacity-100' : 'opacity-0',
            )}
            onLoad={() => setIsImageLoaded(true)}
            onError={() => {
              setIsImageLoaded(false)
              setHasError(true)
            }}
          />
        </picture>
      )}

      <div className="absolute inset-0 bg-black/40" />
    </m.div>
  )
}
