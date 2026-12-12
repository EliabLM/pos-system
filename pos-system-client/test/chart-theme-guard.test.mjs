import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';

const root = join(import.meta.dirname, '..', 'src');
const sources = readdirSync(root, { recursive: true })
  .filter((file) => /\.(ts|tsx|js|jsx|mjs|css|svg)$/.test(file) && !file.startsWith('generated'))
  .map((file) => join(root, file));

const offenders = (files, pattern) =>
  files.flatMap((file) =>
    [...readFileSync(file, 'utf8').matchAll(pattern)].map(
      (match) => `${relative(root, file)}: ${match[0]}`,
    ),
  );

const charts = sources.filter((file) => readFileSync(file, 'utf8').includes("from 'recharts'"));

test('theme variables are not wrapped in a color function', () => {
  assert.ok(sources.some((file) => file.endsWith(join('components', 'ui', 'sidebar.tsx'))));
  const wrapped = /(?:hsla?|rgba?|hwb|lab|lch|color)\([\s_]*var\(\s*--[\w-]*/g;
  assert.deepEqual(offenders(sources, wrapped), []);
});

test('chart axes and grids take their color from the theme', () => {
  assert.ok(charts.length > 0);
  assert.deepEqual(offenders(charts, /tick=\{\{\s*fill:\s*'#[0-9a-fA-F]+'/g), []);
  assert.deepEqual(offenders(charts, /<CartesianGrid[^>]*stroke="#[0-9a-fA-F]+"/g), []);
});

test('the bar hover highlight uses a theme color', () => {
  const css = readFileSync(join(root, 'app', 'globals.css'), 'utf8');
  assert.match(css, /\.recharts-rectangle\.recharts-tooltip-cursor\s*\{\s*fill:\s*var\(--muted\)/);
});

test('default tooltips are not left with a fixed text color', () => {
  assert.deepEqual(offenders(charts, /(?:item|label|content)Style=\{\{[^}]*#[0-9a-fA-F]{3,}/g), []);
});

test('bars shown in a legend declare a color for their swatch', () => {
  const legends = charts.filter((file) => readFileSync(file, 'utf8').includes('<Legend'));
  const bare = offenders(legends, /<Bar\s[^>]*>/g).filter((bar) => !bar.includes('fill='));
  assert.deepEqual(bare, []);
});
