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

export const OTHER_DOMAIN_CLIENT_ID = 'https://assistant.example.com/oauth/other-domain.json';
export const OTHER_DOMAIN_REDIRECT_URI = 'https://otro.example.net/callback';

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

export interface Choices {
  email: string;
  organizationId?: string;
  operate?: boolean;
  reject?: boolean;
}

export interface BrowserTrail {
  pages: { path: string; html: string }[];
  callback: URL;
}

export async function authorizeInBrowser(apiUrl: string, start: URL, choices: Choices): Promise<BrowserTrail> {
  let cookie = '';
  const pages: BrowserTrail['pages'] = [];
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

const MCP_PROTOCOL_VERSION = '2026-07-28';

export const assistantClient = () =>
  new Client({ name: 'prueba', version: '1.0.0' }, { versionNegotiation: { mode: { pin: MCP_PROTOCOL_VERSION } } });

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
  if (!connect) return { provider, trail, client: null };
  const client = assistantClient();
  await client.connect(new StreamableHTTPClientTransport(mcpUrl, { authProvider: provider }));
  return { provider, trail, client };
}

export function cursorIn(text: string): string {
  const cursor = /^Cursor: (\S+)$/m.exec(text)?.[1];
  if (!cursor) throw new Error(`el texto no trae el cursor: ${text}`);
  return cursor;
}

export function idIn(text: string, named: string): string {
  const line = text.split('\n').find((row) => row.includes(named));
  const id = line && /Id: ([0-9a-f-]{36})/.exec(line)?.[1];
  if (!id) throw new Error(`el texto no trae el id de «${named}»: ${text}`);
  return id;
}

export const writeProbeTool = defineTool({
  name: 'probar_escritura',
  title: 'Probar escritura',
  description: 'Solo para pruebas.',
  access: 'write',
  input: z.object({}),
  output: z.object({ written: z.boolean() }),
  run: async () => ({ text: 'Escrito', data: { written: true } }),
}) as unknown as AnyAssistantTool;
