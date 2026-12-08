/**
 * #261: in a money field the typed "." is a thousands mark and only "," opens
 * decimals; otherwise "25.000" is stored as 25. Every editable money field is a
 * <NumericFormat {...moneyInputProps}>. A native type="number" input reads
 * "25.000" as 25, so it is only allowed for the non-money fields listed here.
 *
 * #263: erasing a money field must leave it empty, so its value goes through
 * moneyInputValue(); otherwise a figure comes back with the caret before it.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import ts from 'typescript';
import { moneyInputProps, moneyInputValue } from '../src/lib/money-input.ts';

const SRC = new URL('../src', import.meta.url).pathname;
// Editable NumericFormat fields that are not money, by their `id`.
const NOT_MONEY_FORMATTED = ['alcoholGrade', 'volume'];
// type="number" inputs per file: quantities, stock and measures. Never money.
const NOT_MONEY_NUMBER_INPUTS = {
  'app/dashboard/movements/features/movement-form-sheet.tsx': 1, // quantity
  'app/dashboard/products/features/new-product.tsx': 2, // minStock, currentStock
  'app/dashboard/purchases/new/features/create-product-dialog.tsx': 2, // volume, alcoholGrade
  'app/dashboard/purchases/new/new-purchase-form.tsx': 1, // quantity
  'app/dashboard/sales/new/new-sale-form.tsx': 1, // quantity
  'components/products/stock-adjustment-dialog.tsx': 1, // quantity
  'components/quick-sale-dialog.tsx': 1, // quantity
};
// Fields per file that skip moneyInputValue because their state is a useState that
// keeps the erased field as `undefined`. Never a number state or a form library.
const KEEPS_EMPTY = {
  'app/dashboard/sales/features/sale-list.tsx': 2, // filters
  'app/dashboard/sales/features/sale-payment-form-dialog.tsx': 1, // abono
  'app/dashboard/shifts/features/shifts-client.tsx': 3, // base, movement, counted
};
const MONEY_NAME = /price|precio|amount|monto|cost|total|cash|efectivo|\bbase\b/i;
const OWNED_BY_SHARED_PROPS = ['thousandSeparator', 'decimalSeparator', 'allowedDecimalSeparators'];

function walk(dir) {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return name === 'generated' ? [] : walk(path);
    return name.endsWith('.tsx') ? [path] : [];
  });
}

/** Money-rule violations of one source file, and what the two lists above count. */
function inspect(source) {
  const file = ts.createSourceFile('x.tsx', source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const problems = [];
  let numberInputs = 0;
  let rawValues = 0;

  const visit = (node) => {
    if (ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node)) {
      const tag = node.tagName.getText();
      const attrs = new Map(
        node.attributes.properties
          .filter(ts.isJsxAttribute)
          .map((a) => [a.name.getText(), a.initializer?.getText().replace(/^["']|["']$/g, '') ?? 'true'])
      );
      const line = file.getLineAndCharacterOfPosition(node.getStart()).line + 1;

      if (tag === 'NumericFormat' && attrs.get('displayType') !== 'text') {
        const shared = node.attributes.properties.some(
          (a) => ts.isJsxSpreadAttribute(a) && a.expression.getText() === 'moneyInputProps'
        );
        const overrides = OWNED_BY_SHARED_PROPS.filter((name) => attrs.has(name));
        if (!NOT_MONEY_FORMATTED.includes(attrs.get('id'))) {
          if (!shared) problems.push(`línea ${line}: NumericFormat sin {...moneyInputProps}`);
          else if (overrides.length) problems.push(`línea ${line}: sobrescribe ${overrides.join(', ')}`);
          if (!attrs.get('value')?.startsWith('{moneyInputValue(')) rawValues += 1;
        }
      }

      if (tag === 'Input' || tag === 'input') {
        if (attrs.get('type') === 'number') numberInputs += 1;
        const names = ['id', 'name', 'aria-label', 'value'].map((n) => attrs.get(n) ?? '').join(' ');
        const registered = node.attributes.properties.filter(ts.isJsxSpreadAttribute).map((a) => a.getText());
        if (attrs.get('type') !== 'date' && MONEY_NAME.test([names, ...registered].join(' '))) {
          problems.push(`línea ${line}: campo de dinero en un <${tag}>, usa NumericFormat`);
        }
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(file);
  return { problems, numberInputs, rawValues };
}

test('guardián #261: la regla compartida solo deja que la coma abra decimales', () => {
  assert.equal(moneyInputProps.thousandSeparator, '.');
  assert.equal(moneyInputProps.decimalSeparator, ',');
  assert.deepEqual(moneyInputProps.allowedDecimalSeparators, [',']);
});

test('guardián #261: el detector marca los campos de dinero sin la regla', () => {
  const bad = (jsx) => inspect(`const a = ${jsx};`).problems.length;
  assert.equal(bad('<NumericFormat thousandSeparator="." decimalSeparator="," />'), 1);
  assert.equal(bad('<NumericFormat {...moneyInputProps} allowedDecimalSeparators={[".", ","]} />'), 1);
  assert.equal(bad('<Input id="costPrice" type="number" />'), 1);
  assert.equal(bad("<Input {...register('salePrice')} />"), 1);
  assert.equal(bad('<NumericFormat {...moneyInputProps} onValueChange={(v) => v} />'), 0);
  assert.equal(bad('<NumericFormat value={1} displayType="text" />'), 0);
  assert.equal(inspect('const a = <Input type="number" id="quantity" />;').numberInputs, 1);
});

test('guardián #263: el detector cuenta los campos sin moneyInputValue', () => {
  const raw = (jsx) => inspect(`const a = ${jsx};`).rawValues;
  assert.equal(raw('<NumericFormat {...moneyInputProps} value={price} />'), 1);
  assert.equal(raw('<NumericFormat {...moneyInputProps} value={moneyInputValue(price)} />'), 0);
  assert.equal(moneyInputValue(0), '');
  assert.equal(moneyInputValue(NaN), '');
  assert.equal(moneyInputValue(25000.5), 25000.5);
});

test('guardián #261: ningún campo de dinero queda sin la regla', () => {
  const offenders = [];
  const numberInputs = {};
  const rawValues = {};
  for (const path of walk(SRC)) {
    const name = relative(SRC, path);
    const result = inspect(readFileSync(path, 'utf8'));
    offenders.push(...result.problems.map((problem) => `${name} ${problem}`));
    if (result.numberInputs) numberInputs[name] = result.numberInputs;
    if (result.rawValues) rawValues[name] = result.rawValues;
  }
  assert.deepEqual(offenders, []);
  // A new type="number": if it is money, use NumericFormat; if not, add it above.
  assert.deepEqual(numberInputs, NOT_MONEY_NUMBER_INPUTS);
  // A new money field: use value={moneyInputValue(x)}, or see KEEPS_EMPTY (#263).
  assert.deepEqual(rawValues, KEEPS_EMPTY);
});
