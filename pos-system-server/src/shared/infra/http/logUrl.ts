/** Paths whose next segment is a secret: the id of an invitation is its link (#356). */
const SECRET_SEGMENT = /^(\/api\/v1\/invitations\/)[^/?#]+/i;

interface LoggedRequest {
  url?: string;
  params?: unknown;
}

/** The request as the logs keep it, without the secrets of its URL. */
export function hideUrlSecrets<Req extends LoggedRequest>(req: Req): Req {
  if (!req.url || !SECRET_SEGMENT.test(req.url)) return req;
  return { ...req, url: req.url.replace(SECRET_SEGMENT, '$1[oculto]'), params: {} };
}
