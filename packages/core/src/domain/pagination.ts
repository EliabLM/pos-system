export interface PageRequest {
  cursor?: string | undefined;
  limit: number;
}

export interface Page<Item> {
  data: Item[];
  nextCursor: string | null;
}

export class InvalidCursorError extends Error {
  constructor() {
    super('El cursor no es válido');
    this.name = 'InvalidCursorError';
  }
}

export type CursorKey = readonly string[];

export const encodeCursor = (key: CursorKey): string => Buffer.from(JSON.stringify(key)).toString('base64url');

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
