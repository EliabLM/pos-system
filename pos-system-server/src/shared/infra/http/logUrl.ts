const SECRET_SEGMENT = /^(\/api\/v1\/invitations\/)[^/?#]+/i;

interface LoggedRequest {
  url?: string;
  params?: unknown;
  query?: unknown;
}

const SECRET_QUERY = /([?&]token=)[^&#]*/gi;

const withoutToken = (query: unknown) =>
  typeof query === 'object' && query !== null && 'token' in query ? { ...query, token: '[oculto]' } : query;

export function hideUrlSecrets<Req extends LoggedRequest>(req: Req): Req {
  if (!req.url) return req;
  const url = req.url.replace(SECRET_QUERY, '$1[oculto]');
  const hidden = url === req.url ? req : { ...req, url, query: withoutToken(req.query) };
  if (!SECRET_SEGMENT.test(url)) return hidden;
  return { ...hidden, url: url.replace(SECRET_SEGMENT, '$1[oculto]'), params: {} };
}
