import type { RequestHandler } from 'express';

/**
 * Better Auth limits sign-in attempts by `x-real-ip`, which any client can send.
 * It is overwritten with the IP Express resolved through `trust proxy`, so the
 * API does not depend on the proxy cleaning that header.
 */
export const forwardClientIp: RequestHandler = (req, _res, next) => {
  if (req.ip) req.headers['x-real-ip'] = req.ip;
  else delete req.headers['x-real-ip'];
  next();
};
