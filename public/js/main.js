import { api, session, setAuthFailHandler } from './api.js';
import { h, $, field, textIn, toast, loading, initials, modal, formData } from './ui.js';

const PAGES = [
  ['dashboard', 'Dashboard', '▦', ['admin', 'accountant']],
  ['athletes', 'Athletes', '☺', ['admin', 'accountant']],
  ['coaches', 'Coaches', '⚑', ['admin', 'accountant']],
  ['attendance', 'Attendance', '✓', ['admin', 'coach']],
  ['collect', 'Fee Submission', '₹', ['admin', 'accountant']],
  ['fees', 'Fees & Subscriptions', '☰', ['admin', 'accountant']],
  ['reports', 'Reports & Analysis', '◔', ['admin', 'accountant']],
  ['settings', 'Setup', '⚙', ['admin']],
];
let me = null;
let clubName = 'Champion Sports Club Rewari';
const root = $('#app');
setAuthFailHandler(() => { session.set(null); me = null; showLogin(); });

function showLogin() {
  const err = h('div', { class: 'formerr', role: 'alert' });
  const form = h('form', { onsubmit: async (e) => {
    e.preventDefault(); err.textContent = '';
    try {
      const r = await api.post('/login', { username: form.username.value, password: form.password.value });
      session.set(r.token); me = r.user; boot();
    } catch (x) { err.textContent = x.message; }
  } },
    h('div', { class: 'form', style: 'grid-template-columns:1fr' }, field('Username', textIn('username', '', { autocomplete: 'username', required: true })), field('Password', textIn('password', '', { type: 'password', autocomplete: 'current-password', required: true }))),
    err, h('button', { class: 'primary', style: 'width:100%;justify-content:center;margin-top:8px' }, 'Sign in'));
  root.replaceChildren(h('div', { class: 'login' }, h('div', { class: 'card' }, h('div', { class: 'brand', style: 'padding-left:0' }, h('i', null, '◎'), clubName), h('p', { class: 'muted', style: 'margin-top:0' }, 'Sign in to manage athletes, fees and attendance.'), form)));
  form.username.focus();
}

function changePassword() {
  const err = h('div', { class: 'formerr', role: 'alert' });
  const f = h('div', null, h('div', { class: 'form', style: 'grid-template-columns:1fr' }, field('Current password', textIn('old_password', '', { type: 'password', autocomplete: 'current-password' })), field('New password (8+ characters)', textIn('new_password', '', { type: 'password', autocomplete: 'new-password' }))), err);
  const m = modal('Change password', f, { small: true, footer: [h('button', { onclick: () => m.close() }, 'Cancel'), h('button', { class: 'primary', onclick: async () => { err.textContent = ''; try { await api.post('/change-password', formData(f)); m.close(); toast('Password changed'); } catch (e) { err.textContent = e.message; } } }, 'Save')] });
}

async function boot() {
  if (!session.token) return showLogin();
  if (!me) { try { me = await api.get('/me'); } catch { return showLogin(); } }
  const allowed = PAGES.filter((p) => p[3].includes(me.role));
  const nav = h('nav', { 'aria-label': 'Main' }, allowed.map(([id, name, icon]) => h('a', { class: 'nav', href: '#/' + id, 'data-id': id }, h('span', { 'aria-hidden': 'true', style: 'width:18px;text-align:center' }, icon), name)));
  const side = h('aside', { class: 'side' }, h('div', { class: 'brand' }, h('i', null, '◎'), clubName), nav, h('div', { class: 'grow' }),
    h('button', { class: 'ghost', onclick: () => { const t = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark'; document.documentElement.dataset.theme = t; try { localStorage.setItem('club_theme', t); } catch {} } }, '◐ Toggle theme'),
    h('div', { class: 'user' }, h('div', null, h('strong', null, me.name)), h('div', { class: 'muted' }, me.role), h('div', { style: 'display:flex;gap:6px;flex-wrap:wrap;margin-top:8px' }, h('button', { class: 'sm', onclick: changePassword }, 'Change password'), h('button', { class: 'sm', onclick: () => { session.set(null); me = null; showLogin(); } }, 'Sign out'))));
  const main = h('main', { class: 'main', id: 'main', tabindex: '-1' });
  root.replaceChildren(h('div', { class: 'shell' }, side, h('div', null, h('button', { class: 'menu-btn ghost', style: 'margin:8px', onclick: () => side.classList.toggle('open'), 'aria-label': 'Menu' }, '☰ Menu'), main)));
  side.addEventListener('click', (e) => { if (e.target.closest('a')) side.classList.remove('open'); });

  let token = 0;
  async function route() {
    const id = (location.hash.match(/^#\/(\w+)/) || [])[1] || 'dashboard';
    const page = allowed.find((p) => p[0] === id) || allowed[0];
    nav.querySelectorAll('a').forEach((a) => a.classList.toggle('on', a.dataset.id === page[0]));
    const mine = ++token;
    main.replaceChildren(loading());
    try {
      const mod = await import(`./pages/${page[0]}.js`);
      const out = h('div');
      await mod.render(out, { me, api, arg: location.hash.split('/')[2] });
      if (mine === token) main.replaceChildren(out);
    } catch (e) { if (mine === token) main.replaceChildren(h('div', { class: 'card' }, h('h2', null, 'Something went wrong'), h('p', { class: 'muted' }, e.message), h('button', { onclick: route }, 'Try again'))); console.error(e); }
  }
  window.onhashchange = route;
  route();
}
api.get('/config').then((c) => { clubName = c.club_name || clubName; document.title = clubName; }).catch(() => {}).finally(() => boot());
try { const t = localStorage.getItem('club_theme'); if (t) document.documentElement.dataset.theme = t; } catch {}
