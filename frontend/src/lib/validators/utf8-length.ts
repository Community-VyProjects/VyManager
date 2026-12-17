/**
 * Length in UTF-8 bytes. VyOS `description` validators (`.{0,255}`) count bytes: 85 CJK
 * characters (255 bytes) commit and 86 are rejected on both labs, so a UTF-16 `.length`
 * check passes text the device refuses.
 */
export function utf8Length(value: string): number {
  return new TextEncoder().encode(value).length;
}
