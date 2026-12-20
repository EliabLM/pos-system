import { pathToFileURL } from 'node:url';

const FULL_EVIDENCE_TYPES = new Set(['feat', 'fix', 'hotfix', 'refactor', 'perf']);
const DEPENDABOT = 'dependabot[bot]';

const HOW = { name: 'Cómo se probó', key: 'como se probo' };
const EVIDENCE = { name: 'Evidencia', key: 'evidencia' };

const normalize = (text) =>
  text
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .replace(/[*_`]/g, '')
    .replace(/[\s:]+$/, '')
    .trim()
    .toLowerCase();

export function prTypeOf(title) {
  const match = /^([a-z]+)(?:\([^()\s]+\))?!?: \S/i.exec(title ?? '');
  return match ? match[1].toLowerCase() : null;
}

function parseSections(body) {
  const lines = body.replace(/<!--[\s\S]*?-->/g, '').split(/\r?\n/);
  const sections = [];
  let fenced = false;
  let current = null;
  for (const line of lines) {
    if (/^\s*(```|~~~)/.test(line)) {
      fenced = !fenced;
      if (current) current.lines.push(line);
      continue;
    }
    const heading = fenced ? null : /^ {0,3}(#{1,6})\s+(.+?)\s*#*\s*$/.exec(line);
    if (heading) {
      const level = heading[1].length;
      if (current && level <= current.level) current = null;
      if (!current) {
        current = { level, key: normalize(heading[2]), lines: [] };
        sections.push(current);
        continue;
      }
    }
    if (current) current.lines.push(line);
  }
  return sections;
}

const withoutFences = (lines) => {
  let fenced = false;
  const kept = [];
  for (const line of lines) {
    if (/^\s*(```|~~~)/.test(line)) {
      fenced = !fenced;
    } else if (!fenced) {
      kept.push(line);
    }
  }
  return kept;
};

const hasImage = (lines) => lines.some((line) => /!\[[^\]]*\]\([^)\s]+/.test(line) || /<img\s[^>]*src\s*=/i.test(line));

const hasNoVisibleChange = (lines) =>
  lines.some((line) => /^[\s>*_\-+]*Sin cambio visible:(?:\*\*|__)?[ \t]*\S/i.test(line));

function findSection(sections, { key }) {
  return sections.find((section) => section.key === key);
}

const isBlank = (lines) => lines.every((line) => line.trim() === '');

export function checkPrEvidence({ title, body, author }) {
  if (author === DEPENDABOT) return { ok: true, problems: [] };

  const type = prTypeOf(title);
  if (!type) {
    return {
      ok: false,
      problems: [
        'El título no empieza con un tipo de Conventional Commits (feat, fix, hotfix, refactor, perf, chore, docs, ci, test, build), así que no se sabe qué evidencia exige. Formato: tipo(ámbito): descripción.',
      ],
    };
  }

  const sections = parseSections(body ?? '');
  const problems = [];

  const how = findSection(sections, HOW);
  if (!how) {
    problems.push('Falta la sección «## Cómo se probó»: qué pruebas corriste y qué salió, y qué recorriste a mano.');
  } else if (isBlank(how.lines)) {
    problems.push('La sección «## Cómo se probó» está vacía: escribe qué pruebas corriste y qué salió.');
  }

  if (FULL_EVIDENCE_TYPES.has(type)) {
    const evidence = findSection(sections, EVIDENCE);
    if (!evidence) {
      problems.push(
        'Falta la sección «## Evidencia»: una imagen (captura) o una línea «Sin cambio visible: <motivo>».',
      );
    } else if (isBlank(evidence.lines)) {
      problems.push(
        'La sección «## Evidencia» está vacía: pon al menos una imagen (captura) o una línea «Sin cambio visible: <motivo>».',
      );
    } else {
      const outside = withoutFences(evidence.lines);
      if (!hasImage(outside) && !hasNoVisibleChange(outside)) {
        problems.push(
          'La sección «## Evidencia» no trae ni una imagen ni una línea «Sin cambio visible: <motivo>» con el motivo escrito después de los dos puntos.',
        );
      }
    }
  }

  return { ok: problems.length === 0, problems };
}

export function main(env = process.env, log = console) {
  const result = checkPrEvidence({
    title: env.PR_TITLE ?? '',
    body: env.PR_BODY ?? '',
    author: env.PR_AUTHOR ?? '',
  });
  if (result.ok) {
    log.log('El cuerpo del PR trae la evidencia que exige su tipo de cambio.');
    return 0;
  }
  for (const problem of result.problems) log.log(`::error::${problem}`);
  log.log(
    `El PR no trae la evidencia que exige su tipo de cambio (${result.problems.length} ${result.problems.length === 1 ? 'problema' : 'problemas'}). Edita el cuerpo del PR: el check se vuelve a correr solo. Formato: docs/features/testing/EVIDENCIA.md.`,
  );
  return 1;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.exitCode = main();
}
