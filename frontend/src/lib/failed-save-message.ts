/**
 * The device error of a refused commit (`{success: false}`), else null; the
 * fallback when the refusal carries no (or an empty) error. Shared by the DHCP and BGP screens.
 */
export function failedSaveMessage(
  result: { success: boolean; error?: string | null } | null | undefined,
  fallback: string,
): string | null {
  if (!result || result.success !== false) return null;
  return result.error || fallback;
}
