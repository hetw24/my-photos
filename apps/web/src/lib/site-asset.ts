/**
 * 把站点配置里的资源地址解析成可直接用于 `<img src>` 的 URL。
 *
 * - `https://` / `//` / `data:` 视为外链，原样返回
 * - 其他（`avatar.webp`、`/avatar.webp`、`assets/xx.png`）视为站内资源，
 *   去掉前导斜杠后拼上 `BASE_URL`，兼容 `BUILD_FOR_SERVER_SERVE` 的子路径部署
 * - 空值返回 `null`，调用方据此退回图标 / 渐变等占位
 */
export const resolveSiteAsset = (value?: string): string | null => {
  const asset = value?.trim()
  if (!asset) {
    return null
  }
  if (/^(?:https?:)?\/\//.test(asset) || asset.startsWith('data:')) {
    return asset
  }
  return `${import.meta.env.BASE_URL}${asset.replace(/^\/+/, '')}`
}
