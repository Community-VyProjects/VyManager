/**
 * Picker items of the fixed keywords a leaf takes, as the capabilities serve them. `labels` maps a
 * keyword to its text; one without a label shows as the CLI word.
 */
export function keywordOptions(
  keywords: readonly string[],
  labels: Readonly<Record<string, string>> = {},
): { value: string; label: string }[] {
  return keywords.map((value) => ({ value, label: Object.hasOwn(labels, value) ? labels[value] : value }));
}
