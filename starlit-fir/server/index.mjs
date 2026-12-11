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

function getCursor(url) {
  const before = url.searchParams.get('before');
  const cursor = before === null ? Number.MAX_SAFE_INTEGER : Number(before);
  if (!Number.isSafeInteger(cursor) || cursor < 1) {
    throw new RequestError(400, '留言灯页码无效。');
  }
  return cursor;
}

function paginate(results) {
  const items = results.slice(0, pageSize);
  return { items, nextBefore: results.length > pageSize ? items.at(-1).id : null };
}

const entities = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
const escapeHtml = value => String(value).replace(/[&<>"']/g, character => entities[character]);

function ownerPage(title, content, status = 200) {
  return new Response(`<!doctype html>
<html lang="zh-CN">
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${title} · 星芒圣诞树</title>
<style>
  :root { color-scheme: dark; }
  body { max-width: 42rem; margin: 0 auto; padding: 2rem 1rem; color: #f8f2e5;
    background: #0b0a08; font: 1rem/1.65 system-ui, sans-serif; }
  h1, h2 { line-height: 1.3; }
  h2 { margin: 0; font-size: 1.125rem; overflow-wrap: anywhere; }
  article { margin: 1rem 0; padding: 1rem 1.2rem; border: 1px solid #423625;
    border-radius: 12px; background: #14120e; }
  article p { margin-bottom: 0; white-space: pre-wrap; overflow-wrap: anywhere; }
  time { color: #bfb39b; font-size: .875rem; }
  a { color: #f5d899; text-underline-offset: .2em; }
  footer { display: flex; gap: 1.5rem; flex-wrap: wrap; }
</style>
<main><h1>${title}</h1>${content}</main>
</html>`, {
    status,
    headers: {
      'Content-Type': 'text/html; charset=utf-8',
      'Cache-Control': 'private, no-store, max-age=0',
      'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'",
      'Referrer-Policy': 'no-referrer',
      'X-Content-Type-Options': 'nosniff',
      'X-Robots-Tag': 'noindex, nofollow'
    }
  });
}

async function handleOwner(request, url, env) {
  if (request.method !== 'GET') return new Response(null, { status: 405, headers: { Allow: 'GET' } });

  // Sites supplies these headers after authenticating the visitor at the edge.
  const userId = request.headers.get('oai-authenticated-user-id');
  const email = request.headers.get('oai-authenticated-user-email')?.trim().toLowerCase();
  const owner = env.GUESTBOOK_OWNER_EMAIL?.trim().toLowerCase();
  if (!userId || !email) {
    return ownerPage('树主收件箱',
      '<p><a href="/signin-with-chatgpt?return_to=%2Fowner" target="_top">使用树主的 ChatGPT 账号登录</a></p>',
      401);
  }
  if (!owner || email !== owner) {
    return ownerPage('树主收件箱',
      '<p>只有树主账号能打开这里。</p><p><a href="/signout-with-chatgpt?return_to=%2Fowner" target="_top">退出以切换账号</a></p>',
      403);
  }

  try {
    const cursor = getCursor(url);
    const { results } = await env.DB.prepare(
      'SELECT id, nickname, message, created_at AS createdAt FROM messages WHERE id < ? ORDER BY id DESC LIMIT ?'
    ).bind(cursor, pageSize + 1).all();
    const { items, nextBefore } = paginate(results);
    const cards = items.map(item => {
      const date = escapeHtml(item.createdAt);
      const day = date.slice(0, 10);
      return `<article><h2>${escapeHtml(item.nickname || '匿名')}</h2>
      <time datetime="${date}">${day}</time><p>${escapeHtml(item.message)}</p></article>`;
    }).join('');
    const older = nextBefore === null ? '' : `<a href="/owner?before=${nextBefore}">更早的留言</a>`;
    const latest = url.searchParams.has('before') ? '<a href="/owner">回到最新</a>' : '';
    return ownerPage('树主收件箱', (cards || '<p>这里还没有留言。</p>') +
      `<footer>${latest}${older}<a href="/">回到圣诞树</a><a href="/signout-with-chatgpt?return_to=%2Fowner" target="_top">退出登录</a></footer>`);
  } catch (error) {
    if (error instanceof RequestError) {
      return ownerPage('树主收件箱', '<p>这个留言页码无效。<a href="/owner">回到最新</a></p>', error.status);
    }
    console.error('Christmas guestbook owner read failed', error.name);
    return ownerPage('树主收件箱', '<p>暂时读不了留言，请刷新重试。</p>', 503);
  }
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
      const cursor = getCursor(url);
      const { results } = await db.prepare(
        'SELECT id, nickname FROM messages WHERE id < ? ORDER BY id DESC LIMIT ?'
      ).bind(cursor, pageSize + 1).all();
      return reply(paginate(results));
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
    if (url.pathname === '/owner') return handleOwner(request, url, env);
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
