// Visible copy outside the tables must stay in Spanish (#223).
// It reads JSX text, copy attributes and prose-looking string literals, so
// routes, query keys, class names and enum values do not count.
// "Email", "Stock", "Total" and "Ticket" are current usage and stay allowed.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import ts from 'typescript';

const src = join(import.meta.dirname, '..', 'src');

const copyAttributes =
  /^(placeholder|aria-label|title|alt|label|description|suffix|sheetName)$/;

// Only the words and phrases already corrected: a new English word passes.
const english =
  /\b(ranking|tax ?id|items?|dashboard|top|performance|churn|kpis|customer|toggle|close|open menu|user menu|login with|product image|command palette|search for|mobile sidebar|inbox|proposals?|archived|not found|is required|estado pending)\b|\((IN|OUT)\)|@example\.com|^(more|sidebar|breadcrumb)$|npx /i;

// Developer errors and HTTP bodies that no screen shows.
const hidden = new Set([
  'useSidebar must be used within a SidebarProvider.',
  'useChart must be used within a <ChartContainer />',
  'useFormField should be used within <FormField>',
  'Not found',
  'UPLOADS_DIR is required in production',
]);

const files = readdirSync(src, { recursive: true }).filter(
  (file) =>
    /\.tsx?$/.test(file) &&
    !file.startsWith('generated') &&
    !/\.(test|example)\./.test(file),
);

const isStyleOrLog = (node) => {
  for (let parent = node.parent; parent; parent = parent.parent) {
    if (ts.isJsxAttribute(parent) && parent.name.getText() === 'className') return true;
    if (ts.isCallExpression(parent) && /^(cn|cva|console\.\w+|handleError|itemErrorResponse)$/.test(parent.expression.getText())) return true;
  }
  return false;
};

const copyOf = (node) => {
  if (ts.isJsxText(node)) return node.text;
  const literal =
    ts.isStringLiteralLike(node) ||
    ts.isTemplateHead(node) ||
    ts.isTemplateMiddle(node) ||
    ts.isTemplateTail(node);
  if (!literal) return null;
  const { parent, text } = node;
  if (ts.isImportDeclaration(parent) || ts.isExportDeclaration(parent)) return null;
  if (ts.isJsxAttribute(parent)) return copyAttributes.test(parent.name.getText()) ? text : null;
  const prose = /^\s*[A-ZÁÉÍÓÚ¿¡]/.test(text) || /\p{L} \p{L}/u.test(text);
  const sql = /\b(SELECT|FROM|WHERE|UPDATE)\b/.test(text);
  return prose && !sql && !isStyleOrLog(node) ? text : null;
};

const copy = [];
const rawValues = [];
for (const file of files) {
  const source = ts.createSourceFile(file, readFileSync(join(src, file), 'utf8'), ts.ScriptTarget.Latest, true);
  const visit = (node) => {
    const text = copyOf(node)?.replace(/\s+/g, ' ').trim();
    if (text) copy.push({ file, text });
    // `{method.paymentType}` prints the stored value (CASH, Passport).
    if (
      ts.isJsxExpression(node) &&
      !ts.isJsxAttribute(node.parent) &&
      /^[\w.?]+\.(paymentType|documentType)\b/.test(node.expression?.getText() ?? '')
    ) {
      rawValues.push(`${file}: ${node.expression.getText()}`);
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
}

test('visible copy outside the tables is in Spanish', () => {
  assert.ok(copy.some(({ text }) => text === 'Seleccionar tienda'));
  const offenders = copy
    .filter(({ text }) => english.test(text) && !hidden.has(text))
    .map(({ file, text }) => `${file}: ${text}`);
  assert.deepEqual(offenders, []);
});

test('stored payment and document types are never printed as they are', () => {
  assert.deepEqual(rawValues, []);
});

test('the document declares Spanish', () => {
  assert.match(readFileSync(join(src, 'app', 'layout.tsx'), 'utf8'), /<html lang=['"]es['"]/);
});

test('«estás seguro» keeps its accent', () => {
  const offenders = copy
    .filter(({ text }) => /\bestas segur[oa]/i.test(text))
    .map(({ file, text }) => `${file}: ${text}`);
  assert.deepEqual(offenders, []);
});
