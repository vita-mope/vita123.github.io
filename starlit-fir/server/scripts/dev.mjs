import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { Readable } from 'node:stream';
import { parseArgs } from 'node:util';
import { DatabaseSync } from 'node:sqlite';
import './build.mjs';
const { default: worker } = await import('../../dist/server/index.js');

const sqlite = new DatabaseSync(process.env.FIR_DEV_DB || ':memory:');
sqlite.exec(await readFile(new URL('../../drizzle/0000_guestbook.sql', import.meta.url), 'utf8'));
const DB = {
  prepare(query) {
    return {
      bind(...values) {
        const statement = sqlite.prepare(query);
        return {
          all: () => ({ results: statement.all(...values) }),
          run: () => statement.run(...values)
        };
      }
    };
  }
};

const { values } = parseArgs({
  options: { host: { type: 'string' }, port: { type: 'string' }, strictPort: { type: 'boolean' } }
});
const port = Number(values.port || process.env.PORT || 3000);
const host = values.host || '0.0.0.0';
createServer(async (incoming, outgoing) => {
  try {
    const body = incoming.method === 'GET' || incoming.method === 'HEAD' ? undefined : Readable.toWeb(incoming);
    const url = new URL(incoming.url, 'http://' + incoming.headers.host);
    if (incoming.headers.origin && new URL(incoming.headers.origin).host === url.host) {
      url.protocol = new URL(incoming.headers.origin).protocol;
    }
    const request = new Request(url, { method: incoming.method, headers: incoming.headers, body, duplex: 'half' });
    const response = await worker.fetch(request, { DB });
    outgoing.writeHead(response.status, Object.fromEntries(response.headers));
    if (response.body) Readable.fromWeb(response.body).pipe(outgoing);
    else outgoing.end();
  } catch (error) {
    console.error(error);
    outgoing.writeHead(500).end();
  }
}).listen(port, host, () => console.log(`Christmas guestbook listening on ${port}`));
