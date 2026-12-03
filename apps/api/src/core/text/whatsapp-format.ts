export function whatsappBold(value: string): string {
  const clean = value
    .replace(/[*_~`]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  return `*${clean}*`;
}
