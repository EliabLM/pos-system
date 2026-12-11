import { writeFile } from 'node:fs/promises';
import { fileURLToPath, pathToFileURL } from 'node:url';
import openapiTS, { astToString } from 'openapi-typescript';
import type { ActorResolver } from '@pos/core/actor';
import type { InvitationAuth } from '@pos/core/invitations';
import { buildOpenApi } from './openapi.js';
import { createV1Routes } from './routes.js';

// Development only (excluded from the build): writes what `@pos/dto-types` publishes.

const target = (file: string) => fileURLToPath(new URL(`../../../packages/dto-types/${file}`, import.meta.url));

/** Each generated file with its content. */
export async function generateContractFiles(): Promise<[file: string, content: string][]> {
  // The contract only reads the definitions: no handler runs.
  const routes = createV1Routes({
    actors: {} as unknown as ActorResolver,
    auth: {} as unknown as InvitationAuth,
    checkDatabase: async () => undefined,
    webUrl: 'https://pos.example',
    apiUrl: 'https://api.pos.example',
    imageStorage: null,
    maxImageUploadBytes: 0,
    imageUploadsPerHour: 0,
  });
  const document = buildOpenApi(routes);
  const contract = `${JSON.stringify(document, null, 2)}\n`;
  const types = astToString(await openapiTS(contract));
  const aliases = Object.keys(document.components.schemas)
    .sort()
    .map((name) => `export type ${name} = components['schemas']['${name}'];`)
    .join('\n');
  const header = '// Generado desde el contrato OpenAPI. No editar: `pnpm --filter @pos/server contract:generate`.\n';

  return [
    [target('openapi.json'), contract],
    [target('src/index.ts'), `${header}\n${types}\n${aliases}\n`],
  ];
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  for (const [file, content] of await generateContractFiles()) await writeFile(file, content);
}
