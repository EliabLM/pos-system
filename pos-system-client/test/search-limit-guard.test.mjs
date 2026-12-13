import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import ts from 'typescript';

const SRC = new URL('../src', import.meta.url).pathname;
const SEARCH_VALUE = /search/i;
const FIELD_TAGS = ['Input', 'CommandInput', 'input'];

function walk(dir) {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return name === 'generated' ? [] : walk(path);
    return path.endsWith('.tsx') ? [path] : [];
  });
}

function inspect(source) {
  const file = ts.createSourceFile('x.tsx', source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const problems = [];
  const visit = (node) => {
    if (ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node)) {
      const attrs = new Map(
        node.attributes.properties.filter(ts.isJsxAttribute).map((a) => [a.name.getText(), a.initializer?.getText()])
      );
      const searches = FIELD_TAGS.includes(node.tagName.getText()) && SEARCH_VALUE.test(attrs.get('value') ?? '');
      if (searches && attrs.get('maxLength') !== '{SEARCH_MAX_LENGTH}') {
        const line = file.getLineAndCharacterOfPosition(node.getStart()).line + 1;
        problems.push(`línea ${line}: buscador sin maxLength={SEARCH_MAX_LENGTH}`);
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(file);
  return problems;
}

test('guardián #543: el detector marca el buscador sin el máximo', () => {
  const count = (jsx) => inspect(`const a = ${jsx};`).length;
  assert.equal(count('<Input value={searchTerm} />'), 1);
  assert.equal(count('<CommandInput value={search} />'), 1);
  assert.equal(count("<Input value={filters.search || ''} maxLength={255} />"), 1);
  assert.equal(count('<Input value={searchTerm} maxLength={SEARCH_MAX_LENGTH} />'), 0);
  assert.equal(count('<Input value={name} />'), 0);
});

test('guardián #543: ningún buscador deja pasar más de lo que admite el servidor', () => {
  const offenders = walk(SRC).flatMap((path) =>
    inspect(readFileSync(path, 'utf8')).map((problem) => `${relative(SRC, path)} ${problem}`)
  );
  assert.deepEqual(offenders, []);
});
