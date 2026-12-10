import { Ajv2020 } from 'ajv/dist/2020.js';
import type { Express } from 'express';
import request from 'supertest';
import type { OpenApiDocument } from '../contract/openapi.js';
import type { HttpMethod } from '../contract/route.js';

/** The contract the app serves, which is what a consumer reads. */
export async function readContract(app: Express): Promise<OpenApiDocument> {
  const res = await request(app).get('/api/v1/openapi.json');
  if (res.status !== 200) throw new Error(`openapi.json ${res.status}`);
  return res.body as OpenApiDocument;
}

export const resolveRef = (contract: OpenApiDocument, ref: string): unknown =>
  contract.components.schemas[ref.replace('#/components/schemas/', '')];

/** The published schemas accept new fields; a test must not let one go undocumented. */
function closed(schema: unknown): unknown {
  if (Array.isArray(schema)) return schema.map(closed);
  if (typeof schema !== 'object' || schema === null) return schema;
  const copy = Object.fromEntries(Object.entries(schema).map(([key, value]) => [key, closed(value)]));
  return 'properties' in copy ? { ...copy, additionalProperties: false } : copy;
}

/** Fails unless the contract documents this status and content type, and the body fits its schema. */
export function assertMatchesContract(
  contract: OpenApiDocument,
  res: request.Response,
  method: HttpMethod,
  path: string,
): void {
  const operation = `${method.toUpperCase()} ${path}`;
  const documented = contract.paths[path]?.[method]?.responses[String(res.status)];
  if (!documented) throw new Error(`El contrato no documenta ${operation} → ${res.status}`);
  if (!documented.content) {
    // A response without a body (such as a 304) must not carry one.
    if (res.headers['content-type'] !== undefined && Number(res.headers['content-length'] ?? 0) > 0) {
      throw new Error(`El contrato no documenta un cuerpo para ${operation} → ${res.status}`);
    }
    return;
  }
  const type = String(res.headers['content-type']).split(';')[0] ?? '';
  const content = documented.content[type];
  if (!content) throw new Error(`El contrato no documenta ${operation} → ${res.status} como ${type}`);
  // Bytes (an image) have no JSON schema to check: the media type is the contract.
  if (!type.includes('json')) return;

  // Better Auth owns the bodies of /api/auth: the contract describes what a consumer reads.
  const schemas = path.startsWith('/api/v1/') ? closed(contract.components.schemas) : contract.components.schemas;
  const ajv = new Ajv2020({ strict: false, allErrors: true });
  const validate = ajv.compile({ ...content.schema, components: { schemas } });
  if (!validate(res.body)) {
    throw new Error(`${operation} → ${res.status} no cumple su esquema: ${ajv.errorsText(validate.errors)}`);
  }
}
