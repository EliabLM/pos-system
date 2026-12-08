import { createHash } from 'node:crypto';
import type { RequestHandler } from 'express';
import helmet from 'helmet';

// Scalar is loaded from its CDN instead of shipping 4.7 MB in the server image.
// Updating it means changing the version and its hash together:
//   curl -sL <SCALAR_SCRIPT> | openssl dgst -sha384 -binary | openssl base64 -A
const SCALAR_SCRIPT = 'https://cdn.jsdelivr.net/npm/@scalar/api-reference@1.87.1/dist/browser/standalone.js';
const SCALAR_INTEGRITY = 'sha384-YfnkC9iq1snsT68j3AW/rvMG5aX/CARjtg3Tou/l5rhf1PlV3S0vObPxeocU4ksK';

const START = `Scalar.createApiReference('#docs', ${JSON.stringify({
  url: '/api/v1/openapi.json',
  telemetry: false,
  showDeveloperTools: 'never',
  agent: { disabled: true },
})});`;

const PAGE = `<!doctype html>
<html lang="es">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>API de POS Ágil</title>
  </head>
  <body>
    <div id="docs"></div>
    <script src="${SCALAR_SCRIPT}" integrity="${SCALAR_INTEGRITY}" crossorigin="anonymous"></script>
    <script>${START}</script>
  </body>
</html>
`;

/** Only this page runs a script from outside, and it can only call this API. */
const policy = helmet.contentSecurityPolicy({
  useDefaults: false,
  directives: {
    defaultSrc: ["'self'"],
    scriptSrc: [SCALAR_SCRIPT, `'sha256-${createHash('sha256').update(START).digest('base64')}'`],
    scriptSrcAttr: ["'none'"],
    styleSrc: ["'self'", "'unsafe-inline'"],
    imgSrc: ["'self'", 'data:'],
    fontSrc: ["'self'", 'data:'],
    connectSrc: ["'self'"],
    objectSrc: ["'none'"],
    baseUri: ["'none'"],
    formAction: ["'none'"],
    frameAncestors: ["'none'"],
  },
});

export const docsPage: RequestHandler[] = [
  policy,
  (_req, res) => {
    res.type('html').send(PAGE);
  },
];
