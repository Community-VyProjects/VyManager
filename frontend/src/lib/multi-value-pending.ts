/**
 * The values of a `MultiValueInput` with the text still in its add box: a value typed
 * but not added is saved too, trimmed, once, and a blank box changes nothing.
 */
export function withPendingValue(values: string[], typed: string): string[] {
  const value = typed.trim();
  return value === "" || values.includes(value) ? values : [...values, value];
}
