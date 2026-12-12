import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { parseArgs } from 'node:util';
import { CODE_EXTENSIONS, RULE, commentPolicy } from './no-comments.mjs';

const BASE_FILE = 'eslint-suppressions.json';
const RULE_FILE = 'scripts/lint/no-comments.mjs';
const GENERATED = ['packages/dto-types/', 'packages/core/src/generated/'];
const PACKAGES = ['packages/core', 'pos-system-app', 'pos-system-client', 'pos-system-server'];
const PROJECTS = ['', ...PACKAGES];
const PRUNE = 'pnpm lint:comments:prune';

const requireFromCore = createRequire(new URL('../../packages/core/package.json', import.meta.url));
const git = (cwd, ...args) =>
  execFileSync('git', args, { cwd, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, stdio: 'pipe' });
const sum = (counts) => [...counts.values()].reduce((total, count) => total + count, 0);

function readBases(readFile) {
  const counts = new Map();
  for (const project of PROJECTS) {
    const content = readFile(join(project, BASE_FILE));
    if (content === null) continue;
    for (const [file, rules] of Object.entries(JSON.parse(content))) {
      if (rules[RULE]) counts.set(join(project, file), rules[RULE].count);
    }
  }
  return counts;
}

function readFromCommit(root, commit) {
  const tracked = new Set(git(root, 'ls-tree', '-r', '-z', '--name-only', commit).split('\0'));
  return (path) => (tracked.has(path) ? git(root, 'show', `${commit}:${path}`) : null);
}

async function findComments(root) {
  const { ESLint } = requireFromCore('eslint');
  const files = git(root, 'ls-files', '-z', '--cached', '--others', '--exclude-standard')
    .split('\0')
    .filter((file) => CODE_EXTENSIONS.some((extension) => file.endsWith(`.${extension}`)))
    .filter((file) => !GENERATED.some((folder) => file.startsWith(folder)))
    .filter((file) => existsSync(join(root, file)));
  const eslint = new ESLint({
    cwd: root,
    allowInlineConfig: false,
    overrideConfigFile: true,
    overrideConfig: [commentPolicy({ parser: requireFromCore('@typescript-eslint/parser') })],
    errorOnUnmatchedPattern: false,
  });
  const found = new Map();
  for (const file of files) {
    const [result] = await eslint.lintText(readFileSync(join(root, file), 'utf8'), {
      filePath: join(root, file),
      warnIgnored: true,
    });
    if (result.messages.length > 0) found.set(file, result.messages);
  }
  return found;
}

function resolveCommit(root, baseRef) {
  try {
    return baseRef
      ? git(root, 'rev-parse', '--verify', `${baseRef}^{commit}`).trim()
      : git(root, 'merge-base', 'HEAD', 'origin/main').trim();
  } catch {
    throw new Error(`No se encontró el commit con el que comparar la base: ${baseRef ?? 'origin/main'}`);
  }
}

async function check(root, baseRef) {
  const commit = resolveCommit(root, baseRef);
  const allowed = readBases((path) =>
    existsSync(join(root, path)) ? readFileSync(join(root, path), 'utf8') : null,
  );
  const found = await findComments(root);
  const errors = [];

  for (const file of new Set([...allowed.keys(), ...found.keys()])) {
    const messages = found.get(file) ?? [];
    const limit = allowed.get(file) ?? 0;
    const fatal = messages.find((message) => message.ruleId !== RULE);
    if (fatal) {
      errors.push(`${file}:${fatal.line ?? 1} ${fatal.message}`);
    } else if (messages.length > limit) {
      errors.push(
        `${file}: ${messages.length} comentarios y la base permite ${limit}`,
        ...messages.map(({ line, message }) => `  ${file}:${line} ${message}`),
      );
    } else if (messages.length < limit) {
      errors.push(`${file}: quedan ${messages.length} comentarios y la base dice ${limit}. Bájala con ${PRUNE}`);
    }
  }

  const total = sum(allowed);
  const readBefore = readFromCommit(root, commit);
  const isFirstBase = readBefore(RULE_FILE) === null;
  const before = sum(readBases(readBefore));
  if (!isFirstBase && total > before) {
    errors.push(`La base de comentarios sube de ${before} a ${total} frente a ${commit.slice(0, 7)}: solo puede bajar.`);
  }

  if (errors.length > 0) throw new Error(errors.join('\n'));
  console.log(`Base de comentarios: ${total} comentarios${isFirstBase ? '' : ` (antes ${before})`}.`);
}

function prune(root) {
  for (const project of PROJECTS) {
    const cwd = join(root, project);
    if (!existsSync(join(cwd, BASE_FILE))) continue;
    const requireFrom = project ? createRequire(join(cwd, 'package.json')) : requireFromCore;
    const bin = join(dirname(requireFrom.resolve('eslint/package.json')), 'bin/eslint.js');
    const config = project ? [] : ['--config', 'eslint.config.mjs'];
    const { status } = spawnSync(process.execPath, [bin, '.', ...config, '--prune-suppressions'], {
      cwd,
      stdio: 'inherit',
    });
    if (status !== 0) process.exitCode = 1;
  }
}

try {
  const { values, positionals } = parseArgs({ options: { base: { type: 'string' } }, allowPositionals: true });
  const root = git(process.cwd(), 'rev-parse', '--show-toplevel').trim();
  if (positionals[0] === 'check') await check(root, values.base);
  else if (positionals[0] === 'prune') prune(root);
  else throw new Error('Uso: node scripts/lint/comments.mjs check [--base <commit>] | prune');
} catch (error) {
  console.error(error.stderr || error.message);
  process.exitCode = 1;
}
