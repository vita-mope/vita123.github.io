import assets from './assets.mjs';

const githubOrigin = 'https://vita-mope.github.io';
const pageSize = 18;
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const length = value => Array.from(value).length;

class RequestError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

async function parseMessage(request) {
  if (request.headers.get('content-type')?.split(';')[0].trim() !== 'application/json') {
    throw new RequestError(415, '请用留言表单提交。');
  }
  if (!request.body) throw new RequestError(400, '请输入想说的话。');
  let data;
  const reader = request.body.getReader();
  try {
    const decoder = new TextDecoder('utf-8', { fatal: true });
    let count = 0;
    let text = '';
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      count += value.byteLength;
      if (count > 8192) throw new RequestError(413, '提交内容太长。');
      text += decoder.decode(value, { stream: true });
    }
    data = JSON.parse(text + decoder.decode());
  } catch (error) {
    if (error instanceof RequestError) {
      void reader.cancel().catch(() => {});
      throw error;
    }
    throw new RequestError(400, '留言格式不正确。');
  } finally {
    reader.releaseLock();
  }

  if (typeof data?.anonymous !== 'boolean' || typeof data.message !== 'string' ||
      typeof data.key !== 'string' || !uuid.test(data.key)) {
    throw new RequestError(400, '留言格式不正确。');
  }
  const message = data.message.trim();
  if (!message || length(message) > 500 || message.includes('\0')) {
    throw new RequestError(400, '留言需要在 1–500 字之间。');
  }
  const nickname = data.anonymous ? null : typeof data.nickname === 'string' ? data.nickname.trim() : '';
  if (!data.anonymous && (!nickname || length(nickname) > 24 || nickname.includes('\0'))) {
    throw new RequestError(400, '昵称需要在 1–24 字之间。');
  }
  return { nickname, message, key: data.key.toLowerCase() };
}

async function handleMessages(request, url, db) {
  const origin = request.headers.get('origin');
  const headers = new Headers({
    'Cache-Control': 'no-store',
    'Content-Type': 'application/json; charset=utf-8',
    'X-Content-Type-Options': 'nosniff',
    'Vary': 'Origin'
  });
  const reply = (body, status = 200) => new Response(JSON.stringify(body), { status, headers });
  if (origin && origin !== githubOrigin && origin !== url.origin) {
    return reply({ error: '请从圣诞树页面打开留言。' }, 403);
  }
  if (origin === githubOrigin) headers.set('Access-Control-Allow-Origin', githubOrigin);
  if (request.method === 'OPTIONS') {
    headers.set('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    headers.set('Access-Control-Allow-Headers', 'Content-Type');
    headers.set('Access-Control-Max-Age', '600');
    return new Response(null, { status: 204, headers });
  }
  try {
    if (request.method === 'GET') {
      const before = url.searchParams.get('before');
      const cursor = before === null ? Number.MAX_SAFE_INTEGER : Number(before);
      if (!Number.isSafeInteger(cursor) || cursor < 1) {
        throw new RequestError(400, '留言页码无效。');
      }
      const { results } = await db.prepare(
        'SELECT id, nickname, message, created_at AS createdAt FROM messages WHERE id < ? ORDER BY id DESC LIMIT ?'
      ).bind(cursor, pageSize + 1).all();
      const items = results.slice(0, pageSize);
      return reply({ items, nextBefore: results.length > pageSize ? items.at(-1).id : null });
    }

    if (request.method === 'POST') {
      const { key, nickname, message } = await parseMessage(request);
      await db.prepare(
        'INSERT INTO messages (submission_key, nickname, message, created_at) VALUES (?, ?, ?, ?) ON CONFLICT(submission_key) DO NOTHING'
      ).bind(key, nickname, message, new Date().toISOString()).run();
      return reply({ ok: true }, 201);
    }

    headers.set('Allow', 'GET, POST, OPTIONS');
    return reply({ error: '留言接口不支持此操作。' }, 405);
  } catch (error) {
    if (error instanceof RequestError) return reply({ error: error.message }, error.status);
    console.error('Christmas guestbook database operation failed', error.name);
    return reply({ error: '留言服务暂时不可用，请稍后重试。' }, 503);
  }
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname === '/api/messages') return handleMessages(request, url, env.DB);

    const asset = assets[url.pathname];
    if (!Array.isArray(asset)) return new Response('Not found', { status: 404 });
    if (request.method !== 'GET' && request.method !== 'HEAD') {
      return new Response('Method not allowed', { status: 405, headers: { Allow: 'GET, HEAD' } });
    }
    const [type, content] = asset;
    return new Response(request.method === 'HEAD' ? null : content, {
      headers: {
        'Content-Type': type + '; charset=utf-8',
        'X-Content-Type-Options': 'nosniff',
        'Cache-Control': 'no-cache'
      }
    });
  }
};
