import { createRequire } from 'node:module';
import { commentPolicy } from './scripts/lint/no-comments.mjs';

const requireFromCore = createRequire(new URL('./packages/core/package.json', import.meta.url));

export default [
  commentPolicy({ parser: requireFromCore('@typescript-eslint/parser') }),
  {
    ignores: [
      '**/node_modules/',
      '**/dist/',
      'packages/core/',
      'packages/dto-types/',
      'pos-system-app/',
      'pos-system-client/',
      'pos-system-server/',
    ],
  },
];
