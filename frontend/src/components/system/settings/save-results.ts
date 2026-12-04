/** What a settings save answers: refused saves come back as a result, not as a thrown error. */
export interface SaveResult {
  success: boolean;
  error?: string | null;
}

/** The first refused save among these, or null when every one went through. */
export function refusedAmong(results: SaveResult[]): SaveResult | null {
  return results.find((result) => !result.success) ?? null;
}
