import { test } from 'node:test';
import assert from 'node:assert/strict';
import { checkCommitLines, main } from './commit-lines.mjs';

const commit = (message, over = {}) => ({ sha: 'abcdef1234567890', parents: 1, author: 'dev', message, ...over });

test('a line of 72 characters passes, in the subject and in the body', () => {
  assert.deepEqual(checkCommitLines([commit(`${'a'.repeat(72)}\n\n${'b'.repeat(72)}`)]), []);
});

test('a subject of 73 characters fails and names commit, line and length', () => {
  assert.deepEqual(checkCommitLines([commit('a'.repeat(73))]), [
    { sha: 'abcdef1234567890', line: 1, length: 73, text: 'a'.repeat(73) },
  ]);
});

test('every long body line of every commit is reported', () => {
  const problems = checkCommitLines([
    commit(`ok\n\ncorta\n${'b'.repeat(73)}`),
    commit(`ok\r\n\r\n${'c'.repeat(75)}\r\n`, { sha: '1111111222' }),
  ]);
  assert.deepEqual(
    problems.map(({ sha, line, length }) => [sha, line, length]),
    [
      ['abcdef1234567890', 4, 73],
      ['1111111222', 3, 75],
    ],
  );
});

test('an accented letter or an emoji counts as one character', () => {
  const composed = 'á'.repeat(72);
  const decomposed = 'á'.repeat(72);
  const emoji = '👩‍💻'.repeat(72);
  assert.deepEqual(checkCommitLines([commit(`${composed}\n\n${decomposed}\n${emoji}`)]), []);
});

test('Co-Authored-By lines may be long', () => {
  const trailer = `Co-Authored-By: ${'Nombre '.repeat(12)}<a@b.co>`;
  assert.deepEqual(checkCommitLines([commit(`ok\n\n${trailer}\n${trailer.toLowerCase()}`)]), []);
});

test('a long link alone on its line passes', () => {
  const link = `https://example.com/${'a'.repeat(90)}`;
  assert.deepEqual(checkCommitLines([commit(`ok\n\n${link}\n  <${link}>`)]), []);
});

test('a long link with other text on its line fails', () => {
  const link = `https://example.com/${'a'.repeat(90)}`;
  const problems = checkCommitLines([commit(`ok\n\nVer ${link}\n${link} y más`)]);
  assert.deepEqual(problems.map((problem) => problem.line), [3, 4]);
});

test('merge commits and Dependabot commits are skipped', () => {
  const long = 'a'.repeat(120);
  assert.deepEqual(checkCommitLines([commit(long, { parents: 2 }), commit(long, { author: 'dependabot[bot]' })]), []);
});

test('a commit whose author GitHub cannot resolve is checked', () => {
  assert.equal(checkCommitLines([commit('a'.repeat(73), { author: null })]).length, 1);
});

const run = (commits) => {
  const lines = [];
  const code = main(commits.map((commit) => JSON.stringify(commit)).join('\n'), { log: (line) => lines.push(line) });
  return { code, output: lines.join('\n') };
};

test('main passes short commits', () => {
  assert.equal(run([commit('fix: algo')]).code, 0);
});

test('main fails naming the commit, the line and how to fix it', () => {
  const { code, output } = run([commit(`fix: algo\n\n100% ${'a'.repeat(70)}`)]);
  assert.equal(code, 1);
  assert.match(output, /::error::Commit abcdef1, línea 3: 75 caracteres; el máximo es 72: 100%25 a+/);
  assert.match(output, /git commit --amend/);
  assert.match(output, /git rebase/);
  assert.match(output, /--force-with-lease/);
});
