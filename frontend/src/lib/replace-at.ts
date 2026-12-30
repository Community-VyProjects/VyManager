/** The rows of a list editor with one of them changed; the others stay the same objects. */
export function replaceAt<T>(rows: readonly T[], index: number, change: Partial<T>): T[] {
  return rows.map((row, i) => (i === index ? { ...row, ...change } : row));
}
