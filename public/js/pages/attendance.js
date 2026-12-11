import { h, int, chip, table, toast, selectIn, field, textIn, todayISO, daysAgo, pct, fdate, loading, modal } from '../ui.js';
import { clubName, absentMessage } from '../whatsapp.js';
import { openBulk } from '../bulk.js';
import { openBirthdays } from '../birthdays.js';

export async function render(el, { me, api }) {
  const { sports, categories, coaches } = await api.get('/attendance/filters');
  const club = await clubName();
  const isCoach = me.role === 'coach';
  const f = { date: todayISO(), sport_id: '', category_id: '', coach_id: '' };
  let rows = [], dirty = false;
  const box = h('div'); const saveBtn = h('button', { class: 'primary', disabled: true }, 'Save attendance'); const info = h('span', { class: 'muted' });
  const STATES = ['present', 'late', 'absent', 'excused'];

  async function load() {
    box.replaceChildren(loading());
    const r = await api.get('/attendance/roster', f);
    rows = r.rows.map((x) => ({ ...x, orig: x.status })); dirty = false; draw();
  }
  function draw() {
    const cnt = (s) => rows.filter((r) => r.status === s).length;
    info.textContent = `${rows.length} athletes · ${cnt('present')} present · ${cnt('late')} late · ${cnt('absent')} absent · ${cnt('excused')} excused · ${rows.filter((r) => !r.status).length} not marked`;
    saveBtn.disabled = !rows.some((r) => r.status !== r.orig);
    if (!rows.length) { box.replaceChildren(h('div', { class: 'card empty' }, 'No active athletes match these filters')); return; }
    box.replaceChildren(h('div', { class: 'card', style: 'padding:0' }, rows.map((r) => {
      const seg = h('div', { class: 'seg', role: 'group', 'aria-label': 'Attendance for ' + r.name }, STATES.map((s) => h('button', { 'data-s': s, class: r.status === s ? 'on' : '', 'aria-pressed': String(r.status === s), onclick: () => { r.status = r.status === s ? null : s; draw(); } }, s[0].toUpperCase() + s.slice(1))));
      return h('div', { class: 'att-row' }, h('div', null, h('strong', null, r.name), ' ', h('span', { class: 'muted small' }, `${r.code} · ${r.category || r.sport || ''}`)), seg);
    })));
  }
  function importBio() {
    const file = h('input', { type: 'file', accept: '.csv,.txt,.dat,.log,.tsv', 'aria-label': 'Punch file' });
    const lateIn = textIn('late_after', '', { type: 'time' });
    const over = h('input', { type: 'checkbox', style: 'width:auto' });
    const out = h('div', { style: 'margin-top:14px' }); const err = h('div', { class: 'formerr', role: 'alert' });
    const run = async (commit) => {
      err.textContent = ''; if (!file.files[0]) { err.textContent = 'Choose the punch file from your device first'; return; }
      const q = new URLSearchParams({ commit: commit ? '1' : '0', overwrite: over.checked ? '1' : '0' }); if (lateIn.value) q.set('late_after', lateIn.value);
      try {
        const r = await api.upload('/attendance/import?' + q, file.files[0]);
        const row = (k, v) => h('tr', null, h('td', null, k), h('td', { class: 'r num' }, h('strong', null, String(v))));
        out.replaceChildren(h('h3', null, r.committed ? 'Imported' : 'Preview (nothing saved yet)'),
          h('div', { class: 'tablewrap' }, h('table', null, h('tbody', null,
            row('Punches read from file', int(r.lines_read)), row('Punches matched to athletes', int(r.punches_matched)), row('Athletes with attendance', int(r.people)),
            row('Date range', r.first_date ? `${fdate(r.first_date)} to ${fdate(r.last_date)}` : '-'),
            row('New Present marks', int(r.new_present)), row('New Late marks', int(r.new_late)),
            row('Existing marks kept', int(r.kept_existing)), row('Existing marks overwritten', int(r.overwritten)),
            row('Skipped: future dates / inactive athletes / before joining', `${r.skipped.future} / ${r.skipped.inactive_athletes} / ${r.skipped.before_joining}`),
            row('Lines that could not be read', r.bad_lines.count)))),
          r.unknown_total ? h('div', { style: 'margin-top:10px' }, h('strong', null, `${r.unknown_total} device ID${r.unknown_total > 1 ? 's' : ''} not linked to any athlete: `), h('span', { class: 'muted' }, r.unknown_ids.map((u) => `${u.id} (${u.punches})`).join(', ') + (r.unknown_total > r.unknown_ids.length ? ' …' : '')), h('div', { class: 'hint' }, 'Add each athlete\u2019s Biometric ID on their profile (Athletes > Edit), then import again.')) : null,
          r.bad_lines.count ? h('div', { class: 'hint' }, 'Example unreadable lines: ' + r.bad_lines.samples.map((b) => `#${b.line} "${b.text}"`).join('  |  ')) : null);
        if (commit) { toast(`Imported ${r.new_present + r.new_late} marks`); load(); }
      } catch (e) { err.textContent = e.message; }
    };
    modal('Import biometric attendance', h('div', null,
      h('p', { class: 'muted', style: 'margin-top:0' }, 'Export the punch log from your fingerprint or face device (CSV or text file) and upload it here. The first punch of each athlete each day marks them Present, or Late if after the time you set.'),
      h('div', { class: 'form' }, h('div', { class: 'full' }, field('Punch file', file)), field('Mark Late after (optional)', lateIn, 'Leave empty to mark everyone Present'),
        h('label', { style: 'display:flex;gap:8px;align-items:center;align-self:end;padding-bottom:8px' }, over, 'Replace marks already saved for those days')),
      err, h('div', { style: 'display:flex;gap:8px;margin-top:12px' }, h('button', { onclick: () => run(false) }, 'Preview'), h('button', { class: 'primary', onclick: () => run(true) }, 'Import')), out));
  }
  /** Short WhatsApp message to the father of every athlete saved as absent on the chosen date. */
  function notifyAbsent() {
    const absent = rows.filter((r) => r.orig === 'absent');
    if (!absent.length) { toast('No saved absent athletes for this date'); return; }
    openBulk(absent.map((r) => ({ id: r.id, name: r.name, sub: `Father: ${r.father_name || '-'}`, phone: r.parent_phone,
      make: ({ lang }) => absentMessage({ club, athlete: r.name, gender: r.gender, father: r.father_name, date: f.date, coach: r.coach, lang }) })),
      { title: `Absent on ${fdate(f.date)}: message parents`, intro: 'A short, friendly message to the father of each absent athlete. Pick who to message, then send them one after another.', csvName: `absent-${f.date}.csv` });
  }
  /** Today's birthdays among the athletes this login can see. */
  async function birthdayCard() {
    let list = []; try { list = await api.get('/birthdays', { days: 0 }); } catch { return null; }
    if (!list.length) return null;
    return h('div', { class: 'card', style: 'margin-bottom:14px;border-color:var(--s4)' },
      h('div', { style: 'display:flex;justify-content:space-between;gap:10px;align-items:center;flex-wrap:wrap' },
        h('div', null, h('h2', { style: 'margin:0 0 4px' }, `🎂 Birthdays today (${list.length})`), h('div', { class: 'muted' }, list.map((b) => `${b.name} (${b.turning})`).join(' · '))),
        h('button', { class: 'primary', onclick: () => openBirthdays(list, club) }, '🎁 Send birthday wishes…')));
  }
  const bulk = (s) => { rows.forEach((r) => { if (!r.status) r.status = s; }); draw(); };
  saveBtn.onclick = async () => {
    const changed = rows.filter((r) => r.status !== r.orig).map((r) => ({ athlete_id: r.id, status: r.status }));
    try {
      const newAbsent = rows.filter((r) => r.status === 'absent' && r.orig !== 'absent').length;
      saveBtn.disabled = true; await api.post('/attendance/bulk', { date: f.date, records: changed }); toast(`Saved ${changed.length} marks`);
      await load(); if (newAbsent) notifyAbsent();
    } catch (e) { toast(e.message, true); draw(); }
  };

  const sel = (name, node) => { node.value = f[name]; node.addEventListener('change', async () => { if (dirty || rows.some((r) => r.status !== r.orig)) if (!confirm('You have unsaved changes. Discard them?')) { node.value = f[name]; return; } f[name] = node.value; if (name === 'sport_id') { f.category_id = ''; catSel.replaceChildren(h('option', { value: '' }, 'All categories'), ...categories.filter((c) => !f.sport_id || c.sport_id === Number(f.sport_id)).map((c) => h('option', { value: c.id }, c.name))); } load(); }); return node; };
  const dateIn = sel('date', textIn('date', f.date, { type: 'date', max: todayISO() }));
  const sportSel = sel('sport_id', selectIn('s', sports.map((s) => [s.id, s.name]), '', { blank: 'All sports' }));
  const catSel = sel('category_id', selectIn('c', [], '', { blank: 'All categories' }));
  const coachSel = sel('coach_id', selectIn('co', coaches.map((c) => [c.id, c.name]), '', { blank: 'All coaches' }));
  sportSel.name = ''; dateIn.name = '';
  el.append(
    h('div', { class: 'pagehead' }, h('h1', null, 'Daily attendance'), h('div', { class: 'actions' },
      me.role === 'admin' ? h('button', { onclick: importBio }, '⇪ Import biometric file') : null,
      h('button', { onclick: notifyAbsent }, '📲 WhatsApp absent parents'),
      me.role === 'admin' ? h('button', { onclick: () => api.download('/export/attendance', { from: daysAgo(29), to: todayISO() }).catch((e) => toast(e.message, true)) }, '⬇ Export last 30 days') : null, saveBtn)),
    await birthdayCard(),
    h('div', { class: 'filters' }, field('Date', dateIn), field('Sport', sportSel), field('Category', catSel), isCoach ? null : field('Coach', coachSel),
      h('div', { class: 'actions', style: 'display:flex;gap:6px' }, h('button', { onclick: () => bulk('present') }, 'Mark rest present'), h('button', { onclick: () => bulk('absent') }, 'Mark rest absent'))),
    h('p', { style: 'margin:0 0 10px' }, info), box);
  window.onbeforeunload = null;
  await load();
}
