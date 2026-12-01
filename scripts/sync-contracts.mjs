import { copyFileSync, readFileSync } from 'node:fs';
const source = new URL('../shared/src/types/practice.ts', import.meta.url);
const backend = new URL('../backend/src/modules/practice/contracts.ts', import.meta.url);
if (process.argv.includes('--check')) {
  const canonical = readFileSync(source), copy = readFileSync(backend);
  if (!canonical.equals(copy)) {
    const a = canonical.toString().split('\n'), b = copy.toString().split('\n');
    const line = a.findIndex((text, index) => text !== b[index]);
    throw new Error('Practice DTOs differ near line ' + (line < 0 ? Math.min(a.length, b.length) + 1 : line + 1) + '. Run npm run contracts:sync.');
  }
} else {
  copyFileSync(source, backend);
}
