'use strict';

const hostedOrigin = 'https://vita-starlit-fir.sabledrive64.chatgpt.site';
const api = new URL('/api/messages', location.hostname === 'vita-mope.github.io' ? hostedOrigin : location.origin);
const get = id => document.getElementById(id);
const lights = get('lights');
const writeDialog = get('write-dialog');
const listDialog = get('list-dialog');
const readDialog = get('read-dialog');
const form = get('message-form');
const anonymous = get('anonymous');
const nickname = get('nickname');
const message = get('message');
const send = get('send-message');
const formError = get('form-error');
const colors = ['#ffdc83', '#fa93a1', '#90eada', '#c3b6ff', '#9ccaff'];
const dateFormat = new Intl.DateTimeFormat('zh-CN', { dateStyle: 'medium', timeStyle: 'short' });
const length = value => Array.from(value).length;

let ornaments = [];
let before = null;
let requestSequence = 0;
let nextBefore = null;
let signature;
let pendingSubmission;

async function fetchMessages(url, options) {
  const response = await fetch(url, { ...options, signal: AbortSignal.timeout(12000) });
  if (!response.headers.get('content-type')?.includes('application/json')) {
    throw new Error('暂时连接不上留言服务，请稍后重试。');
  }
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || '操作失败，请稍后重试。');
  return data;
}

function authorOf(item) {
  return item.nickname || '匿名';
}

function readMessage(item) {
  get('read-title').textContent = authorOf(item) + '的留言';
  get('read-body').textContent = item.message;
  get('read-date').textContent = dateFormat.format(new Date(item.createdAt));
  readDialog.showModal();
}

function renderMessages(items) {
  const newSignature = items.map(item => item.id).join(',');
  if (signature === newSignature) return;
  signature = newSignature;
  const list = document.createDocumentFragment();
  const layer = document.createDocumentFragment();
  ornaments = items.map(item => {
    const bulb = document.createElement('button');
    bulb.type = 'button';
    bulb.className = 'light';
    bulb.style.setProperty('--glow', colors[item.id % colors.length]);
    bulb.setAttribute('aria-label', '读' + authorOf(item) + '的留言');
    bulb.title = authorOf(item) + '的留言';
    bulb.addEventListener('click', () => readMessage(item));
    layer.appendChild(bulb);

    const entry = document.createElement('li');
    const open = document.createElement('button');
    open.type = 'button';
    const name = document.createElement('strong');
    name.textContent = authorOf(item);
    const preview = document.createElement('span');
    preview.textContent = item.message;
    open.append(name, preview);
    open.addEventListener('click', () => readMessage(item));
    entry.appendChild(open);
    list.appendChild(entry);

    // Evenly distribute consecutive IDs around and up the original canopy.
    const angle = (item.id * 2.399963) % (2 * Math.PI);
    const level = .08 + .77 * (item.id * .41421356237 % 1);
    const radius = .91 * Math.pow(1 - .976 * level, .81);
    return { bulb, x: radius * Math.cos(angle), z: radius * Math.sin(angle), y: -1.09 + 2.30 * level };
  });

  lights.replaceChildren(layer);
  get('message-list').replaceChildren(list);
  lights.dispatchEvent(new Event('lights-changed'));
}

lights.addEventListener('tree-frame', ({ detail: frame }) => {
  const { time, width, scale, centerY, cy, sy, cp, sp } = frame;
  for (const { bulb, x, y, z } of ornaments) {
    const forward = x * sy + z * cy;
    const horizontal = x * cy - z * sy;
    const vertical = y * cp - forward * sp;
    const perspective = 5.4 / (5.4 - forward * cp - y * sp);
    const px = width * .5 + horizontal * perspective * scale;
    const py = centerY - vertical * perspective * scale;
    const fadeIn = Math.max(0, Math.min(1, (time - 2.6) / 1.1));
    bulb.hidden = fadeIn === 0;
    bulb.style.opacity = fadeIn * (forward >= 0 ? 1 : .44);
    bulb.style.zIndex = Math.round((1 + forward) * 30);
    bulb.style.transform = `translate(${px - 15}px, ${py - 15}px)`;
  }
});

async function loadPage(cursor = null, { background = false, focus = false, status } = {}) {
  const sequence = ++requestSequence;
  const url = new URL(api);
  if (cursor !== null) url.searchParams.set('before', cursor);
  try {
    const page = await fetchMessages(url);
    if (sequence !== requestSequence) return;
    before = cursor;
    nextBefore = page.nextBefore;
    renderMessages(page.items);
    get('older-messages').hidden = nextBefore === null;
    get('latest-messages').hidden = before === null;
    get('list-status').textContent = page.items.length
      ? (before === null ? '最新留言' : '更早的留言')
      : '还没有留言，来挂第一盏灯吧。';
    const text = page.items.length
      ? (before === null ? '点亮一盏灯，也读读别人想说的话' : '正在查看更早的留言灯')
      : '还没有留言灯，来点亮第一盏吧';
    if (!background || get('tree-status').textContent !== '你的留言灯亮了！') {
      get('tree-status').textContent = status || text;
    }
    if (focus && listDialog.open) {
      (get('message-list').querySelector('button') || get('refresh-messages')).focus();
    }
  } catch (error) {
    if (sequence !== requestSequence || background) return;
    const feedback = status ? status + ' 暂时加载不了树上的灯，请刷新。' : '留言加载失败，请刷新重试。';
    get('tree-status').textContent = feedback;
    get('list-status').textContent = error instanceof TypeError || error.name === 'TimeoutError'
      ? '暂时连接不上留言服务，请刷新重试。'
      : error.message;
  }
}

function updateFields() {
  get('nickname-field').hidden = anonymous.checked;
  nickname.disabled = anonymous.checked;
  nickname.required = !anonymous.checked;
  const count = length(message.value.trim());
  get('char-count').textContent = `${count} / 500`;
  message.setCustomValidity(count > 500 ? '留言最多 500 字。' : count === 0 && message.value ? '请输入想说的话。' : '');
  const nicknameLength = length(nickname.value.trim());
  nickname.setCustomValidity(!anonymous.checked && (nicknameLength > 24 || nicknameLength === 0) ? '请输入 1–24 字的昵称。' : '');
}

get('write-message').addEventListener('click', () => {
  writeDialog.showModal();
  message.focus();
});
get('browse-messages').addEventListener('click', () => {
  listDialog.showModal();
  if (signature === undefined) void loadPage();
});
get('refresh-messages').addEventListener('click', () => loadPage(before));
get('latest-messages').addEventListener('click', () => loadPage(null, { focus: true }));
get('older-messages').addEventListener('click', () => {
  if (nextBefore !== null) void loadPage(nextBefore, { focus: true });
});
document.querySelectorAll('[data-close]').forEach(button => {
  button.addEventListener('click', () => button.closest('dialog').close());
});
form.addEventListener('input', updateFields);

form.addEventListener('submit', async event => {
  event.preventDefault();
  if (send.disabled) return;
  updateFields();
  if (!form.reportValidity()) return;
  formError.hidden = true;
  const draft = {
    message: message.value.trim(),
    anonymous: anonymous.checked,
    nickname: anonymous.checked ? '' : nickname.value.trim()
  };
  const body = JSON.stringify(draft);
  if (pendingSubmission?.body !== body) {
    pendingSubmission = { body, key: crypto.randomUUID() };
  }
  const controls = [send, message, anonymous, nickname];
  controls.forEach(control => { control.disabled = true; });
  send.textContent = '正在点亮…';
  try {
    await fetchMessages(api, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...draft, key: pendingSubmission.key })
    });
    pendingSubmission = undefined;
    form.reset();
    writeDialog.close();
    await loadPage(null, { status: '你的留言灯亮了！' });
  } catch (error) {
    formError.textContent = error instanceof TypeError || error.name === 'TimeoutError'
      ? '暂时连接不上留言服务，内容已保留，可以重试。'
      : error.message;
    formError.hidden = false;
  } finally {
    controls.forEach(control => { control.disabled = false; });
    send.textContent = '点亮这盏灯';
    updateFields();
  }
});

updateFields();
void loadPage();
setInterval(() => {
  if (before === null && !document.hidden && !document.querySelector('dialog[open]') && !send.disabled) {
    void loadPage(null, { background: true });
  }
}, 25000);
