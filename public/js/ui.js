/** Tiny DOM helper: h('div', {class:'x', onclick}, child, 'text', [..]) */
export function h(tag, attrs, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v === false || v === null || v === undefined) continue;
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'class') el.className = v;
    else if (k === 'value') el.value = v;
    else if (k === 'html') el.innerHTML = v;   // only ever used with trusted static strings
    else if (v === true) el.setAttribute(k, '');
    else el.setAttribute(k, v);
  }
  const add = (c) => { if (c === null || c === undefined || c === false) return; if (Array.isArray(c)) c.forEach(add); else el.append(c instanceof Node ? c : document.createTextNode(String(c))); };
  kids.forEach(add);
  return el;
}
export const $ = (s, r = document) => r.querySelector(s);

export const money = (n) => '₹' + Math.round(Number(n) || 0).toLocaleString('en-IN');
export const int = (n) => (Number(n) || 0).toLocaleString('en-IN');
export const pct = (n) => (n === null || n === undefined ? '-' : n + '%');
export const fdate = (d) => { if (!d) return '-'; const [y, m, dd] = d.split('-'); return `${dd}/${m}/${y}`; };
export const todayISO = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
export const daysAgo = (n) => { const d = new Date(); d.setDate(d.getDate() - n); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
export const initials = (n) => (n || '?').split(/\s+/).slice(0, 2).map((w) => w[0]).join('').toUpperCase();

export function toast(msg, err = false) {
  const t = h('div', { class: 'toast' + (err ? ' err' : '') }, msg);
  $('#toasts').append(t); setTimeout(() => t.remove(), err ? 6000 : 3000);
}

const STATUS_CLASS = { active: 'good', paid: 'good', present: 'good', inactive: '', suspended: 'bad', overdue: 'bad', absent: 'bad', pending: 'warn', partial: 'warn', late: 'warn', paused: 'warn', excused: 'info', cancelled: '' };
export const chip = (s) => h('span', { class: 'chip ' + (STATUS_CLASS[s] ?? '') }, s);

export function modal(title, body, { small = false, footer } = {}) {
  const prev = document.activeElement;
  const close = () => { ov.remove(); document.removeEventListener('keydown', onKey); prev?.focus?.(); };
  const onKey = (e) => { if (e.key === 'Escape') close(); };
  const ov = h('div', { class: 'overlay', onmousedown: (e) => { if (e.target === ov) close(); } },
    h('div', { class: 'modal' + (small ? ' sm' : ''), role: 'dialog', 'aria-modal': 'true', 'aria-label': title },
      h('header', null, h('h2', { style: 'margin:0;font-size:17px' }, title), h('button', { class: 'ghost', 'aria-label': 'Close', onclick: close }, '✕')),
      body, footer ? h('footer', null, footer) : null));
  document.body.append(ov); document.addEventListener('keydown', onKey);
  (ov.querySelector('input,select,textarea') || ov.querySelector('button'))?.focus();
  return { close, el: ov };
}
export function confirmBox(message, okLabel = 'Delete') {
  return new Promise((res) => {
    const m = modal('Please confirm', h('p', null, message), { small: true,
      footer: [h('button', { onclick: () => { m.close(); res(false); } }, 'Cancel'), h('button', { class: 'danger', onclick: () => { m.close(); res(true); } }, okLabel)] });
  });
}

/** Form field helpers */
export function field(label, input, hint) { return h('label', null, label, input, hint ? h('div', { class: 'hint' }, hint) : null); }
export const textIn = (name, v = '', o = {}) => h('input', { name, value: v ?? '', ...o });
export function selectIn(name, options, v = '', { blank } = {}) {
  const s = h('select', { name }, blank !== undefined ? h('option', { value: '' }, blank) : null,
    options.map((o) => { const [val, text] = Array.isArray(o) ? o : [o, o]; return h('option', { value: val }, text); }));
  s.value = v ?? ''; return s;
}
export const formData = (root) => Object.fromEntries([...root.querySelectorAll('[name]')].map((e) => [e.name, e.value === '' ? null : e.value]));

export function table(cols, rows, { empty = 'Nothing to show', onSort, sort, dir } = {}) {
  if (!rows.length) return h('div', { class: 'tablewrap' }, h('div', { class: 'empty' }, empty));
  return h('div', { class: 'tablewrap' }, h('table', null,
    h('thead', null, h('tr', null, cols.map((c) => h('th', { class: (c.right ? 'r ' : '') + (c.sort ? 'sort' : ''), onclick: c.sort && onSort ? () => onSort(c.sort) : null, 'aria-sort': c.sort && sort === c.sort ? (dir === 'desc' ? 'descending' : 'ascending') : null },
      c.label, c.sort && sort === c.sort ? (dir === 'desc' ? ' ▾' : ' ▴') : '')))),
    h('tbody', null, rows.map((r) => h('tr', null, cols.map((c) => h('td', { class: (c.right ? 'r num ' : '') + (c.nowrap ? 'nowrap' : '') }, c.render ? c.render(r) : r[c.key] ?? '-')))))));
}
export function pager(state, reload) {
  return h('div', { class: 'pager' }, h('span', null, `${int(state.total)} record${state.total === 1 ? '' : 's'} · page ${state.page} of ${state.pages}`),
    h('span', null, h('button', { class: 'sm', disabled: state.page <= 1, onclick: () => reload(state.page - 1) }, '‹ Prev'), ' ', h('button', { class: 'sm', disabled: state.page >= state.pages, onclick: () => reload(state.page + 1) }, 'Next ›')));
}
export function debounce(fn, ms = 250) { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; }
export function loading() { return h('div', { class: 'empty' }, 'Loading…'); }
