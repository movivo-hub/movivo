export function safeNextPath(value: string | null | undefined): string {
  if (!value) return '/dashboard';
  return /^\/dashboard(?:\/[A-Za-z0-9/_-]*)?(?:\?[A-Za-z0-9=&%_.-]*)?$/.test(value) &&
    !value.includes('//')
    ? value
    : '/dashboard';
}
