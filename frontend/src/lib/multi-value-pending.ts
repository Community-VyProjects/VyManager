/**
 * The values of a `MultiValueInput` with the text still in its add box: a value typed
 * but not added is saved too, trimmed, once, and a blank box changes nothing. `key` is the
 * compare key of a list whose values have more than one spelling (an IPv6 address, a domain),
 * so a typed value already listed in another spelling is not added twice.
 *
 * When nothing is added the SAME array is returned, not a copy: the chip editor's add button and
 * the save checks read `merged === values` as "the typed text added nothing".
 */
export function withPendingValue(
  values: string[],
  typed: string,
  key: (value: string) => string = (value) => value,
): string[] {
  const value = typed.trim();
  if (value === "") return values;
  const typedKey = key(value);
  return values.some((listed) => key(listed) === typedKey) ? values : [...values, value];
}

/**
 * Wraps the setters of a chip list and of its add-box text so that an edit also drops the
 * last save-check error, which may have been about that list:
 * `const editList = listEditor(() => setError(null))`, then `onChange={editList(setValues)}`
 * and `onDraftChange={editList(setPending)}`.
 */
export function listEditor(clearError: () => void): <T>(set: (value: T) => void) => (value: T) => void {
  return (set) => (value) => {
    set(value);
    clearError();
  };
}
