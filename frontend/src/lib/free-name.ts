/** The first `<prefix>N` that `used` does not hold, counting up from `start`: the name a new object gets. */
export function firstFreeName(prefix: string, used: Iterable<string>, start = 0): string {
  const taken = new Set(used);
  let n = start;
  while (taken.has(`${prefix}${n}`)) n += 1;
  return `${prefix}${n}`;
}
