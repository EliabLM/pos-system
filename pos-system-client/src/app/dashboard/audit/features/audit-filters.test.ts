import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  auditApiFilters,
  auditSearch,
  dayHeading,
  groupByDay,
  hasActiveAuditFilters,
  parseAuditFilters,
  whoOf,
} from './audit-filters';

const TODAY = '2026-12-19';
const ID = '3f2b8c1e-5a4d-4e6f-8a7b-1c2d3e4f5a6b';
const parse = (query: string) => parseAuditFilters(new URLSearchParams(query), TODAY);

test('sin nada en la URL la Bitácora abre sin filtros', () => {
  const filters = parse('');
  assert.deepEqual(filters, {});
  assert.equal(hasActiveAuditFilters(filters), false);
  assert.equal(auditSearch(filters), '');
});

test('lee el tema, quién y los días de la URL, y los devuelve igual', () => {
  const filters = parse(`theme=SALES&who=${ID}&from=2026-12-01&to=2026-12-10`);
  assert.deepEqual(filters, { theme: 'SALES', who: ID, from: '2026-12-01', to: '2026-12-10' });
  assert.equal(hasActiveAuditFilters(filters), true);
  assert.deepEqual(parse(auditSearch(filters)), filters);
});

test('el asistente se pide por canal y una persona por su id', () => {
  assert.deepEqual(auditApiFilters(parse('who=assistant')), { channel: 'ASSISTANT' });
  assert.deepEqual(auditApiFilters(parse(`who=${ID}&theme=CASH`)), { userId: ID, theme: 'CASH' });
  assert.deepEqual(auditApiFilters(parse('from=2026-12-01')), { from: '2026-12-01' });
});

test('lo que no es un tema, una persona o un día se ignora', () => {
  assert.deepEqual(parse('theme=COSAS&who=yo&from=ayer&to=2026-13-45'), {});
  assert.deepEqual(parse('from=2026-12-20&to=2026-12-25'), {});
});

test('un rango al revés se descarta entero', () => {
  assert.deepEqual(parse('from=2026-12-10&to=2026-12-01'), {});
});

test('agrupa por día de Colombia en el orden recibido', () => {
  const at = (iso: string) => ({ id: iso, createdAt: new Date(iso) });
  const groups = groupByDay([
    at('2026-12-19T12:00:00.000Z'),
    at('2026-12-19T03:00:00.000Z'),
    at('2026-12-18T12:00:00.000Z'),
  ]);
  assert.deepEqual(
    groups.map((group) => [group.day, group.entries.map((entry) => entry.id)]),
    [
      ['2026-12-19', ['2026-12-19T12:00:00.000Z']],
      ['2026-12-18', ['2026-12-19T03:00:00.000Z', '2026-12-18T12:00:00.000Z']],
    ],
  );
});

test('el título del día dice Hoy y Ayer, y si no, la fecha', () => {
  assert.equal(dayHeading('2026-12-19', TODAY), 'Hoy');
  assert.equal(dayHeading('2026-12-18', TODAY), 'Ayer');
  assert.match(dayHeading('2026-12-10', TODAY), /10 de diciembre de 2026/);
});

test('quién: la persona, el asistente con su nombre, o quien ya no existe', () => {
  const base = { event: 'sale.created', user: null, assistant: null };
  assert.equal(whoOf({ ...base, user: { id: ID, name: 'Ana Gómez' } }), 'Ana Gómez');
  assert.equal(
    whoOf({ ...base, user: { id: ID, name: 'Ana Gómez' }, assistant: { name: 'Claude', domain: 'claude.ai' } }),
    'Ana Gómez · Asistente (Claude, claude.ai)',
  );
  assert.equal(whoOf({ ...base, event: 'auth.login_failed' }), 'Alguien sin sesión');
  assert.equal(whoOf(base), 'Persona eliminada');
});
