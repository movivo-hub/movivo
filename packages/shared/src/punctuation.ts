export function withoutEmDash(text: string): string {
  return text
    .replace(/(\S)[ \t]+[—–][ \t]+/g, '$1, ')
    .replace(/^([ \t]*)[—–][ \t]*/gm, '$1- ')
    .replace(/([\p{L}\p{N}])—([\p{L}\p{N}])/gu, '$1, $2')
    .replace(/—/g, '-')
    .replace(/,\s*([,.;:!?])/g, '$1');
}
