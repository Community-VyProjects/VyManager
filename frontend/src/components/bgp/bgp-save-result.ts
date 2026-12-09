/** The device error of a refused commit (`{success: false}`), else null. */
export function failedSaveMessage(
  result: { success: boolean; error?: string | null } | null | undefined,
  fallback: string,
): string | null {
  if (!result || result.success !== false) return null;
  return result.error || fallback;
}
