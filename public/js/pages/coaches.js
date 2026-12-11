import { h, money, int, pct, chip, table, modal, confirmBox, field, textIn, selectIn, formData, toast, fdate, todayISO } from '../ui.js';

export async function render(el, { me, api }) {
  const canEdit = me.role === 'admin';
  const body = h('div');
  const sportsP = api.get('/sports');

  async function load() {
    const [coaches, stats, sports, unassigned] = await Promise.all([api.get('/coaches'), api.get('/analytics/coaches'), sportsP, api.get('/athletes', { coach_id: 'none', status: 'active', limit: 1 })]);
    const st = Object.fromEntries(stats.map((s) => [s.id, s]));
    const loadBar = (c) => { const p = c.max_athletes ? c.athletes / c.max_athletes : 0; return h('div', { style: 'display:flex;gap:8px;align-items:center' }, h('div', { class: 'bar-load ' + (p >= 1 ? 'full' : p >= 0.85 ? 'high' : ''), title: `${c.athletes} of ${c.max_athletes}` }, h('div', { style: `width:${Math.min(p, 1) * 100}%` })), h('span', { class: 'num small nowrap' }, `${c.athletes}/${c.max_athletes}`)); };
    body.replaceChildren(
      unassigned.total ? h('div', { class: 'card', style: 'margin-bottom:14px;display:flex;justify-content:space-between;gap:12px;align-items:center;flex-wrap:wrap' },
        h('div', null, h('strong', null, `${int(unassigned.total)} active athletes have no coach.`), h('div', { class: 'muted' }, 'Distribute them across coaches of the same sport, keeping each coach under their limit.')),
        canEdit ? h('button', { class: 'primary', onclick: () => autoAssign(sports) }, 'Auto-distribute…') : null) : null,
      table([
        { label: 'Coach', render: (c) => h('a', { href: 'javascript:void 0', onclick: () => roster(c.id) }, c.name) },
        { label: 'Sport', key: 'sport' }, { label: 'Phone', key: 'phone' }, { label: 'Status', render: (c) => chip(c.status) },
        { label: 'Athletes', render: loadBar },
        { label: 'Attendance 30d', right: true, render: (c) => pct(st[c.id]?.attendance_rate) },
        { label: 'Collected 90d', right: true, render: (c) => money(st[c.id]?.revenue_90d) },
        { label: 'Overdue', right: true, render: (c) => st[c.id]?.overdue ? h('span', { style: 'color:var(--bad)' }, money(st[c.id].overdue)) : '-' },
        { label: '', render: (c) => h('span', { class: 'nowrap' }, h('button', { class: 'sm', onclick: () => roster(c.id) }, 'Athletes'), canEdit ? [' ', h('button', { class: 'sm', onclick: () => edit(c, sports) }, 'Edit')] : null) },
      ], coaches, { empty: 'No coaches yet' }));
  }

  async function roster(id) {
    const [c, others] = await Promise.all([api.get('/coaches/' + id), api.get('/coaches')]);
    const picked = new Set();
    const target = selectIn('t', [['', 'Unassign (no coach)'], ...others.filter((o) => o.id !== id && o.status === 'active').map((o) => [o.id, `${o.name} (${o.athletes}/${o.max_athletes})`])], '', { blank: undefined });
    const mv = h('button', { disabled: true, onclick: async () => { await api.post('/coaches/assign', { coach_id: target.value || null, athlete_ids: [...picked] }); toast(`Moved ${picked.size} athletes`); m.close(); load(); } }, 'Move selected');
    const rows = c.roster.map((a) => h('tr', null, canEdit ? h('td', null, h('input', { type: 'checkbox', style: 'width:auto', 'aria-label': 'Select ' + a.name, onchange: (e) => { e.target.checked ? picked.add(a.id) : picked.delete(a.id); mv.disabled = !picked.size; mv.textContent = picked.size ? `Move ${picked.size} selected` : 'Move selected'; } })) : null, h('td', null, a.name), h('td', { class: 'muted' }, a.code), h('td', null, a.category || '-'), h('td', null, chip(a.status))));
    const m = modal(`${c.name} · ${c.athletes} athletes`, h('div', null,
      canEdit && c.roster.length ? h('div', { class: 'filters' }, h('label', null, 'Move selected athletes to', target), mv) : null,
      c.roster.length ? h('div', { class: 'tablewrap', style: 'max-height:55vh' }, h('table', null, h('thead', null, h('tr', null, canEdit ? h('th') : null, ...['Name', 'ID', 'Category', 'Status'].map((t) => h('th', null, t)))), h('tbody', null, rows))) : h('div', { class: 'empty' }, 'No athletes assigned')));
  }

  function autoAssign(sports) {
    const sp = selectIn('sport_id', sports.map((s) => [s.id, `${s.name} (${s.coaches} coaches)`]), sports[0]?.id);
    const re = h('input', { type: 'checkbox', style: 'width:auto' }); const err = h('div', { class: 'formerr' });
    const m = modal('Auto-distribute athletes', h('div', null, h('div', { class: 'form' }, field('Sport', sp)),
      h('label', { style: 'margin-top:12px;display:flex;gap:8px;align-items:center' }, re, 'Re-balance everyone (clears existing assignments for this sport first)'),
      h('p', { class: 'hint' }, 'Athletes are given to the coach with the lowest load relative to their limit. Without re-balancing, only athletes with no coach are moved.'), err),
      { footer: [h('button', { onclick: () => m.close() }, 'Cancel'), h('button', { class: 'primary', onclick: async () => { try { const r = await api.post('/coaches/auto-assign', { sport_id: sp.value, rebalance: re.checked }); m.close(); toast(`Assigned ${r.assigned}` + (r.unassigned ? `; ${r.unassigned} left because all coaches are at their limit` : '')); load(); } catch (e) { err.textContent = e.message; } } }, 'Distribute')] });
  }

  function edit(c, sports) {
    const v = c || { status: 'active', max_athletes: 30, joined_on: todayISO() };
    const err = h('div', { class: 'formerr', role: 'alert' });
    const form = h('div', null, h('div', { class: 'form' },
      field('Name *', textIn('name', v.name)), field('Sport', selectIn('sport_id', sports.map((s) => [s.id, s.name]), v.sport_id, { blank: '-' })),
      field('Phone', textIn('phone', v.phone, { type: 'tel' })), field('Email', textIn('email', v.email, { type: 'email' })),
      field('Qualification', textIn('qualification', v.qualification)), field('Joined on', textIn('joined_on', v.joined_on, { type: 'date' })),
      field('Monthly salary (₹)', textIn('salary', v.salary, { type: 'number', min: 0 })), field('Max athletes', textIn('max_athletes', v.max_athletes, { type: 'number', min: 1 }), 'Used for load bars and auto-distribution'),
      field('Status', selectIn('status', ['active', 'inactive'], v.status))), err);
    const m = modal(c ? 'Edit coach' : 'New coach', form, { footer: [h('button', { onclick: () => m.close() }, 'Cancel'),
      c ? h('button', { class: 'danger', onclick: async () => { if (await confirmBox(`Delete ${c.name}? Their athletes become unassigned.`)) { await api.del('/coaches/' + c.id); m.close(); load(); } } }, 'Delete') : null,
      h('button', { class: 'primary', onclick: async () => { try { c ? await api.put('/coaches/' + c.id, formData(form)) : await api.post('/coaches', formData(form)); m.close(); toast('Saved'); load(); } catch (e) { err.textContent = e.message; } } }, 'Save')] });
  }

  el.append(h('div', { class: 'pagehead' }, h('h1', null, 'Coaches'), canEdit ? h('button', { class: 'primary', onclick: async () => edit(null, await sportsP) }, '+ Add coach') : null), body);
  await load();
}
