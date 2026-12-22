/**
 * Random bytes from the browser's generator as lowercase hex: two digits a byte, no character a
 * VyOS value has to quote. `fill` is the generator, replaced in tests.
 */
export function randomHex(
  byteCount: number,
  fill: (bytes: Uint8Array) => unknown = (bytes) => globalThis.crypto.getRandomValues(bytes),
): string {
  const bytes = new Uint8Array(byteCount);
  fill(bytes);
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
}
