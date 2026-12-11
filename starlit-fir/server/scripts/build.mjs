import { cp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';

const root = new URL('../../', import.meta.url);
const dist = new URL('dist/', root);
const server = new URL('server/', dist);
const assets = {};

for (const [path, file, mime] of [
  ['/', 'index.html', 'text/html'],
  ['/guestbook.css', 'guestbook.css', 'text/css'],
  ['/guestbook.js', 'guestbook.js', 'text/javascript']
]) {
  const content = await readFile(new URL(file, root), 'utf8');
  assets[path] = [mime, content];
}

await rm(dist, { recursive: true, force: true });
await mkdir(server, { recursive: true });
const worker = await readFile(new URL('server/index.mjs', root), 'utf8');
await writeFile(new URL('index.js', server), worker.replace(
  "import assets from './assets.mjs';",
  () => 'const assets = ' + JSON.stringify(assets) + ';'
));
await cp(new URL('.openai/', root), new URL('.openai/', dist), { recursive: true });
await cp(new URL('server/drizzle/', root), new URL('drizzle/', dist), { recursive: true });
