import { createServer, request, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import {
  Client,
  StreamableHTTPClientTransport,
  UnauthorizedError,
  type OAuthClientMetadata,
  type OAuthClientProvider,
  type StoredOAuthClientInformation,
  type StoredOAuthTokens,
} from '@modelcontextprotocol/client';
import type { Express } from 'express';
import { z } from 'zod';
import { defineTool, type AnyAssistantTool } from '../assistant/tool.js';
import { nextIp, PASSWORD } from './fixtures.js';

/**
 * The assistant side of the `*.db.test.ts` of the MCP (#332): the API on a real
 * port (the official MCP client speaks HTTP), a Client ID Metadata Document
 * served from memory and a browser that signs in and consents like a person.
 */

/** The `client_id` of the test assistant: the URL of its metadata document. */
export const ASSISTANT_CLIENT_ID = 'https://assistant.example.com/oauth/client-metadata.json';
export const ASSISTANT_REDIRECT_URI = 'https://assistant.example.com/oauth/callback';
export const ASSISTANT_NAME = 'Asistente de prueba';

const METADATA_DOCUMENT = {
  client_id: ASSISTANT_CLIENT_ID,
  client_name: ASSISTANT_NAME,
  redirect_uris: [ASSISTANT_REDIRECT_URI],
  grant_types: ['authorization_code', 'refresh_token'],
  response_types: ['code'],
  token_endpoint_auth_method: 'none',
};

/**
 * A client whose document names a well-known assistant but sends the person
 * back to another domain: what a phishing client looks like.
 */
export const OTHER_DOMAIN_CLIENT_ID = 'https://assistant.example.com/oauth/other-domain.json';
export const OTHER_DOMAIN_REDIRECT_URI = 'https://otro.example.net/callback';

/** Another assistant of the same person: another connection (#334). */
export const SECOND_ASSISTANT_CLIENT_ID = 'https://assistant.example.com/oauth/second-client.json';
export const SECOND_ASSISTANT_NAME = 'Otro asistente de prueba';

const DOCUMENTS: Record<string, unknown> = {
  [ASSISTANT_CLIENT_ID]: METADATA_DOCUMENT,
  [SECOND_ASSISTANT_CLIENT_ID]: { ...METADATA_DOCUMENT, client_id: SECOND_ASSISTANT_CLIENT_ID, client_name: SECOND_ASSISTANT_NAME },
  [OTHER_DOMAIN_CLIENT_ID]: {
    ...METADATA_DOCUMENT,
    client_id: OTHER_DOMAIN_CLIENT_ID,
    client_name: 'Claude',
    redirect_uris: [OTHER_DOMAIN_REDIRECT_URI],
  },
};

/**
 * Stands in for the network: the metadata documents of the test clients, and
 * nothing else. Records every URL the API asked for.
 */
export function fakeMetadataTransport() {
  const requested: string[] = [];
  const fetchClientMetadata = async (input: string | URL | Request) => {
    const url = input instanceof Request ? input.url : String(input);
    requested.push(url);
    const document = DOCUMENTS[url];
    if (!document) return new Response('not found', { status: 404 });
    return new Response(JSON.stringify(document), {
      status: 200,
      headers: { 'content-type': 'application/json', 'cache-control': 'max-age=60' },
    });
  };
  return { fetchClientMetadata, requested };
}

/** A server listening before the app exists: the app needs its own public URL. */
export async function listenFirst(): Promise<{ url: string; server: Server; serve: (app: Express) => void; close: () => Promise<void> }> {
  const server = createServer();
  server.listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  const { port } = server.address() as AddressInfo;
  return {
    url: `http://127.0.0.1:${port}`,
    server,
    serve: (app) => server.on('request', app),
    close: () =>
      new Promise((resolve) => {
        server.closeAllConnections();
        server.close(() => resolve());
      }),
  };
}

/** The OAuth state the assistant keeps between calls, in memory. */
export class TestAssistantProvider implements OAuthClientProvider {
  authorizationUrl: URL | null = null;

  constructor(readonly clientMetadataUrl: string = ASSISTANT_CLIENT_ID) {}
  private stored: { client?: StoredOAuthClientInformation; tokens?: StoredOAuthTokens; verifier?: string } = {};

  get redirectUrl() {
    return ASSISTANT_REDIRECT_URI;
  }

  get clientMetadata(): OAuthClientMetadata {
    return {
      client_name: ASSISTANT_NAME,
      redirect_uris: [ASSISTANT_REDIRECT_URI],
      grant_types: ['authorization_code', 'refresh_token'],
      response_types: ['code'],
      token_endpoint_auth_method: 'none',
    };
  }

  clientInformation() {
    return this.stored.client;
  }
  saveClientInformation(client: StoredOAuthClientInformation) {
    this.stored.client = client;
  }
  tokens() {
    return this.stored.tokens;
  }
  saveTokens(tokens: StoredOAuthTokens) {
    this.stored.tokens = tokens;
  }
  redirectToAuthorization(url: URL) {
    this.authorizationUrl = url;
  }
  saveCodeVerifier(verifier: string) {
    this.stored.verifier = verifier;
  }
  codeVerifier() {
    if (!this.stored.verifier) throw new Error('sin code_verifier');
    return this.stored.verifier;
  }
}

/** What the person does in the browser between the redirect and the callback. */
export interface Choices {
  email: string;
  /** Organization to pick when the person has several. */
  organizationId?: string;
  /** `true` = Operar, `false` = Consultar. */
  operate?: boolean;
  /** Rejects the permission instead of accepting it. */
  reject?: boolean;
}

/** The pages visited, so a test can look at what the person saw. */
export interface BrowserTrail {
  pages: { path: string; html: string }[];
  /** Where the browser ended: the assistant's callback with `code` or `error`. */
  callback: URL;
}

/**
 * A minimal browser: follows the redirects of `/oauth2/authorize`, signs in on
 * the login page, picks the organization and answers the consent with the same
 * requests the pages' script sends, keeping the cookie of the API.
 */
export async function authorizeInBrowser(apiUrl: string, start: URL, choices: Choices): Promise<BrowserTrail> {
  let cookie = '';
  const pages: BrowserTrail['pages'] = [];
  // Better Auth limits sign-ins per IP: each walk is its own browser.
  const ip = nextIp();
  const keepCookies = (setCookies: string[]) => {
    const set = setCookies.map((value) => value.split(';')[0]);
    if (set.length > 0) cookie = [cookie, ...set].filter(Boolean).join('; ');
  };
  const keepCookie = (res: Response) => keepCookies(res.headers.getSetCookie());
  const send = async (path: string, body: unknown) => {
    const res = await fetch(new URL(path, apiUrl), {
      method: 'POST',
      headers: { 'content-type': 'application/json', origin: apiUrl, cookie, 'x-forwarded-for': ip },
      body: JSON.stringify(body),
    });
    keepCookie(res);
    const json = (await res.json()) as { url?: string; message?: string };
    if (!res.ok) throw new Error(`${path} ${res.status}: ${JSON.stringify(json)}`);
    return json;
  };
  const post = async (path: string, body: unknown) => {
    const { url } = await send(path, body);
    if (!url) throw new Error(`${path} sin url`);
    return new URL(url, apiUrl);
  };

  let next = start;
  for (let step = 0; step < 10; step += 1) {
    // Leaving the API is the redirect back to the client: the walk ends there.
    if (next.origin !== new URL(apiUrl).origin) return { pages, callback: next };
    const res = await navigate(next, cookie);
    keepCookies(res.setCookies);
    if (res.status >= 300 && res.status < 400 && res.location) {
      next = new URL(res.location, next);
      continue;
    }
    const html = res.body;
    if (res.status !== 200) throw new Error(`${next.pathname} ${res.status}: ${html.slice(0, 300)}`);
    pages.push({ path: next.pathname, html });
    const oauthQuery = next.search.slice(1);
    if (next.pathname.endsWith('/login')) {
      next = await post('/api/auth/sign-in/email', { email: choices.email, password: PASSWORD, oauth_query: oauthQuery });
    } else if (next.pathname.endsWith('/organization')) {
      if (!choices.organizationId) throw new Error('la página pidió elegir organización');
      await send('/api/oauth/organization', { organizationId: choices.organizationId });
      next = await post('/api/auth/oauth2/continue', { postLogin: true, oauth_query: oauthQuery });
    } else if (next.pathname.endsWith('/consent')) {
      const requested = (new URLSearchParams(oauthQuery).get('scope') ?? '').split(' ').filter(Boolean);
      // Consultar, like the page's script: every requested scope but the one that writes.
      const readOnly = choices.operate === false ? requested.filter((scope) => scope !== 'pos:write') : null;
      next = await post('/api/auth/oauth2/consent', {
        accept: !choices.reject,
        ...(readOnly ? { scope: readOnly.join(' ') } : {}),
        oauth_query: oauthQuery,
      });
    } else {
      throw new Error(`página inesperada: ${next.pathname} ${html.slice(0, 300)}`);
    }
  }
  throw new Error('demasiadas redirecciones');
}

interface Navigation {
  status: number;
  location: string | null;
  setCookies: string[];
  body: string;
}

/**
 * A browser navigation. Node's fetch always sends `sec-fetch-mode: cors`, and
 * the authorization server answers a script's fetch with JSON instead of
 * redirecting; the API only sees http, so node:http stands in for the browser.
 */
export function navigate(url: URL, cookie = ''): Promise<Navigation> {
  return new Promise((resolve, reject) => {
    const req = request(
      url,
      { headers: { cookie, accept: 'text/html', 'sec-fetch-mode': 'navigate' } },
      (res) => {
        let body = '';
        res.setEncoding('utf8');
        res.on('data', (chunk: string) => {
          body += chunk;
        });
        res.on('end', () =>
          resolve({
            status: res.statusCode ?? 0,
            location: res.headers.location ?? null,
            setCookies: res.headers['set-cookie'] ?? [],
            body,
          }),
        );
      },
    );
    req.on('error', reject);
    req.end();
  });
}

/** The revision of the MCP specification the server speaks (`legacy: 'reject'`). */
const MCP_PROTOCOL_VERSION = '2026-07-28';

/** The official client on that revision. */
export const assistantClient = () =>
  new Client({ name: 'prueba', version: '1.0.0' }, { versionNegotiation: { mode: { pin: MCP_PROTOCOL_VERSION } } });

/**
 * Connects the official MCP client: the first attempt answers 401, the person
 * authorizes in the browser and the client exchanges the code (PKCE).
 */
export async function connectAssistant(
  apiUrl: string,
  { connect = true, clientId, ...choices }: Choices & { connect?: boolean; clientId?: string },
) {
  const provider = new TestAssistantProvider(clientId);
  const mcpUrl = new URL('/mcp', apiUrl);
  const firstTry = assistantClient();
  const transport = new StreamableHTTPClientTransport(mcpUrl, { authProvider: provider });
  const unauthorized = await firstTry.connect(transport).then(
    () => null,
    (error: unknown) => error,
  );
  if (!(unauthorized instanceof UnauthorizedError) || !provider.authorizationUrl) {
    throw new Error(`se esperaba UnauthorizedError: ${String(unauthorized)}`);
  }
  const trail = await authorizeInBrowser(apiUrl, provider.authorizationUrl, choices);
  const code = trail.callback.searchParams.get('code');
  if (!code) return { provider, trail, client: null };
  await transport.finishAuth(trail.callback.searchParams);
  // Only the tokens: the caller makes its own requests (and counts them).
  if (!connect) return { provider, trail, client: null };
  const client = assistantClient();
  await client.connect(new StreamableHTTPClientTransport(mcpUrl, { authProvider: provider }));
  return { provider, trail, client };
}

/**
 * A tool that writes, only for the tests of the scopes (#332): whatever it
 * does, Consultar must stop it.
 */
export const writeProbeTool = defineTool({
  name: 'probar_escritura',
  title: 'Probar escritura',
  description: 'Solo para pruebas.',
  access: 'write',
  input: z.object({}),
  output: z.object({ written: z.boolean() }),
  run: async () => ({ text: 'Escrito', data: { written: true } }),
}) as unknown as AnyAssistantTool;
