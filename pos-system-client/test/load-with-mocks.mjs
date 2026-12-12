import { build } from 'esbuild';
import { dirname, resolve } from 'node:path';

export async function loadWithMocks(entry, mocks) {
  const specifiers = Object.keys(mocks).map((s) => s.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&'));
  const filter = new RegExp(`^(?:${specifiers.join('|')})$`);
  const result = await build({
    entryPoints: [resolve(entry)],
    bundle: true,
    platform: 'node',
    format: 'esm',
    write: false,
    logLevel: 'silent',
    plugins: [
      {
        name: 'mock-boundary',
        setup(plugin) {
          plugin.onResolve({ filter }, (args) => ({ path: args.path, namespace: 'mock' }));
          plugin.onLoad({ filter: /.*/, namespace: 'mock' }, (args) => ({
            contents: mocks[args.path],
            loader: 'js',
            resolveDir: dirname(resolve(entry)),
          }));
        },
      },
    ],
  });
  return import('data:text/javascript;base64,' + Buffer.from(result.outputFiles[0].text).toString('base64'));
}
