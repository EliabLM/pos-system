/**
 * Source (for esbuild mocks) of a minimal `Prisma.sql` tag: nested fragments
 * are flattened into `text` (with `?` for each bound value) and `values`, so a
 * fake `$queryRaw` can audit which organization/store a query is bound to.
 */
export const PRISMA_SQL_MOCK = `
  class Sql {
    constructor(text, values) { this.text = text; this.values = values; }
  }
  const sql = (strings, ...values) => {
    let text = strings[0];
    const bound = [];
    values.forEach((value, i) => {
      if (value instanceof Sql) { text += value.text; bound.push(...value.values); }
      else { text += '?'; bound.push(value); }
      text += strings[i + 1];
    });
    return new Sql(text, bound);
  };
  const raw = (text) => new Sql(text, []);
  const empty = new Sql('', []);
  const join = (values, separator = ',') => values.reduce((acc, value, i) => sql(['', i ? separator : '', ''], acc, value instanceof Sql ? value : sql(['', ''], value)), empty);
`;
