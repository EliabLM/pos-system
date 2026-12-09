/**
 * Cursor pagination of the lists (keyset): a page is read after the sort key of
 * the last row of the previous one, so rows added or removed meanwhile neither
 * repeat nor skip others. The cursor is opaque to consumers.
 */
export interface PageRequest {
  /** `nextCursor` of the previous page; absent for the first one. */
  cursor?: string | undefined;
  limit: number;
}

export interface Page<Item> {
  data: Item[];
  nextCursor: string | null;
}

/** The cursor was not made by this list. */
export class InvalidCursorError extends Error {
  constructor() {
    super('El cursor no es válido');
    this.name = 'InvalidCursorError';
  }
}

/** The sort key of a row, as text: what a cursor carries. */
export type CursorKey = readonly string[];

export const encodeCursor = (key: CursorKey): string => Buffer.from(JSON.stringify(key)).toString('base64url');

/** The key a cursor carries; it must have `size` parts. */
export function decodeCursor(cursor: string, size: number): string[] {
  let key: unknown;
  try {
    key = JSON.parse(Buffer.from(cursor, 'base64url').toString('utf8'));
  } catch {
    throw new InvalidCursorError();
  }
  if (!Array.isArray(key) || key.length !== size || !key.every((part) => typeof part === 'string')) {
    throw new InvalidCursorError();
  }
  return key as string[];
}

/**
 * The page out of `limit + 1` rows read in order: the extra row only says that
 * there is a next page.
 */
export function toPage<Row, Item>(
  rows: Row[],
  { limit }: PageRequest,
  keyOf: (row: Row) => CursorKey,
  toItem: (row: Row) => Item,
): Page<Item> {
  const visible = rows.slice(0, limit);
  const last = visible.at(-1);
  return {
    data: visible.map(toItem),
    nextCursor: rows.length > limit && last !== undefined ? encodeCursor(keyOf(last)) : null,
  };
}
