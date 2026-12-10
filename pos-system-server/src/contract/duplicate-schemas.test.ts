import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { buildOpenApi } from './openapi.js';
import { defineRoute } from './route.js';
import { component } from './schemas.js';

const route = (path: `/${string}`, schema: z.ZodType) =>
  defineRoute({
    method: 'get',
    path,
    operationId: path.slice(1),
    tag: 'Estado',
    summary: path,
    access: 'public',
    responses: { 200: { description: 'ok', schema } },
  }).handle(async () => ({ status: 200, body: {} }));

describe('nombres de esquema repetidos en el contrato', () => {
  it('falla si dos rutas registran esquemas distintos con el mismo nombre, y nombra el esquema y las rutas', () => {
    const routes = [
      route('/uno', component('Repetido', z.object({ id: z.string() }))),
      route('/dos', component('Repetido', z.object({ id: z.number() }))),
    ];

    expect(() => buildOpenApi(routes)).toThrow(
      'El esquema "Repetido" tiene definiciones distintas en GET /api/v1/uno y GET /api/v1/dos',
    );
  });

  it('admite la misma definición registrada dos veces', () => {
    const define = () => component('Igual', z.object({ id: z.string().describe('Identificador') }));

    const contract = buildOpenApi([route('/uno', define()), route('/dos', define())]);

    expect(contract.components.schemas.Igual).toMatchObject({ properties: { id: { type: 'string' } } });
  });

  it('compara también los esquemas anidados dentro de otros', () => {
    const first = component('Anidado', z.object({ id: z.string() }));
    const second = component('Anidado', z.object({ id: z.string(), name: z.string() }));
    const routes = [
      route('/uno', component('ListaUno', z.object({ data: z.array(first) }))),
      route('/dos', component('ListaDos', z.object({ data: z.array(second) }))),
    ];

    expect(() => buildOpenApi(routes)).toThrow(
      'El esquema "Anidado" tiene definiciones distintas en GET /api/v1/uno y GET /api/v1/dos',
    );
  });

  it('distingue dos definiciones que solo cambian en el esquema que referencian', () => {
    const wrap = (child: string) => component('Envoltura', z.object({ item: component(child, z.object({ id: z.string() })) }));

    expect(() => buildOpenApi([route('/uno', wrap('HijoUno')), route('/dos', wrap('HijoDos'))])).toThrow(
      'El esquema "Envoltura"',
    );
  });

  it('protege también los nombres que usan las rutas de /api/auth', () => {
    const routes = [route('/uno', component('AuthError', z.object({ reason: z.string() })))];

    expect(() => buildOpenApi(routes)).toThrow(
      'El esquema "AuthError" tiene definiciones distintas en POST /api/auth/sign-in/email y GET /api/v1/uno',
    );
  });
});
