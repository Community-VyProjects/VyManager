/** What a settings save answers: refused saves come back as a result, not as a thrown error. */
export interface SaveResult {
  success: boolean;
  error?: string | null;
}

/** The device's reason for a refused save (the fallback when it gave none), or null when it went through. */
export function failedSaveMessage(result: SaveResult, fallback: string): string | null {
  if (result.success) return null;
  return result.error || fallback;
}
