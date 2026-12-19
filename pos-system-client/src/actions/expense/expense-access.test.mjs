import test from 'node:test';
import assert from 'node:assert/strict';
import { OWNER_B, ID, assertContract, foreign, load, reset, state } from '../../../test/catalog-harness.mjs';

const expenses = await load('src/actions/expense/expense.actions.ts');
const input = () => ({ categoryId: ID.expenseCategory, paymentMethodId: ID.paymentMethod, amount: 5000 });

const actions = {
  createExpense: { run: () => expenses.createExpense({ ...input(), ...foreign }), expectA: 400, adminOnly: true },
  getExpenses: {
    run: () => expenses.getExpenses(),
    expectA: 200,
    adminOnly: true,
    empty: (data) => assert.deepEqual(data.data, []),
  },
  updateExpense: { run: () => expenses.updateExpense(ID.expense, { amount: 10, ...foreign }), expectA: 404, adminOnly: true },
  deleteExpense: { run: () => expenses.deleteExpense(ID.expense), expectA: 404, adminOnly: true },
  getExpenseCategories: { run: () => expenses.getExpenseCategories(), expectA: 200, adminOnly: true, empty: (data) => assert.deepEqual(data, []) },
};
for (const [name, spec] of Object.entries(actions)) assertContract(test, `expense.${name}`, spec);

test('expense.createExpense: organización y autor salen de la sesión, no del navegador', async (t) => {
  reset(OWNER_B);
  const fake = globalThis.__catalogPrisma.expense;
  const create = fake.create;
  t.after(() => {
    fake.create = create;
  });
  fake.create = async (args) => {
    await create(args);
    return (await fake.findFirst({ where: {} }));
  };
  const result = await expenses.createExpense({ ...input(), organizationId: 'org-a', createdById: 'otro', shiftId: 'x' });
  assert.equal(result.status, 201);
  const created = state.writes.find((w) => w.model === 'expense' && w.method === 'create').data;
  assert.equal(created.organizationId, 'org-b');
  assert.equal(created.createdById, 'admin-b');
  assert.ok(!('shiftId' in created), 'un gasto no lleva turno');
  const audit = state.writes.find((w) => w.model === 'auditLog');
  assert.equal(audit.data.metadata.event, 'expense.created');
});

test('expense.createExpense: monto de cero o fecha mal escrita 400 sin consultar', async () => {
  for (const extra of [{ amount: 0 }, { amount: -1 }, { expenseDate: '19/12/2026' }]) {
    reset(OWNER_B);
    const result = await expenses.createExpense({ ...input(), ...extra });
    assert.equal(result.status, 400);
    assert.equal(state.calls.length, 0);
  }
});

test('expense.createExpense: un medio de tipo crédito se rechaza con su mensaje', async () => {
  reset(OWNER_B);
  state.overrides.paymentMethod = { type: 'CREDIT' };
  const result = await expenses.createExpense(input());
  assert.equal(result.status, 400);
  assert.equal(result.message, 'Un gasto no se paga a crédito');
  assert.deepEqual(state.writes, []);
});

test('expense.updateExpense: un cuerpo vacío o un id mal escrito es 400 sin consultar', async () => {
  for (const run of [() => expenses.updateExpense(ID.expense, {}), () => expenses.updateExpense('x', { amount: 5 }), () => expenses.updateExpense(ID.expense, { amount: 0 })]) {
    reset(OWNER_B);
    const result = await run();
    assert.equal(result.status, 400);
    assert.equal(state.calls.length, 0);
  }
});

test('expense.deleteExpense: un id mal escrito es 400 sin consultar', async () => {
  reset(OWNER_B);
  const result = await expenses.deleteExpense('x');
  assert.equal(result.status, 400);
  assert.equal(state.calls.length, 0);
});
