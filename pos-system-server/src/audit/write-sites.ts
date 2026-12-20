import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import ts from 'typescript';
import { Prisma } from '@pos/core/prisma/client';

const WRITE_METHODS = new Set([
  'create',
  'createMany',
  'createManyAndReturn',
  'update',
  'updateMany',
  'updateManyAndReturn',
  'upsert',
  'delete',
  'deleteMany',
]);

const RAW_METHODS = new Set(['$executeRaw', '$executeRawUnsafe', '$queryRaw', '$queryRawUnsafe']);

const MODELS = new Set(Object.values(Prisma.ModelName).map((name) => name.charAt(0).toLowerCase() + name.slice(1)));

const ROW_LOCK = /\bFOR\s+(NO\s+KEY\s+)?(UPDATE|SHARE)\b|\bFOR\s+KEY\s+SHARE\b/gi;
const WRITING_SQL = /\b(INSERT\s+INTO|UPDATE|DELETE\s+FROM)\b/i;

const isSource = (file: string) => file.endsWith('.ts') && !file.endsWith('.d.ts') && !/\.test\.ts$/.test(file);

function sourcesIn(directory: string, skip: readonly string[] = []): string[] {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const path = join(directory, entry.name);
    if (skip.includes(entry.name)) return [];
    if (entry.isDirectory()) return sourcesIn(path, skip);
    return isSource(entry.name) ? [path] : [];
  });
}

function topLevelName(node: ts.Node): string | null {
  let current: ts.Node = node;
  while (current.parent && !ts.isSourceFile(current.parent)) current = current.parent;
  if (ts.isFunctionDeclaration(current) && current.name) return current.name.text;
  if (ts.isVariableStatement(current)) {
    const [declaration] = current.declarationList.declarations;
    if (declaration && ts.isIdentifier(declaration.name)) return declaration.name.text;
  }
  if (ts.isClassDeclaration(current) && current.name) return current.name.text;
  return null;
}

const templateText = (node: ts.Node): string =>
  ts.isNoSubstitutionTemplateLiteral(node) || ts.isStringLiteral(node)
    ? node.text
    : ts.isTemplateExpression(node)
      ? [node.head.text, ...node.templateSpans.map((span) => span.literal.text)].join(' ')
      : '';

const isLiteral = (node: ts.Node) =>
  ts.isNoSubstitutionTemplateLiteral(node) || ts.isStringLiteral(node) || ts.isTemplateExpression(node);

function writeOf(node: ts.Node): string | null {
  if (ts.isTaggedTemplateExpression(node) && ts.isPropertyAccessExpression(node.tag)) {
    if (!RAW_METHODS.has(node.tag.name.text)) return null;
    const sql = templateText(node.template).replace(ROW_LOCK, '');
    return WRITING_SQL.test(sql) ? `sql:${(WRITING_SQL.exec(sql)?.[0] ?? '').toUpperCase().replace(/\s+/g, ' ')}` : null;
  }
  if (!ts.isCallExpression(node) || !ts.isPropertyAccessExpression(node.expression)) return null;
  const method = node.expression.name.text;
  if (RAW_METHODS.has(method)) {
    const [first] = node.arguments;
    if (first && !isLiteral(first)) return 'sql:?';
    const sql = first ? templateText(first).replace(ROW_LOCK, '') : '';
    return WRITING_SQL.test(sql) ? `sql:${(WRITING_SQL.exec(sql)?.[0] ?? '').toUpperCase().replace(/\s+/g, ' ')}` : null;
  }
  if (!WRITE_METHODS.has(method)) return null;
  const owner = node.expression.expression;
  if (!ts.isPropertyAccessExpression(owner) || !MODELS.has(owner.name.text)) return null;
  return `${owner.name.text}.${method}`;
}

export function writeSites(root: string, directories: readonly { path: string; label: string; skip?: string[] }[]) {
  const sites: Record<string, string[]> = {};
  for (const { path, label, skip } of directories) {
    for (const file of sourcesIn(join(root, path), skip)) {
      const source = ts.createSourceFile(file, readFileSync(file, 'utf8'), ts.ScriptTarget.Latest, true);
      const visit = (node: ts.Node) => {
        const write = writeOf(node);
        if (write) {
          const key = `${label}${relative(join(root, path), file).replace(/\.ts$/, '')}:${topLevelName(node) ?? '(módulo)'}`;
          (sites[key] ??= []).push(write);
        }
        ts.forEachChild(node, visit);
      };
      visit(source);
    }
  }
  return Object.fromEntries(
    Object.entries(sites)
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([key, writes]) => [key, writes.sort()]),
  );
}
