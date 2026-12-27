// List helpers shared by the system settings cards and dialogs, kept free of React
// so they can be unit-tested (settings-lists.test.ts).

import { wholeText } from "@/lib/validators/number-range";

/**
 * The name or the value an entry list checks, compares and sends. A numeric one loses its leading
 * zeros (`07` is `7`), so a typed `07` is the stored `7`: not a second entry, and not a changed value.
 */
export function entryText(text: string, numeric: boolean): string {
  return numeric ? wholeText(text) : text.trim();
}
