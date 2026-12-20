import { test } from 'node:test';
import assert from 'node:assert/strict';
import { checkPrEvidence, prTypeOf } from './pr-evidence.mjs';

const image = '![Después, laptop](https://github.com/EliabLM/pos-system/blob/refs/capturas/a.png?raw=true)';

const body = ({ how = '- Pruebas: pnpm test, verde.', evidence = image, extra = '' } = {}) => {
  const parts = ['## Resumen', '', 'Cambia algo.', ''];
  if (how !== null) parts.push('## Cómo se probó', '', how, '');
  if (evidence !== null) parts.push('## Evidencia', '', evidence, '');
  return parts.join('\n') + extra;
};

const check = (title, text, author = 'dev') => checkPrEvidence({ title, body: text, author });

test('prTypeOf reads the Conventional Commits prefix', () => {
  assert.equal(prTypeOf('feat(app): algo'), 'feat');
  assert.equal(prTypeOf('fix!: algo'), 'fix');
  assert.equal(prTypeOf('chore(ci): algo'), 'chore');
  assert.equal(prTypeOf('Algo sin tipo'), null);
  assert.equal(prTypeOf(''), null);
});

for (const type of ['feat', 'fix', 'hotfix', 'refactor', 'perf']) {
  test(`${type} passes with both sections and an image`, () => {
    assert.deepEqual(check(`${type}(x): algo`, body()), { ok: true, problems: [] });
  });

  test(`${type} passes with Sin cambio visible and its reason`, () => {
    const result = check(`${type}(x): algo`, body({ evidence: 'Sin cambio visible: es una regla del dominio.' }));
    assert.equal(result.ok, true);
  });

  test(`${type} fails when both sections are missing`, () => {
    const result = check(`${type}(x): algo`, '## Resumen\n\nNada más.');
    assert.equal(result.ok, false);
    assert.equal(result.problems.length, 2);
    assert.match(result.problems[0], /Cómo se probó/);
    assert.match(result.problems[1], /Evidencia/);
  });
}

for (const type of ['chore', 'docs', 'ci', 'test', 'build']) {
  test(`${type} passes with only Cómo se probó`, () => {
    assert.equal(check(`${type}(x): algo`, body({ evidence: null })).ok, true);
  });

  test(`${type} fails without Cómo se probó and lists only that`, () => {
    const result = check(`${type}(x): algo`, body({ how: null, evidence: null }));
    assert.equal(result.ok, false);
    assert.equal(result.problems.length, 1);
    assert.match(result.problems[0], /Cómo se probó/);
  });
}

test('types outside both lists only need Cómo se probó', () => {
  assert.equal(check('style: algo', body({ evidence: null })).ok, true);
  assert.equal(check('revert: algo', body({ how: null, evidence: null })).ok, false);
});

test('a title without a type fails and says so', () => {
  const result = check('Algo sin tipo', body());
  assert.equal(result.ok, false);
  assert.match(result.problems[0], /tipo/);
});

test('dependabot is skipped without reading the body', () => {
  assert.deepEqual(checkPrEvidence({ title: 'build(deps): bump x', body: '', author: 'dependabot[bot]' }), {
    ok: true,
    problems: [],
  });
  assert.deepEqual(checkPrEvidence({ title: 'nada', body: null, author: 'dependabot[bot]' }), { ok: true, problems: [] });
});

test('an empty or missing body fails', () => {
  assert.equal(check('feat: algo', '').ok, false);
  assert.equal(checkPrEvidence({ title: 'feat: algo', body: null, author: 'dev' }).ok, false);
  assert.equal(checkPrEvidence({ title: 'chore: algo', body: undefined, author: 'dev' }).ok, false);
});

test('Evidencia with only prose fails and explains the two ways out', () => {
  const result = check('feat: algo', body({ evidence: 'Se ve bien.' }));
  assert.equal(result.ok, false);
  assert.equal(result.problems.length, 1);
  assert.match(result.problems[0], /imagen/);
  assert.match(result.problems[0], /Sin cambio visible:/);
});

test('Sin cambio visible without a reason fails', () => {
  assert.equal(check('feat: algo', body({ evidence: 'Sin cambio visible:' })).ok, false);
  assert.equal(check('feat: algo', body({ evidence: 'Sin cambio visible:   ' })).ok, false);
});

test('Sin cambio visible accepts list, bold and case variations', () => {
  for (const line of ['- Sin cambio visible: motivo', '**Sin cambio visible:** motivo', 'sin cambio visible: motivo']) {
    assert.equal(check('fix: algo', body({ evidence: line })).ok, true, line);
  }
});

test('an html img tag counts as an image', () => {
  assert.equal(check('feat: algo', body({ evidence: '<img src="https://x/a.png" width="300">' })).ok, true);
});

test('an image inside a code block does not count', () => {
  assert.equal(check('feat: algo', body({ evidence: `\`\`\`\n${image}\n\`\`\`` })).ok, false);
});

test('an empty section fails as empty', () => {
  const result = check('chore: algo', body({ how: '' }));
  assert.equal(result.ok, false);
  assert.match(result.problems[0], /vacía/);
});

test('a section holding only an html comment is empty', () => {
  assert.equal(check('chore: algo', body({ how: '<!-- pega aquí -->' })).ok, false);
});

test('headings are matched without accents, case, colon or level', () => {
  const text = '### como se probo:\n\nPruebas verdes.\n\n# EVIDENCIA\n\nSin cambio visible: motivo\n';
  assert.equal(check('feat: algo', text).ok, true);
});

test('a heading inside a code block is not a section', () => {
  const text = '```\n## Cómo se probó\n\nx\n```\n';
  assert.equal(check('chore: algo', text).ok, false);
});

test('a section ends at the next heading of the same or higher level', () => {
  const text = '## Cómo se probó\n\n## Evidencia\n\nSin cambio visible: motivo\n';
  const result = check('feat: algo', text);
  assert.equal(result.ok, false);
  assert.match(result.problems[0], /Cómo se probó/);
});

test('subheadings stay inside their section', () => {
  const text = '## Cómo se probó\n\n### Pruebas\n\nVerde.\n\n## Evidencia\n\n### Antes\n\n' + image + '\n';
  assert.equal(check('feat: algo', text).ok, true);
});

test('CRLF bodies from the web editor work', () => {
  assert.equal(check('feat: algo', body().replaceAll('\n', '\r\n')).ok, true);
});

test('only the section that fails is listed', () => {
  const result = check('feat: algo', body({ evidence: null }));
  assert.equal(result.problems.length, 1);
  assert.match(result.problems[0], /Evidencia/);
});
