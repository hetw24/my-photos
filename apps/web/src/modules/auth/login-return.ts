import { getReadonlyRoute } from '~/atoms/route'

const LOGIN_RETURN_KEY = 'afilmory:login:return'

const buildReturnPath = (url: URL): string | null => {
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    return null
  }
  if (url.origin !== window.location.origin) {
    return null
  }
  const path = `${url.pathname}${url.search}${url.hash}`
  if (!path.startsWith('/') || path.startsWith('//')) {
    return null
  }
  if (path.startsWith('/login')) {
    return null
  }
  return path
}

export const resolveSafeReturnPath = (value: string | null | undefined): string => {
  if (!value) {
    return '/'
  }
  try {
    const url = new URL(value, window.location.origin)
    return buildReturnPath(url) ?? '/'
  }
  catch {
    return '/'
  }
}

export const saveLoginReturnPath = (value: string | null | undefined): void => {
  try {
    window.sessionStorage.setItem(LOGIN_RETURN_KEY, resolveSafeReturnPath(value))
  }
  catch {

  }
}

export const saveCurrentRouteAsLoginReturn = (): void => {
  const { location } = getReadonlyRoute()
  saveLoginReturnPath(`${location.pathname}${location.search}${location.hash}`)
}

export const readLoginReturnPath = (): string => {
  try {
    return resolveSafeReturnPath(window.sessionStorage.getItem(LOGIN_RETURN_KEY))
  }
  catch {
    return '/'
  }
}

export const clearLoginReturnPath = (): void => {
  try {
    window.sessionStorage.removeItem(LOGIN_RETURN_KEY)
  }
  catch {

  }
}
