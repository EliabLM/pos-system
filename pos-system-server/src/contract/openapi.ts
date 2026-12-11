import { isDeepStrictEqual } from 'node:util';
import { z } from 'zod';
import { API_COOKIE_PREFIX } from '../auth/auth.js';
import { PROBLEM_TITLES, type ProblemStatus } from '../shared/infra/http/problem.js';
import { assistantDescription } from './assistant.js';
import { authPaths } from './auth.js';
import type { ApiRoute, HttpMethod, UploadSpec } from './route.js';
import { components, pageQuerySchema, problemSchema } from './schemas.js';

export type JsonSchema = Record<string, unknown>;

export type Content = Record<string, { schema: JsonSchema }>;

export interface Operation {
  operationId: string;
  tags: string[];
  summary: string;
  description?: string;
  security: Record<string, string[]>[];
  parameters?: ({ $ref: string } | JsonSchema)[];
  requestBody?: { required: true; content: Content };
  responses: Record<string, { description: string; content?: Content }>;
}

export interface OpenApiDocument {
  openapi: '3.1.0';
  info: { title: string; version: string; description: string };
  servers: { url: string }[];
  tags: { name: string; description: string }[];
  paths: Record<string, Partial<Record<HttpMethod, Operation>>>;
  components: {
    schemas: Record<string, JsonSchema>;
    parameters: Record<string, JsonSchema>;
    securitySchemes: Record<string, JsonSchema>;
  };
}

export const SESSION_SECURITY = [{ sessionCookie: [] }];

/** The schema behind each reference `ref()` hands out. */
const referenced = new WeakMap<JsonSchema, z.ZodType>();

export function ref(schema: z.ZodType): JsonSchema {
  const meta = components.get(schema);
  if (!meta) throw new Error('El contrato solo admite esquemas registrados con component()');
  const reference = { $ref: `#/components/schemas/${meta.id}` };
  referenced.set(reference, schema);
  return reference;
}

export const jsonContent = (schema: z.ZodType): Content => ({ 'application/json': { schema: ref(schema) } });

export const problemContent = (): Content => ({ 'application/problem+json': { schema: ref(problemSchema) } });

function schemaComponents(): Record<string, JsonSchema> {
  const { schemas } = z.toJSONSchema(components, {
    uri: (id) => `#/components/schemas/${id}`,
    override: ({ jsonSchema }) => {
      // Within v1 a response may gain fields: consumers must not reject them.
      if (jsonSchema.additionalProperties === false) delete jsonSchema.additionalProperties;
    },
  });
  return Object.fromEntries(
    Object.entries(schemas).map(([name, { $schema: _dialect, $id: _id, ...schema }]) => [name, schema]),
  );
}

/** What each component reachable from `schema` would publish; the ones nested in it stay as references. */
function definitionsIn(schema: z.ZodType): [name: string, definition: JsonSchema][] {
  const definitions: [string, JsonSchema][] = [];
  z.toJSONSchema(schema, {
    override: ({ zodSchema, jsonSchema }) => {
      const name = components.get(zodSchema)?.id;
      if (!name) return;
      definitions.push([name, { ...jsonSchema }]);
      for (const key of Object.keys(jsonSchema)) delete jsonSchema[key];
      jsonSchema.$ref = `#/components/schemas/${name}`;
    },
  });
  return definitions;
}

/**
 * The registry keeps one schema per name, so a second definition would silently
 * replace the first in the contract and in `@pos/dto-types`.
 */
function assertOneDefinitionPerName(paths: OpenApiDocument['paths']): void {
  const published = new Map<string, { definition: JsonSchema; operation: string }>();
  for (const [path, methods] of Object.entries(paths)) {
    for (const [method, { requestBody, responses }] of Object.entries(methods)) {
      const operation = `${method.toUpperCase()} ${path}`;
      const contents = [requestBody?.content ?? {}, ...Object.values(responses).map(({ content }) => content ?? {})];
      for (const { schema } of contents.flatMap((content) => Object.values(content))) {
        const source = referenced.get(schema);
        if (!source) continue;
        for (const [name, definition] of definitionsIn(source)) {
          const first = published.get(name);
          if (!first) published.set(name, { definition, operation });
          else if (!isDeepStrictEqual(first.definition, definition)) {
            throw new Error(
              `El esquema "${name}" tiene definiciones distintas en ${first.operation} y ${operation}: cambia uno de los nombres`,
            );
          }
        }
      }
    }
  }
}

const PAGE_PARAMETERS = { Cursor: 'cursor', Limit: 'limit' } as const;

function pageParameters(): Record<string, JsonSchema> {
  const query = z.toJSONSchema(pageQuerySchema, { io: 'input' });
  return Object.fromEntries(
    Object.entries(PAGE_PARAMETERS).map(([name, field]) => {
      const { description, ...schema } = query.properties?.[field] as JsonSchema;
      return [name, { name: field, in: 'query', required: false, description, schema }];
    }),
  );
}

/** The query parameters a route declares, one by one. */
function queryParameters(query: z.ZodObject): JsonSchema[] {
  const schema = z.toJSONSchema(query, { io: 'input' });
  const required = new Set(schema.required ?? []);
  return Object.entries(schema.properties ?? {}).map(([name, property]) => {
    const { description, ...rest } = property as JsonSchema;
    return { name, in: 'query', required: required.has(name), ...(description ? { description } : {}), schema: rest };
  });
}

/** The path parameters a route declares: always required. */
function pathParameters(params: z.ZodObject): JsonSchema[] {
  const schema = z.toJSONSchema(params, { io: 'input' });
  return Object.entries(schema.properties ?? {}).map(([name, property]) => {
    const { description, ...rest } = property as JsonSchema;
    return { name, in: 'path', required: true, ...(description ? { description } : {}), schema: rest };
  });
}

/** `/products/:id` as OpenAPI writes it: `/products/{id}`. A wildcard (`/images/*key`) too. */
const openApiPath = (path: string) => path.replace(/[:*](\w+)/g, '{$1}');

/** The body of a response as the contract describes it. */
function responseContent(spec: ApiRoute['responses'][number]): { content?: Content } {
  if ('schema' in spec) return { content: jsonContent(spec.schema) };
  if ('mediaType' in spec) return { content: { [spec.mediaType]: { schema: { type: 'string', contentMediaType: spec.mediaType } } } };
  return {};
}

/** A multipart body with one required file. */
function uploadContent({ field, description }: UploadSpec): Content {
  return {
    'multipart/form-data': {
      schema: {
        type: 'object',
        required: [field],
        properties: { [field]: { type: 'string', format: 'binary', description } },
      },
    },
  };
}

const IDEMPOTENCY_KEY = {
  name: 'Idempotency-Key',
  in: 'header',
  required: true,
  description:
    'UUID nuevo por cada intento de la operación; un reintento envía el mismo. Con la misma clave y el mismo cuerpo se repite la respuesta guardada sin repetir la operación; con otro cuerpo, 422. Cuenta 24 horas, por organización y persona',
  schema: { type: 'string', format: 'uuid' },
};

function operation(route: ApiRoute): Operation {
  const parameters = [
    ...(route.idempotent ? [{ $ref: '#/components/parameters/IdempotencyKey' }] : []),
    ...(route.params ? pathParameters(route.params) : []),
    ...(route.paginated ? Object.keys(PAGE_PARAMETERS).map((name) => ({ $ref: `#/components/parameters/${name}` })) : []),
    ...(route.query ? queryParameters(route.query) : []),
  ];
  const problems: ProblemStatus[] = [
    ...new Set<ProblemStatus>([
      ...(route.access === 'session' ? ([401, 403] as const) : []),
      ...(route.params ? ([404] as const) : []),
      ...(parameters.length > 0 || route.body || route.upload ? ([422] as const) : []),
      ...(route.problems ?? []),
      ...(route.unlimited ? [] : ([429] as const)),
      500,
    ]),
  ].sort((a, b) => a - b);
  return {
    operationId: route.operationId,
    tags: [route.tag],
    summary: route.summary,
    security: route.access === 'session' ? SESSION_SECURITY : [],
    ...(parameters.length > 0 ? { parameters } : {}),
    ...(route.body ? { requestBody: { required: true as const, content: jsonContent(route.body) } } : {}),
    ...(route.upload ? { requestBody: { required: true as const, content: uploadContent(route.upload) } } : {}),
    responses: Object.fromEntries([
      ...Object.entries(route.responses).map(([status, spec]) => [
        status,
        { description: spec.description, ...responseContent(spec) },
      ]),
      ...problems.map((status) => [status, { description: PROBLEM_TITLES[status], content: problemContent() }]),
    ]),
  };
}

const DESCRIPTION = `API de POS Ágil.

**Autenticación:** inicia sesión en \`/api/auth/sign-in/email\` y envía la cookie que responde en cada petición.
La cookie de la web no sirve aquí.

**Errores:** todo \`/api/v1\` responde \`application/problem+json\` (RFC 9457), también en rutas que no existen.
Las rutas de \`/api/auth\` usan el formato de Better Auth (\`AuthError\`).

**Escrituras:** llevan el encabezado \`Idempotency-Key\` (un UUID por intento). Un reintento con la misma clave
y el mismo cuerpo devuelve la respuesta guardada sin repetir la operación; con otro cuerpo, 422.
Crear la organización no lo lleva: una persona solo puede crear una, así que repetirlo responde 403.
Las demás excepciones, todas solo del propietario, no llevan ese encabezado: subir una imagen, administrar los productos,
administrar los catálogos (categorías, marcas, unidades de medida, métodos de pago, vendedores, tiendas, cajas y
proveedores) y la configuración del negocio.

**Listas:** paginadas por cursor, con los parámetros \`cursor\` y \`limit\`. La respuesta trae \`data\` y \`pageInfo.nextCursor\`.

Dentro de \`v1\` solo hay cambios compatibles: las respuestas pueden ganar campos.`;

/** The OpenAPI 3.1 contract of the routes the API serves. */
export function buildOpenApi(routes: readonly ApiRoute[]): OpenApiDocument {
  const paths: OpenApiDocument['paths'] = authPaths();
  for (const route of routes) {
    // Better to fail than to publish a path whose `:name` has no documented parameter.
    if (/[:*]/.test(route.path) !== Boolean(route.params)) {
      throw new Error(`Los parámetros de ruta de ${route.path} y su \`params\` no coinciden`);
    }
    const path = `/api/v1${openApiPath(route.path)}`;
    paths[path] = { ...paths[path], [route.method]: operation(route) };
  }
  assertOneDefinitionPerName(paths);
  return {
    openapi: '3.1.0',
    info: {
      title: 'API de POS Ágil',
      version: '1.0.0',
      description: `${DESCRIPTION}\n\n${assistantDescription()}`,
    },
    servers: [{ url: '/' }],
    tags: [
      { name: 'Autenticación', description: 'Sesiones (Better Auth)' },
      { name: 'Cuenta', description: 'Quién está usando la API' },
      {
        name: 'Catálogo',
        description:
          'Productos, categorías, marcas, unidades de medida, medios de pago, vendedores, tiendas y cajas de la organización',
      },
      { name: 'Turnos', description: 'Turno actual, cajas para abrir, apertura, resumen, ingresos, retiros, cierre, historial y reporte de cierre' },
      { name: 'Ventas', description: 'Crear venta, pagada o a crédito; lista, detalle y abonos' },
      { name: 'Proveedores', description: 'Proveedores de la organización, solo para el propietario' },
      { name: 'Configuración', description: 'Giro y configuración del negocio' },
      {
        name: 'Reportes',
        description: 'Reportes del negocio, solo para el propietario: montos en COP y días en hora de Colombia',
      },
      {
        name: 'Dashboard',
        description:
          'Cómo va el negocio, para cualquier miembro (el administrador solo con su tienda): montos en COP y días en hora de Colombia',
      },
      { name: 'Auditoría', description: 'Quién hizo qué en la organización, solo para el propietario' },
      { name: 'Estado', description: 'Salud del servicio' },
    ],
    paths,
    components: {
      schemas: schemaComponents(),
      parameters: { ...pageParameters(), IdempotencyKey: IDEMPOTENCY_KEY },
      securitySchemes: {
        sessionCookie: {
          type: 'apiKey',
          in: 'cookie',
          name: `${API_COOKIE_PREFIX}.session_token`,
          description: `Cookie que entrega el inicio de sesión. Con HTTPS se llama \`__Secure-${API_COOKIE_PREFIX}.session_token\`.`,
        },
      },
    },
  };
}
