import { fromNodeHeaders } from 'better-auth/node';
import express, { Router, type Request, type Response } from 'express';
import { z } from 'zod';
import {
  chooseConnectionOrganization,
  findAssistantClient,
  listConnectableOrganizations,
} from '@pos/core/assistant';
import type { ApiAuth } from '../auth/auth.js';
import { sendProblem } from '../shared/infra/http/problem.js';
import { CONSENT_PAGE, LOGIN_PAGE, ORGANIZATION_PAGE, WRITE_SCOPE } from './authorization.js';
import { CONNECT_SCRIPT } from './pages-script.js';

/**
 * The pages the API serves to connect an assistant (#332): sign in with the
 * POS account, pick the organization (only with several) and accept or reject
 * the permission. They keep the web's look (spec 7 decides on sharing its
 * cookie) and only talk to the API's own Better Auth: the OAuth parameters
 * travel signed in the query string (`oauth_query`), never trusted otherwise.
 *
 * CSP of helmet: the script is a file of this origin, never inline.
 */
const SCRIPT_PATH = '/api/oauth/connect.js';

const escapeHtml = (value: string) =>
  value.replace(/[&<>"']/g, (char) => `&#${char.charCodeAt(0)};`);

const STYLE = `
  :root { color-scheme: light; --primary: oklch(0.723 0.219 149.579); --primary-foreground: oklch(0.982 0.018 155.826);
    --foreground: oklch(0.141 0.005 285.823); --muted: oklch(0.552 0.016 285.938); --border: oklch(0.92 0.004 286.32);
    --destructive: oklch(0.577 0.245 27.325); --radius: 0.65rem; }
  * { box-sizing: border-box; }
  body { margin: 0; min-height: 100vh; display: grid; place-items: center; background: oklch(0.985 0 0);
    color: var(--foreground); font-family: ui-sans-serif, system-ui, -apple-system, "Segoe UI", Roboto, sans-serif; }
  main { width: min(100% - 2rem, 26rem); background: #fff; border: 1px solid var(--border); border-radius: calc(var(--radius) + 4px);
    padding: 2rem; box-shadow: 0 1px 2px rgb(0 0 0 / 0.05); }
  .brand { font-weight: 600; color: var(--primary); margin: 0 0 1rem; }
  h1 { font-size: 1.25rem; margin: 0 0 0.5rem; }
  p { color: var(--muted); line-height: 1.5; margin: 0 0 1.25rem; }
  label { display: block; font-size: 0.875rem; font-weight: 500; margin: 0 0 0.375rem; }
  input[type=email], input[type=password] { width: 100%; height: 2.5rem; padding: 0 0.75rem; margin: 0 0 1rem; font: inherit;
    border: 1px solid var(--border); border-radius: calc(var(--radius) - 2px); }
  fieldset { border: 0; padding: 0; margin: 0 0 1.25rem; }
  legend { font-size: 0.875rem; font-weight: 500; margin: 0 0 0.5rem; }
  .option { display: flex; gap: 0.75rem; align-items: flex-start; padding: 0.75rem; margin: 0 0 0.5rem; font-weight: 400;
    border: 1px solid var(--border); border-radius: calc(var(--radius) - 2px); cursor: pointer; }
  .option small { display: block; color: var(--muted); }
  .actions { display: flex; gap: 0.5rem; }
  button { flex: 1; height: 2.5rem; font: inherit; font-weight: 500; border-radius: calc(var(--radius) - 2px); cursor: pointer;
    border: 1px solid var(--border); background: #fff; color: var(--foreground); }
  button[type=submit] { background: var(--primary); color: var(--primary-foreground); border-color: transparent; }
  button:disabled { opacity: 0.6; cursor: progress; }
  .error { color: var(--destructive); font-size: 0.875rem; min-height: 1.25rem; margin: 0.75rem 0 0; }
  .origin { display: grid; grid-template-columns: auto 1fr; gap: 0.25rem 0.75rem; font-size: 0.875rem; margin: 0 0 1.25rem; }
  .origin dt { color: var(--muted); }
  .origin dd { margin: 0; font-weight: 600; overflow-wrap: anywhere; }
  .warning { color: var(--destructive); border: 1px solid var(--destructive); border-radius: calc(var(--radius) - 2px);
    padding: 0.75rem; }
`;

/** Host of an absolute https or http URL, or null. */
function hostOf(value: string): string | null {
  if (!URL.canParse(value)) return null;
  const url = new URL(value);
  return url.protocol === 'https:' || url.protocol === 'http:' ? url.host : null;
}

function page(title: string, body: string): string {
  return `<!doctype html>
<html lang="es">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="referrer" content="no-referrer">
<title>${escapeHtml(title)} · POS Ágil</title>
<style>${STYLE}</style>
<script src="${SCRIPT_PATH}" defer></script>
</head>
<body>
<main>
<p class="brand">POS Ágil</p>
${body}
<p class="error" role="alert" data-error></p>
</main>
</body>
</html>`;
}

const sendPage = (res: Response, status: number, html: string) => {
  // Never cached: it carries a signed, short-lived authorization request.
  res.status(status).set('cache-control', 'no-store').type('html').send(html);
};

const notice = (res: Response, status: number, title: string, text: string) =>
  sendPage(res, status, page(title, `<h1>${escapeHtml(title)}</h1><p>${escapeHtml(text)}</p>`));

const EXPIRED = 'El enlace venció o no es válido. Vuelve a conectar el asistente desde su aplicación.';

/** The signed authorization request the page received; the script sends it back. */
const hasSignedQuery = (req: Request) => typeof req.query.sig === 'string' && typeof req.query.client_id === 'string';

const loginPage = () =>
  page(
    'Iniciar sesión',
    `<h1>Inicia sesión para conectar tu asistente</h1>
<p>Usa tu correo y contraseña de POS Ágil. Tu contraseña no se comparte con el asistente.</p>
<form data-step="login">
<label for="email">Correo</label>
<input id="email" name="email" type="email" autocomplete="email" required>
<label for="password">Contraseña</label>
<input id="password" name="password" type="password" autocomplete="current-password" required>
<div class="actions"><button type="submit">Iniciar sesión</button></div>
</form>`,
  );

export function createConnectPages(auth: ApiAuth): Router {
  const router = Router();

  const sessionOf = (req: Request) => auth.api.getSession({ headers: fromNodeHeaders(req.headers) });

  router.get(SCRIPT_PATH, (_req, res) => {
    res.set('cache-control', 'no-cache').type('application/javascript').send(CONNECT_SCRIPT);
  });

  router.get(LOGIN_PAGE, (req, res) => {
    if (!hasSignedQuery(req)) return notice(res, 400, 'Enlace no válido', EXPIRED);
    return sendPage(res, 200, loginPage());
  });

  router.get(ORGANIZATION_PAGE, async (req, res) => {
    if (!hasSignedQuery(req)) return notice(res, 400, 'Enlace no válido', EXPIRED);
    const session = await sessionOf(req);
    if (!session) return notice(res, 401, 'Sesión vencida', EXPIRED);
    const organizations = await listConnectableOrganizations(session.user.id);
    if (organizations.length === 0) {
      return notice(res, 403, 'Sin organización', 'Tu cuenta no tiene una organización activa a la que conectar un asistente.');
    }
    const options = organizations
      .map(
        (organization, index) => `<label class="option"><input type="radio" name="organizationId" value="${escapeHtml(organization.id)}"${index === 0 ? ' checked' : ''}>
<span>${escapeHtml(organization.name)}<small>${organization.role === 'OWNER' ? 'Propietario' : 'Administrador'}</small></span></label>`,
      )
      .join('\n');
    return sendPage(
      res,
      200,
      page(
        'Elige la organización',
        `<h1>¿A qué organización conectas el asistente?</h1>
<p>El asistente solo verá y operará la organización que elijas. Para otra, conéctalo de nuevo.</p>
<form data-step="organization"><fieldset><legend>Organización</legend>${options}</fieldset>
<div class="actions"><button type="submit">Continuar</button></div></form>`,
      ),
    );
  });

  router.post(ORGANIZATION_PAGE, express.json({ limit: '1kb' }), async (req, res) => {
    const parsed = z.object({ organizationId: z.uuid() }).safeParse(req.body);
    const session = await sessionOf(req);
    if (!session) return sendProblem(res, 401, 'Inicia sesión de nuevo');
    if (!parsed.success) return sendProblem(res, 422, 'Elige una organización');
    const chosen = await chooseConnectionOrganization({
      sessionId: session.session.id,
      userId: session.user.id,
      organizationId: parsed.data.organizationId,
    });
    if (!chosen) return sendProblem(res, 403, 'No tienes acceso a esa organización');
    return res.json({ organizationId: parsed.data.organizationId });
  });

  router.get(CONSENT_PAGE, async (req, res) => {
    if (!hasSignedQuery(req)) return notice(res, 400, 'Enlace no válido', EXPIRED);
    const session = await sessionOf(req);
    if (!session) return notice(res, 401, 'Sesión vencida', EXPIRED);
    const [client, organizations] = await Promise.all([
      findAssistantClient(String(req.query.client_id)),
      listConnectableOrganizations(session.user.id),
    ]);
    const organization = organizations.find((candidate) => candidate.id === session.session.activeOrganizationId);
    if (!client || !organization) return notice(res, 400, 'Enlace no válido', EXPIRED);

    // The name is whatever the client's metadata document says: the domains are what identify it.
    const clientHost = hostOf(client.clientId);
    const redirectHost = hostOf(String(req.query.redirect_uri ?? ''));
    if (!clientHost || !redirectHost) return notice(res, 400, 'Enlace no válido', EXPIRED);
    const assistant = client.name ?? clientHost;
    const otherDomain =
      redirectHost === clientHost
        ? ''
        : `<p class="warning">Atención: el asistente se identifica con <strong>${escapeHtml(clientHost)}</strong>, pero te devolverá a <strong>${escapeHtml(redirectHost)}</strong>, otro dominio. Rechaza si no lo reconoces.</p>`;
    const canOperate = String(req.query.scope ?? '').split(' ').includes(WRITE_SCOPE);
    const operate = canOperate
      ? `<label class="option"><input type="radio" name="access" value="operate" checked>
<span>Operar<small>Consultar y además vender, abonar, abrir turno y registrar ingresos y retiros. Siempre te muestra un resumen antes de registrar.</small></span></label>`
      : '';
    return sendPage(
      res,
      200,
      page(
        'Permiso del asistente',
        `<h1>${escapeHtml(assistant)} quiere acceder a POS Ágil</h1>
<dl class="origin"><dt>Asistente</dt><dd data-client-host>${escapeHtml(clientHost)}</dd>
<dt>Al terminar vuelves a</dt><dd data-redirect-host>${escapeHtml(redirectHost)}</dd></dl>
${otherDomain}
<p>Conectado a <strong>${escapeHtml(organization.name)}</strong> como ${escapeHtml(session.user.email)}.
El asistente nunca podrá más que lo que tu rol permite${organization.role === 'ADMIN' ? ', y solo en tu tienda' : ''}.</p>
<form data-step="consent"><fieldset><legend>¿Qué podrá hacer?</legend>
<label class="option"><input type="radio" name="access" value="read"${canOperate ? '' : ' checked'}>
<span>Consultar<small>Ver productos, clientes, ventas y turnos. No registra nada.</small></span></label>
${operate}
</fieldset>
<div class="actions"><button type="button" data-reject>Rechazar</button><button type="submit">Aceptar</button></div></form>`,
      ),
    );
  });

  return router;
}
