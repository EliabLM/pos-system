import { readFile } from 'node:fs/promises';
import { describe, expect, it } from 'vitest';
import { generateContractFiles } from './generate.js';

describe('paquetes generados del contrato', () => {
  it('openapi.json y los tipos de @pos/dto-types están al día', async () => {
    for (const [file, content] of await generateContractFiles()) {
      expect(await readFile(file, 'utf8'), 'Corre `pnpm --filter @pos/server contract:generate`').toBe(content);
    }
  });
});
