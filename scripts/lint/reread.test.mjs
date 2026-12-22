import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { rereadPolicy } from './reread.mjs';

const requireFromCore = createRequire(new URL('../../packages/core/package.json', import.meta.url));
const { Linter } = requireFromCore('eslint');
const parser = requireFromCore('@typescript-eslint/parser');

const messages = (code) =>
  new Linter().verify(
    code,
    [{ files: ['**/*.tsx'], languageOptions: { parser, parserOptions: { ecmaFeatures: { jsx: true } } } }, rereadPolicy()],
    { filename: 'a.tsx' },
  );

const ids = (code) => messages(code).map((message) => message.messageId);

describe('relecturas que ocultan un fallo', () => {
  for (const [title, code] of [
    ['la de #705', 'export const rereadCustomers = () => queryClient.invalidateQueries({ queryKey: ["customers"] });'],
    ['devuelta con return', 'export function rereadSales() { return queryClient.invalidateQueries(); }'],
    ['esperada con await', 'export async function rereadSales() { await queryClient.invalidateQueries(); }'],
    ['escrita en la propiedad reread', 'const a = <InDoubt reread={() => queryClient.invalidateQueries()} />;'],
    ['en una propiedad de objeto', 'const a = { reread: () => queryClient.invalidateQueries() };'],
    ['refetchQueries sin throwOnError', 'const rereadA = () => queryClient.refetchQueries({ queryKey: KEY });'],
    ['refetchQueries con throwOnError falso', 'const rereadA = () => queryClient.refetchQueries({}, { throwOnError: false });'],
    ['refetch sin throwOnError', 'const a = <InDoubt reread={() => sale.refetch()} />;'],
    ['resetQueries', 'const rereadA = () => queryClient.resetQueries();'],
    ['prefetchQuery', 'const rereadA = () => queryClient.prefetchQuery(query);'],
    ['ensureQueryData', 'const rereadA = () => queryClient.ensureQueryData(query);'],
    ['con catch', 'const rereadA = () => reread(KEY).catch(() => null);'],
    ['con then de dos ramas', 'const rereadA = () => reread(KEY).then(ok, ignore);'],
    ['con try que no relanza', 'async function rereadA() { try { await reread(KEY); } catch { notify(); } }'],
    ['con allSettled', 'const rereadA = () => Promise.allSettled([reread(A)]);'],
    ['dentro de Promise.all', 'const rereadA = () => Promise.all([reread(A), queryClient.invalidateQueries()]);'],
    ['dentro de un map', 'const rereadA = () => Promise.all(keys.map((key) => queryClient.invalidateQueries({ queryKey: key })));'],
    ['seguida de then', 'const rereadA = () => queryClient.invalidateQueries().then(done);'],
  ]) {
    test(`rechaza ${title}`, () => assert.deepEqual(ids(code), ['swallowed']));
  }

  for (const [title, code] of [
    ['no devuelve la lectura', 'const rereadA = () => { void queryClient.invalidateQueries(); };'],
    ['la descarta con void', 'const rereadA = () => void reread(KEY);'],
    ['está vacía', 'const a = <InDoubt reread={async () => {}} />;'],
  ]) {
    test(`rechaza una relectura que ${title}`, () => assert.deepEqual(ids(code), ['nothing']));
  }

  for (const [title, code] of [
    ['un nombre que no empieza por reread', 'const a = <InDoubt reread={refreshCustomers} />;'],
    ['refetch sin llamar', 'const a = <InDoubt reread={sale.refetch} />;'],
    ['una rama de un condicional', 'const a = <InDoubt reread={doubt ? rereadSales : refresh} />;'],
  ]) {
    test(`rechaza pasar a reread ${title}`, () => assert.deepEqual(ids(code), ['name']));
  }

  for (const [title, code] of [
    ['reread de app-session', 'export const rereadShift = () => reread(SHIFT);'],
    ['la definición de reread', 'export const reread = (queryKey) => queryClient.refetchQueries({ queryKey }, { throwOnError: true });'],
    ['refetch con throwOnError', 'const a = <InDoubt reread={() => sale.refetch({ throwOnError: true })} />;'],
    ['fetchQuery', 'export const rereadPending = () => queryClient.fetchQuery(query);'],
    ['refrescos secundarios con void tras la lectura', 'async function rereadA() { await reread(KEY); void queryClient.invalidateQueries(); }'],
    ['una lectura dentro de otra llamada', 'async function rereadA(id) { queryClient.setQueryData(KEY, await fetchProduct(id)); }'],
    ['try que relanza', 'async function rereadA() { try { await reread(KEY); } catch (error) { log(); throw error; } }'],
    ['relecturas por nombre', 'const a = <InDoubt reread={doubt ? rereadSales : rereadPending} />;'],
    ['una invalidación fuera de una relectura', 'const refresh = () => queryClient.invalidateQueries();'],
    ['un callback interno que no se devuelve', 'async function rereadA() { await reread(KEY); list.forEach(() => queryClient.invalidateQueries()); }'],
  ]) {
    test(`acepta ${title}`, () => assert.deepEqual(ids(code), []));
  }

  for (const [title, code] of [
    ['catch fuera de una función reread', 'const refresh = () => reread(KEY).catch(() => null);'],
    ['catch tras un then', 'async function load() { await reread(KEY).then(done).catch(() => null); }'],
    ['catch sobre reread de otro objeto', 'const refresh = () => session.reread(KEY).catch(ignore);'],
    ['try que no relanza fuera de una función reread', 'async function discard() { try { await reread(KEY); } catch { notify(); } }'],
    ['try que no relanza con reread dentro de Promise.all', 'async function discard() { try { await Promise.all([reread(A), reread(B)]); } catch { notify(); } }'],
  ]) {
    test(`rechaza en cualquier función un ${title}`, () => assert.deepEqual(ids(code), ['swallowed']));
  }

  for (const [title, code] of [
    ['catch que vuelve a lanzar', 'async function discard() { try { await reread(KEY); } catch (error) { log(); throw error; } }'],
    ['try sin reread', 'async function save() { try { await submit(); } catch { notify(); } }'],
    ['reread esperado sin captura', 'async function discard() { await reread(KEY); }'],
    ['catch de otra promesa', 'const send = () => submit().catch(() => null);'],
    ['reread dentro de un callback del try', 'async function save() { try { list.forEach(() => reread(KEY)); } catch { notify(); } }'],
  ]) {
    test(`acepta fuera de reread un ${title}`, () => assert.deepEqual(ids(code), []));
  }

  test('el mensaje dice qué usar y cita el ADR 0051', () => {
    const [{ message }] = messages('const rereadA = () => queryClient.invalidateQueries();');
    assert.match(message, /reread\(\)/);
    assert.match(message, /throwOnError: true/);
    assert.match(message, /ADR 0051/);
  });
});
