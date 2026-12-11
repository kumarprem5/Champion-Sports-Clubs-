import { h, int, chip, table, modal, confirmBox, field, textIn, selectIn, formData, toast } from '../ui.js';

export async function render(el, { me, api }) {
  const panel = h('div'); let tab = 'sports';
  const names = { sports: 'Sports', categories: 'Categories', users: 'Staff logins', account: 'My password', backup: 'Backup & restore', reset: 'Clear all data' };
  const tabs = h('div', { class: 'tabs', role: 'tablist' });
  const drawTabs = () => tabs.replaceChildren(...Object.entries(names).map(([k, v]) => h('button', { role: 'tab', class: k === tab ? 'on' : '', 'aria-selected': String(k === tab), onclick: () => { tab = k; drawTabs(); show(); } }, v)));
  const show = () => views[tab]().catch((e) => toast(e.message, true));
  const form = (title, fields, onSave, onDelete) => { const err = h('div', { class: 'formerr', role: 'alert' }); const f = h('div', null, h('div', { class: 'form' }, fields), err);
    const m = modal(title, f, { small: true, footer: [h('button', { onclick: () => m.close() }, 'Cancel'), onDelete ? h('button', { class: 'danger', onclick: async () => { try { if (await confirmBox('Delete this? Athletes keep their records but lose this link.')) { await onDelete(); m.close(); show(); } } catch (e) { err.textContent = e.message; } } }, 'Delete') : null, h('button', { class: 'primary', onclick: async () => { try { await onSave(formData(f)); m.close(); toast('Saved'); show(); } catch (e) { err.textContent = e.message; } } }, 'Save')] }); };

  const views = {
    async sports() {
      const rows = await api.get('/sports');
      const edit = (s) => form(s ? 'Edit sport' : 'New sport', [field('Name *', textIn('name', s?.name)), field('Description', textIn('description', s?.description)), field('Status', selectIn('active', [[1, 'Active'], [0, 'Retired']], s?.active ?? 1))], (d) => { d.active = Number(d.active); return s ? api.put('/sports/' + s.id, d) : api.post('/sports', d); }, s && (() => api.del('/sports/' + s.id)));
      panel.replaceChildren(h('div', { class: 'filters' }, h('button', { class: 'primary', onclick: () => edit() }, '+ New sport')), table([{ label: 'Sport', key: 'name' }, { label: 'Athletes', key: 'athletes', right: true }, { label: 'Coaches', key: 'coaches', right: true }, { label: 'Status', render: (s) => chip(s.active ? 'active' : 'inactive') }, { label: '', render: (s) => h('button', { class: 'sm', onclick: () => edit(s) }, 'Edit') }], rows));
    },
    async categories() {
      const [rows, sports] = await Promise.all([api.get('/categories'), api.get('/sports')]);
      const edit = (c) => form(c ? 'Edit category' : 'New category', [field('Sport', selectIn('sport_id', sports.map((s) => [s.id, s.name]), c?.sport_id)), field('Name *', textIn('name', c?.name, { placeholder: 'Under 14 Boys' })), field('Min age', textIn('min_age', c?.min_age ?? 0, { type: 'number', min: 0 })), field('Max age', textIn('max_age', c?.max_age ?? 99, { type: 'number', min: 0 })), field('Gender', selectIn('gender', ['Any', 'Male', 'Female'], c?.gender || 'Any'))], (d) => c ? api.put('/categories/' + c.id, d) : api.post('/categories', d), c && (() => api.del('/categories/' + c.id)));
      panel.replaceChildren(h('p', { class: 'muted', style: 'margin-top:0' }, 'Categories group athletes within a sport by age and gender. When you add an athlete, the matching category is suggested automatically.'), h('div', { class: 'filters' }, h('button', { class: 'primary', onclick: () => edit() }, '+ New category')),
        table([{ label: 'Sport', key: 'sport' }, { label: 'Category', key: 'name' }, { label: 'Ages', render: (c) => `${c.min_age}-${c.max_age}` }, { label: 'Gender', key: 'gender' }, { label: 'Athletes', key: 'athletes', right: true }, { label: '', render: (c) => h('button', { class: 'sm', onclick: () => edit(c) }, 'Edit') }], rows));
    },
    async users() {
      const [rows, coaches] = await Promise.all([api.get('/users'), api.get('/coaches')]);
      const add = () => form('New staff login', [field('Name *', textIn('name')), field('Username *', textIn('username')), field('Role', selectIn('role', [['admin', 'Admin (everything)'], ['accountant', 'Accountant (fees, read-only elsewhere)'], ['coach', 'Coach (can only mark attendance for their own athletes)']], 'coach')), field('Linked coach (required for coach role)', selectIn('coach_id', coaches.map((c) => [c.id, c.name]), '', { blank: '-' }), 'A coach login sees nothing except attendance of this coach\u2019s own athletes'), field('Password * (8+ characters)', textIn('password', '', { type: 'password', autocomplete: 'new-password' }))], (d) => api.post('/users', d));
      panel.replaceChildren(h('div', { class: 'filters' }, h('button', { class: 'primary', onclick: add }, '+ New login')), table([{ label: 'Name', key: 'name' }, { label: 'Username', key: 'username' }, { label: 'Role', key: 'role' }, { label: '', render: (u) => u.id === me.id ? h('span', { class: 'muted' }, 'You') : h('button', { class: 'sm danger', onclick: async () => { if (await confirmBox(`Remove login for ${u.name}?`, 'Remove')) { await api.del('/users/' + u.id); show(); } } }, 'Remove') }], rows));
    },
    async backup() {
      const list = await api.get('/admin/backups');
      const err = h('div', { class: 'formerr', role: 'alert' });
      const file = h('input', { type: 'file', accept: '.db', 'aria-label': 'Backup file' });
      panel.replaceChildren(h('div', { class: 'grid g2' },
        h('div', { class: 'card' }, h('h2', null, 'Download a backup'),
          h('p', { class: 'muted' }, 'Saves everything (athletes, fees, attendance, logins) in one file. Do this regularly and keep copies somewhere other than this server, such as Google Drive or a USB drive.'),
          h('button', { class: 'primary', onclick: () => api.download('/admin/backup').then(() => toast('Backup downloaded')).catch((e) => toast(e.message, true)) }, '⬇ Download backup')),
        h('div', { class: 'card', style: 'border-color:var(--warn)' }, h('h2', null, 'Restore from a backup'),
          h('p', { class: 'muted' }, 'Replaces ALL current data with the contents of a backup file. A safety copy of today\u2019s data is saved first. You will be signed out and must use the logins stored in the backup.'),
          file, err,
          h('button', { class: 'danger', style: 'margin-top:12px', onclick: async () => {
            err.textContent = ''; if (!file.files[0]) { err.textContent = 'Choose a backup file first'; return; }
            if (!(await confirmBox(`Replace all current data with "${file.files[0].name}"?`, 'Restore'))) return;
            try { const r = await api.upload('/admin/restore', file.files[0]); toast(`Restored ${r.restored_rows} records. Signing out...`); setTimeout(() => { try { localStorage.removeItem('club_token'); } catch {} location.hash = ''; location.reload(); }, 1500); } catch (e) { err.textContent = e.message; } } }, 'Restore')),
        h('div', { class: 'card', style: 'grid-column:1/-1' }, h('h2', null, 'Automatic backups on this server'),
          h('p', { class: 'muted', style: 'margin-top:-6px' }, 'One is made each day (last 14 kept) and a copy is saved before every restore. They sit on the same disk as your data, so they protect against mistakes, not against losing the server. Download a copy to be safe.'),
          table([{ label: 'File', key: 'name' }, { label: 'Date', render: (b) => new Date(b.when).toLocaleString('en-IN') }, { label: 'Size', right: true, render: (b) => (b.bytes / 1024 / 1024).toFixed(2) + ' MB' }, { label: '', render: (b) => h('button', { class: 'sm', onclick: () => api.download('/admin/backups/' + encodeURIComponent(b.name)).catch((e) => toast(e.message, true)) }, 'Download') }], list, { empty: 'No automatic backups yet' }))));
    },
    async reset() {
      const err = h('div', { class: 'formerr', role: 'alert' });
      const box = textIn('confirm', '', { placeholder: 'DELETE ALL DATA', autocomplete: 'off' });
      panel.replaceChildren(h('div', { class: 'card', style: 'max-width:560px;border-color:var(--bad)' },
        h('h2', { style: 'color:var(--bad)' }, 'Clear all data'),
        h('p', null, 'Use this once to remove demo or test data before you start real work. It permanently deletes all athletes, coaches, sports, categories, fee plans, subscriptions, invoices, payments and attendance, and all non-admin staff logins.'),
        h('p', { class: 'muted' }, 'Admin logins are kept. This cannot be undone. Download your CSV exports first if you are unsure.'),
        field('Type DELETE ALL DATA to confirm', box), err,
        h('button', { class: 'danger', style: 'margin-top:12px', onclick: async () => { err.textContent = ''; try { const r = await api.post('/admin/clear-data', { confirm: box.value }); box.value = ''; toast(`All data cleared. ${r.staff_logins_removed} staff logins removed.`); } catch (e) { err.textContent = e.message; } } }, 'Delete everything')));
    },
    async account() {
      const err = h('div', { class: 'formerr', role: 'alert' });
      const f = h('div', { style: 'max-width:360px' }, h('div', { class: 'form', style: 'grid-template-columns:1fr' }, field('Current password', textIn('old_password', '', { type: 'password', autocomplete: 'current-password' })), field('New password (8+ characters)', textIn('new_password', '', { type: 'password', autocomplete: 'new-password' }))), err,
        h('button', { class: 'primary', style: 'margin-top:12px', onclick: async () => { err.textContent = ''; try { await api.post('/change-password', formData(f)); toast('Password changed'); f.querySelectorAll('input').forEach((i) => (i.value = '')); } catch (e) { err.textContent = e.message; } } }, 'Change password'));
      panel.replaceChildren(f);
    },
  };
  el.append(h('div', { class: 'pagehead' }, h('h1', null, 'Setup')), tabs, panel); drawTabs(); await show();
}
