import type { RequestHandler } from 'express';

export const forwardClientIp: RequestHandler = (req, _res, next) => {
  if (req.ip) req.headers['x-real-ip'] = req.ip;
  else delete req.headers['x-real-ip'];
  next();
};
