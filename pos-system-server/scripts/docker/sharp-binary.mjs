// The native packages sharp needs on this machine (#347), as `name@version`
// at the versions the installed sharp asks for. The image installs with
// --no-optional, which leaves them out: the Dockerfile installs these apart.
//   node sharp-binary.mjs <path to sharp's package.json>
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
