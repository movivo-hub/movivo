const AVATAR_FILENAME_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(jpg|png|webp)$/;

export function toDashboardAvatarUrl(avatarUrl: string | null): string | null {
  if (!avatarUrl) return null;
  const filename = avatarUrl.slice(avatarUrl.lastIndexOf('/') + 1);
  return AVATAR_FILENAME_RE.test(filename) ? `/api/dashboard/account/avatar/${filename}` : null;
}
