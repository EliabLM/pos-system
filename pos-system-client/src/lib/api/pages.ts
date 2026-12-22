export interface CursorPage<Item> {
  data: Item[];
  pageInfo: { nextCursor: string | null };
}

export const ALL_PAGES_SIZE = 100;

export async function collectPages<Item>(
  fetchPage: (cursor: string | undefined) => Promise<CursorPage<Item>>,
): Promise<Item[]> {
  const items: Item[] = [];
  let cursor: string | undefined;
  do {
    const page = await fetchPage(cursor);
    items.push(...page.data);
    cursor = page.pageInfo.nextCursor ?? undefined;
  } while (cursor);
  return items;
}

export const newestFirst = <Item extends { id: string; createdAt: string }>(items: Item[]): Item[] =>
  [...items].sort((a, b) => b.createdAt.localeCompare(a.createdAt) || b.id.localeCompare(a.id));
