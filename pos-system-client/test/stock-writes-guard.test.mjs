/**
 * Prueba guardián (CC-POS-33): ninguna acción escribe `products.current_stock`
 * por su cuenta. Solo `recordStockMovement` (y su helper `setProductStock`, en
 * el mismo módulo) cambia el stock; la creación inicial de un producto es la
 * única excepción. Así el stock siempre deja su movimiento y pasa por la
 * comprobación de concurrencia.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import ts from 'typescript';

const ROOT = new URL('..', import.meta.url).pathname;
const ACTIONS_DIR = join(ROOT, 'src', 'actions');
const STOCK_WRITER = join('stock-movement', 'record-stock-movement.ts');

const sourceFiles = (dir) =>
  readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return sourceFiles(path);
    return /\.tsx?$/.test(name) && !/\.test\./.test(name) ? [path] : [];
  });

const isObjectLiteral = (node) => ts.isObjectLiteralExpression(node);

/** `data: { currentStock: ... }` dentro de la llamada. */
const writesCurrentStock = (call) => {
  const [first] = call.arguments;
  if (!first || !isObjectLiteral(first)) return false;
  const data = first.properties.find(
    (property) => ts.isPropertyAssignment(property) && property.name.getText() === 'data'
  );
  if (!data || !ts.isPropertyAssignment(data) || !isObjectLiteral(data.initializer)) return false;
  return data.initializer.properties.some(
    (property) => ts.isPropertyAssignment(property) && property.name.getText() === 'currentStock'
  );
};

/** `prisma.product.update(...)` / `tx.product.updateMany(...)` / `.create(...)`. */
const productWrite = (call) => {
  const { expression } = call;
  if (!ts.isPropertyAccessExpression(expression)) return null;
  const method = expression.name.getText();
  if (!['create', 'update', 'updateMany'].includes(method)) return null;
  const target = expression.expression;
  if (!ts.isPropertyAccessExpression(target) || target.name.getText() !== 'product') return null;
  return method;
};

const violations = [];
for (const file of sourceFiles(ACTIONS_DIR)) {
  const relativePath = relative(ACTIONS_DIR, file);
  const source = ts.createSourceFile(file, readFileSync(file, 'utf8'), ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
  const isStockWriter = relativePath === STOCK_WRITER;

  const visit = (node) => {
    if (ts.isCallExpression(node)) {
      const method = productWrite(node);
      if (method && writesCurrentStock(node) && !isStockWriter && method !== 'create') {
        const { line } = source.getLineAndCharacterOfPosition(node.getStart());
        violations.push(`${relativePath}:${line + 1} escribe products.currentStock con product.${method}()`);
      }
      // SQL directo sobre el stock fuera del módulo de stock.
      if (!isStockWriter) {
        const text = node.getText(source);
        if (/UPDATE\s+products[\s\S]*current_stock/i.test(text)) {
          const { line } = source.getLineAndCharacterOfPosition(node.getStart());
          violations.push(`${relativePath}:${line + 1} actualiza products.current_stock con SQL directo`);
        }
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
}

test('solo recordStockMovement escribe products.currentStock (salvo la creación inicial)', () => {
  assert.deepEqual(violations, [], `escrituras de stock fuera del helper:\n${violations.join('\n')}`);
});

test('el guardián reconoce una escritura directa (no es trivial)', () => {
  const text = 'const x = await tx.product.update({ where: { id }, data: { currentStock: 5 } });';
  const source = ts.createSourceFile('x.ts', text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
  let found = false;
  const visit = (node) => {
    if (ts.isCallExpression(node) && productWrite(node) && writesCurrentStock(node)) found = true;
    ts.forEachChild(node, visit);
  };
  visit(source);
  assert.equal(found, true);
});
