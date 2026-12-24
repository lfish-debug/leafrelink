import { mkdir, writeFile } from 'node:fs/promises';
import { loadSample } from '../src/sample.ts';

const directory = new URL('../examples/', import.meta.url);
await mkdir(directory, { recursive: true });
for (const file of await loadSample()) {
  await writeFile(new URL(file.name, directory), new Uint8Array(await file.arrayBuffer()));
}
