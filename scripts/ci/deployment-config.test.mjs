// Guardas de configuración del despliegue (#25): el pipeline publica las
// imágenes ARM64 en GHCR desde GitHub Actions, el despliegue en Coolify es
// manual y el repo no guarda secretos ni restos de Vercel/Supabase.
//
// No necesita instalar dependencias: se ejecuta con `node --test` en el
// primer paso de pr-ci.yml para que un cambio en estos archivos falle pronto.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../..', import.meta.url));
const workflowPath = join(root, '.github/workflows/build-push.yml');

function read(relativePath) {
  return readFileSync(join(root, relativePath), 'utf8');
}

function walk(relativeDir, extensions) {
  const dir = join(root, relativeDir);
  return readdirSync(dir).flatMap((entry) => {
    const relativePath = join(relativeDir, entry);
    const absolutePath = join(root, relativePath);
    if (statSync(absolutePath).isDirectory()) return walk(relativePath, extensions);
    return extensions.some((extension) => entry.endsWith(extension)) ? [relativePath] : [];
  });
}

test('el workflow publica las imágenes linux/arm64 en GHCR con SHA y latest', () => {
  assert.ok(existsSync(workflowPath), 'falta .github/workflows/build-push.yml');
  const workflow = readFileSync(workflowPath, 'utf8');

  assert.match(workflow, /push:\s*\n\s*branches:\s*\[\s*main\s*\]/, 'solo debe publicar al fusionar en main');
  assert.doesNotMatch(workflow, /pull_request:/, 'el pipeline de publicación no debe correr en PR');
  assert.match(workflow, /packages:\s*write/, 'necesita permiso para publicar paquetes');
  assert.match(workflow, /platforms:\s*linux\/arm64/);
  assert.match(workflow, /ghcr\.io/);
  assert.ok(
    workflow.includes('${{ github.sha }}') && workflow.includes(':latest'),
    'las imágenes deben llevar tag por SHA y latest',
  );
  assert.match(
    workflow,
    /password:\s*\$\{\{\s*secrets\.GITHUB_TOKEN\s*\}\}/,
    'el push a GHCR usa GITHUB_TOKEN, no un PAT propio',
  );
});

test('el despliegue en Coolify es manual, aprobado y sin secretos en el repo', () => {
  const workflow = readFileSync(workflowPath, 'utf8');

  assert.match(workflow, /workflow_dispatch:/, 'el despliegue se pide a mano');
  assert.match(workflow, /environment:[\s\S]{0,80}name:\s*production/, 'el job de despliegue usa el environment production (aprobación)');
  assert.match(workflow, /secrets\.COOLIFY_WEBHOOK/);
  assert.match(workflow, /secrets\.COOLIFY_TOKEN/);
  assert.match(
    workflow,
    /github\.event_name\s*==\s*'workflow_dispatch'/,
    'un push normal solo publica; el despliegue no debe dispararse solo',
  );
  assert.doesNotMatch(workflow, /https?:\/\/[^\s"']*coolify/i, 'el webhook de Coolify es un secreto, no una URL literal');
});

test('no quedan artefactos de Vercel ni scripts de despliegue manual', () => {
  for (const path of [
    'pos-system-client/vercel.json',
    'pos-system-client/.vercelignore',
    'pos-system-client/deploy.sh',
    'pos-system-client/scripts/deploy-fix-ssl.sh',
    'pos-system-client/scripts/quick-restart-pm2.sh',
    'docs/deployment/deploy-vercel-monorepo.md',
    'docs/deployment/PM2_DEPLOYMENT_GUIDE.md',
    'docs/deployment/SELF-HOST.MD',
    'docs/deployment/ssl-troubleshooting-nginx-cloudflare-oracle.md',
    'docs/deployment/fix-database-ssl-production.md',
    'docs/deployment/DATABASE_REMOTE_ACCESS.md',
    'docs/deployment/ROUTER_REDIRECT_FIX.md',
  ]) {
    assert.equal(existsSync(join(root, path)), false, `debe eliminarse ${path}`);
  }
});

test('docker-compose.yml es solo local y Postgres escucha únicamente en loopback', () => {
  const compose = read('docker-compose.yml');
  assert.match(compose, /solo local|LOCALES/i, 'la cabecera debe avisar de que es solo para local');
  assert.match(compose, /"127\.0\.0\.1:5432:5432"/, 'Postgres no debe publicarse en todas las interfaces');
  assert.equal(existsSync(join(root, 'docker-compose.prod.yml')), false, 'producción no usa compose');
});

test('los documentos de despliegue vigentes no mencionan Vercel ni Supabase', () => {
  const offenders = walk('docs/deployment', ['.md', '.MD'])
    .filter((path) => /vercel|supabase/i.test(read(path)));
  assert.deepEqual(offenders, [], `referencias obsoletas en: ${offenders.join(', ')}`);
});

test('el cliente Prisma no compila el engine de RHEL heredado de Vercel', () => {
  const schema = read('pos-system-server/prisma/schema.prisma');
  assert.doesNotMatch(schema, /rhel/, 'rhel-openssl-3.0.x solo servía al deploy de Vercel');
  assert.match(schema, /provider\s*=\s*"prisma-client"\n/, 'el generador de Prisma 7 no compila engines');
  assert.doesNotMatch(schema, /binaryTargets/);
});
