/**
 * The values of a `MultiValueInput` with the text still in its add box: a value typed
 * but not added is saved too, trimmed, once, and a blank box changes nothing.
 */
export function withPendingValue(values: string[], typed: string): string[] {
  const value = typed.trim();
  return value === "" || values.includes(value) ? values : [...values, value];
}

/**
 * A sub-form that keeps its address chips and their add-box text in its own state
 * (`addresses`, `addressInput`), as it is kept: the typed address is merged and the box cleared.
 */
export function withPendingAddress<T extends { addresses: string[]; addressInput: string }>(form: T): T {
  return { ...form, addresses: withPendingValue(form.addresses, form.addressInput), addressInput: "" };
}
