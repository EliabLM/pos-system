import { z } from 'zod';
import { jsonContent, problemContent, SESSION_SECURITY, type OpenApiDocument } from './openapi.js';
import { component } from './schemas.js';

// Better Auth serves these routes itself. This describes the part a consumer
// uses; `me.db.test.ts` checks its answers against it.

const signInRequest = component('SignInRequest', z.object({ email: z.string(), password: z.string() }));

const signInResponse = component(
  'SignInResponse',
  z.object({
    token: z.string(),
    user: z.object({ id: z.string(), name: z.string(), email: z.string() }),
  }),
);

const signOutResponse = component('SignOutResponse', z.object({ success: z.boolean() }));

const authError = component(
  'AuthError',
  z.object({ message: z.string(), code: z.string().optional() }),
  'Error de las rutas de /api/auth (formato de Better Auth)',
);

const failure = (description: string) => ({ description, content: jsonContent(authError) });

/** Better Auth limits sign-in attempts and the API limits every request. */
const rateLimited = () => ({
  description: 'Demasiados intentos',
  content: { ...jsonContent(authError), ...problemContent() },
});

export const authPaths = (): OpenApiDocument['paths'] => ({
  '/api/auth/sign-in/email': {
    post: {
      operationId: 'signInWithEmail',
      tags: ['Autenticación'],
      summary: 'Iniciar sesión con correo y contraseña',
      description:
        'Responde la cookie de sesión en `Set-Cookie`. La app móvil usa `@better-auth/expo`, que la guarda y envía su esquema en `expo-origin`.',
      security: [],
      requestBody: { required: true, content: jsonContent(signInRequest) },
      responses: {
        200: { description: 'Sesión iniciada', content: jsonContent(signInResponse) },
        400: failure('Faltan datos o el correo no es válido'),
        401: failure('Correo o contraseña incorrectos'),
        403: failure('Origen no permitido'),
        429: rateLimited(),
      },
    },
  },
  '/api/auth/sign-out': {
    post: {
      operationId: 'signOut',
      tags: ['Autenticación'],
      summary: 'Cerrar la sesión',
      security: SESSION_SECURITY,
      responses: {
        200: { description: 'La sesión quedó revocada', content: jsonContent(signOutResponse) },
        403: failure('Origen no permitido'),
        429: rateLimited(),
      },
    },
  },
});
