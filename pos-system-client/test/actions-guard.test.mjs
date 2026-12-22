import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync, existsSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import ts from 'typescript';

const ROOT = new URL('..', import.meta.url).pathname;
const SRC = join(ROOT, 'src');

const SERVER_ONLY_CORE = new Set([
  'db',
  'prisma-client',
  'prisma/client',
  'tenant-db',
  'actor',
  'idempotency',
  'images',
]);
const SERVER_PACKAGES = /^(@prisma\/|pg$|pg\/|prisma$|bcrypt$|exceljs$|@aws-sdk\/)/;
const SERVER_ENV = /\b(DATABASE_URL|DIRECT_URL|UPLOADS_DIR|S3_[A-Z_]+)\b/;

function walk(dir) {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return name === 'generated' ? [] : walk(path);
    return /\.tsx?$/.test(name) ? [path] : [];
  });
}

export function hasUseServer(text, fileName = 'file.ts') {
  const source = ts.createSourceFile(fileName, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  return source.statements.some(
    (statement) =>
      ts.isExpressionStatement(statement) && ts.isStringLiteral(statement.expression) && statement.expression.text === 'use server',
  );
}

export function serverImports(text, fileName = 'file.ts') {
  const source = ts.createSourceFile(fileName, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const found = [];
  const check = (specifier) => {
    if (SERVER_PACKAGES.test(specifier)) found.push(specifier);
    const core = /^@pos\/core\/(.+)$/.exec(specifier);
    if (core && SERVER_ONLY_CORE.has(core[1])) found.push(specifier);
  };
  const visit = (node) => {
    if ((ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) && node.moduleSpecifier && ts.isStringLiteral(node.moduleSpecifier)) {
      check(node.moduleSpecifier.text);
    }
    if (ts.isCallExpression(node) && node.expression.kind === ts.SyntaxKind.ImportKeyword) {
      const [first] = node.arguments;
      if (first && ts.isStringLiteral(first)) check(first.text);
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return found;
}

const files = () =>
  walk(SRC)
    .filter((file) => !/\.test\.tsx?$/.test(file))
    .map((file) => ({ rel: relative(SRC, file).split(sep).join('/'), text: readFileSync(file, 'utf8') }));

test('guardián: el detector reconoce un use server y un import de Prisma de servidor', () => {
  assert.equal(hasUseServer(`'use server';\nexport async function a() {}`), true);
  assert.equal(hasUseServer(`"use server"\nexport const a = 1;`), true);
  assert.equal(hasUseServer(`export const a = 'use server';`), false);
  assert.deepEqual(serverImports(`import { prisma } from '@pos/core/db';`), ['@pos/core/db']);
  assert.deepEqual(serverImports(`import { Prisma } from '@pos/core/prisma/client';`), ['@pos/core/prisma/client']);
  assert.deepEqual(serverImports(`import { PrismaClient } from '@prisma/client';`), ['@prisma/client']);
  assert.deepEqual(serverImports(`const x = await import('@pos/core/actor');`), ['@pos/core/actor']);
  assert.deepEqual(serverImports(`import { MembershipRole } from '@pos/core/prisma/browser';`), []);
  assert.deepEqual(serverImports(`import { ActorError } from '@pos/core/actor-error';`), []);
});

test('guardián: la web no tiene ningún use server ni la carpeta de actions', () => {
  assert.equal(existsSync(join(SRC, 'actions')), false, 'src/actions no debe existir: la web habla con la API');
  const offenders = files().filter(({ rel, text }) => hasUseServer(text, rel)).map(({ rel }) => rel);
  assert.deepEqual(offenders, [], 'la web no abre otra puerta a la base: usa @pos/api-client');
});

test('guardián: la web no importa Prisma de servidor ni el acceso a la base del núcleo', () => {
  const offenders = files()
    .map(({ rel, text }) => [rel, serverImports(text, rel)])
    .filter(([, imports]) => imports.length > 0)
    .map(([rel, imports]) => `${rel}: ${imports.join(', ')}`);
  assert.deepEqual(offenders, [], 'de @pos/core la web solo importa tipos, enums y funciones puras');
});

test('guardián: el código de la web no lee variables de la base ni del almacenamiento', () => {
  const offenders = files()
    .filter(({ text }) => SERVER_ENV.test(text))
    .map(({ rel }) => rel);
  assert.deepEqual(offenders, []);
});

test('guardián: la imagen de la web no recibe variables de la base ni del almacenamiento', () => {
  const compose = readFileSync(join(ROOT, '..', 'docker-compose.yml'), 'utf8');
  const client = /^ {2}client:\n([\s\S]*?)(?=^ {2}\S|^\S)/m.exec(compose)?.[1] ?? '';
  assert.notEqual(client, '', 'el servicio client existe en docker-compose.yml');
  assert.doesNotMatch(client, SERVER_ENV);
  assert.doesNotMatch(client, /uploads/);
  const dockerfile = readFileSync(join(ROOT, 'Dockerfile'), 'utf8')
    .split('\n')
    .filter((line) => !line.trimStart().startsWith('#'))
    .join('\n');
  assert.doesNotMatch(dockerfile, /prisma generate|pos-system-server\/prisma|UPLOADS_DIR/);
});

test('guardián: no quedan comprobaciones legadas que reciben la organización o el userId del cliente', () => {
  const offenders = files()
    .filter(({ text }) => /\b(checkAdminRole|checkAdminOrSellerRole|checkOrgId|emptyOrgIdResponse)\b/.test(text))
    .map(({ rel }) => rel);
  assert.deepEqual(offenders, []);
});
