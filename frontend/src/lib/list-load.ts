/**
 * The answer of one read of a list, with the request it answers. A failed read keeps the rows of
 * the last good one beside its error: a failure does not say that a row is gone, so what a panel
 * shows for a row by id (a sub-view, an open confirm, a selection) stays until a read that
 * succeeded no longer lists it.
 */
export interface ListLoad<Row> {
  reload: number;
  /** The rows of the last read that succeeded. */
  rows: Row[];
  /** The failure of this read, or null when it succeeded. */
  error: string | null;
}

export function listRead<Row>(reload: number, rows: Row[]): ListLoad<Row> {
  return { reload, rows, error: null };
}

/** A state update for a failed read: the error, with the rows that were listed before it. */
export function listReadFailed<Row>(reload: number, error: string) {
  return (previous: ListLoad<Row> | null): ListLoad<Row> => ({ reload, rows: previous?.rows ?? [], error });
}

/** Whether the last read succeeded, so the rows are what the backend holds now. */
export function listIsCurrent<Row>(load: ListLoad<Row> | null): boolean {
  return load !== null && load.error === null;
}
