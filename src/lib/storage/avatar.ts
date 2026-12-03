const contentTypeToExt: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/jpg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "image/svg+xml": "svg",
  "image/x-icon": "ico",
}

export function inferExtFromContentType(contentType: string) {
  return contentTypeToExt[contentType.toLowerCase()] ?? "jpg"
}

export function buildAvatarKey(userId: string | number, ext: string) {
  const safeExt = ext.replace(/[^a-z0-9]/gi, "") || "jpg"
  return `avatars/${userId}/${Date.now()}.${safeExt}`
}

/** Nome de arquivo que buildAvatarKey gera (timestamp + extensão de imagem aceita). */
const AVATAR_FILE_PATTERN = /^\d+\.(jpg|jpeg|png|webp)$/

/**
 * A URL aponta para uma foto do próprio usuário? `userPrefixUrl` é a URL pública
 * de `avatars/<id do usuário>/` (com a barra final, para 1 não casar com 12).
 */
export function isOwnAvatarUrl(input: { url: string; userPrefixUrl: string }): boolean {
  if (!input.url.startsWith(input.userPrefixUrl)) return false
  return AVATAR_FILE_PATTERN.test(input.url.slice(input.userPrefixUrl.length))
}
