import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

const MAX = 72;
const DEPENDABOT = 'dependabot[bot]';
const CO_AUTHOR = /^co-authored-by:/i;
const LONE_LINK = /^\s*<?https?:\/\/\S+$/;

const graphemes = new Intl.Segmenter('es', { granularity: 'grapheme' });

const lengthOf = (line) => [...graphemes.segment(line)].length;

const isExempt = (line) => CO_AUTHOR.test(line) || LONE_LINK.test(line);

export function checkCommitLines(commits) {
  return commits
    .filter((commit) => commit.parents < 2 && commit.author !== DEPENDABOT)
    .flatMap(({ sha, message }) =>
      message.split('\n').flatMap((raw, index) => {
        const text = raw.trimEnd();
        const length = lengthOf(text);
        return length > MAX && !isExempt(text) ? [{ sha, line: index + 1, length, text }] : [];
      }),
    );
}

export function main(input, log = console) {
  const commits = input
    .split('\n')
    .filter(Boolean)
    .map((line) => JSON.parse(line));
  const problems = checkCommitLines(commits);
  if (problems.length === 0) {
    log.log(`Ninguna línea de commit pasa de ${MAX} caracteres.`);
    return 0;
  }
  for (const { sha, line, length, text } of problems) {
    log.log(
      `::error::Commit ${sha.slice(0, 7)}, línea ${line}: ${length} caracteres; el máximo es ${MAX}: ${text.replaceAll('%', '%25')}`,
    );
  }
  log.log(
    'Cómo arreglarlo: parte la línea con «git commit --amend» (último commit) o «git rebase -i origin/main» (commits anteriores) y vuelve a subir con «git push --force-with-lease». La línea 1 es el asunto.',
  );
  return 1;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.exitCode = main(readFileSync(0, 'utf8'));
}
