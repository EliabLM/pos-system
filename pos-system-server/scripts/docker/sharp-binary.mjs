import { readFileSync } from 'node:fs';

const manifest = JSON.parse(readFileSync(process.argv[2], 'utf8'));
const platform = `${process.platform}-${process.arch}`;
const wanted = [`@img/sharp-${platform}`, `@img/sharp-libvips-${platform}`];
const specs = wanted.map((name) => {
  const version = manifest.optionalDependencies?.[name];
  if (!version) throw new Error(`sharp ${manifest.version} no trae ${name}`);
  return `${name}@${version}`;
});
console.log(specs.join(' '));
