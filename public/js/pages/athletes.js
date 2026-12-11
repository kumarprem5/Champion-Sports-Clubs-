import { h, money, int, chip, table, pager, modal, confirmBox, field, textIn, selectIn, formData, toast, debounce, fdate, todayISO, initials, loading } from '../ui.js';

const state = { search: '', sport_id: '', category_id: '', coach_id: '', status: '', dues: '', page: 1, sort: 'name', dir: 'asc' };

export async function render(el, { me, api }) {
  const canEdit = me.role === 'admin';
  const [sports, categories, coaches] = await Promise.all([api.get('/sports'), api.get('/categories'), api.get('/coaches')]);
  const list = h('div'); const count = h('span', { class: 'muted' });

  async function load(page = state.page) {
    state.page = page;
    list.replaceChildren(loading());
    const r = await api.get('/athletes', { ...state, limit: 25 });
    count.textContent = `${int(r.total)} athletes`;
    list.replaceChildren(
      table([
        { label: 'Adm. no.', key: 'code', sort: 'code', nowrap: true },
        { label: 'Name', sort: 'name', render: (a) => h('a', { href: 'javascript:void 0', onclick: () => profile(a.id) }, a.name) },
        { label: 'Age', key: 'age', right: true },
        { label: 'Sport', key: 'sport', sort: 'sport' }, { label: 'Category', key: 'category' }, { label: 'Coach', key: 'coach' },
        { label: 'Status', render: (a) => chip(a.status) },
        { label: 'Balance', sort: 'balance', right: true, render: (a) => a.overdue > 0 ? h('span', { style: 'color:var(--bad);font-weight:600' }, money(a.balance)) : money(a.balance) },
        { label: '', render: (a) => h('span', { class: 'nowrap' }, h('button', { class: 'sm', onclick: () => profile(a.id) }, 'View'), canEdit ? [' ', h('button', { class: 'sm', onclick: () => edit(a) }, 'Edit')] : null) },
      ], r.rows, { empty: 'No athletes match these filters', sort: state.sort, dir: state.dir, onSort: (k) => { state.dir = state.sort === k && state.dir === 'asc' ? 'desc' : 'asc'; state.sort = k; load(1); } }),
      pager(r, load));
  }

  async function profile(id) {
    const a = await api.get('/athletes/' + id);
    const dots = h('div', { class: 'dots' }, [...a.recent_attendance].reverse().map((r) => h('div', { class: 'dot ' + r.status, title: `${fdate(r.date)}: ${r.status}` })));
    const pm = modal(a.name, h('div', null,
      h('div', { class: 'profile-head' }, h('div', { class: 'avatar' }, initials(a.name)), h('div', null, h('div', null, h('strong', null, a.code), ' ', chip(a.status)), h('div', { class: 'muted' }, [a.sport, a.category].filter(Boolean).join(' · ') || 'No sport assigned'))),
      h('div', { class: 'grid g2' },
        h('dl', { class: 'kv' }, ...[['Admission no.', a.code], ['Biometric ID', a.biometric_id || '-'], ['Admission date', fdate(a.admission_date)], ['Age', a.age !== null ? a.age + ' years' : '-'], ['Date of birth', fdate(a.dob)], ['Gender', a.gender || '-'], ['Weight', a.weight_kg ? a.weight_kg + ' kg' : '-'], ['Height', a.height_cm ? `${a.height_cm} cm (${Math.floor(Math.round(a.height_cm / 2.54) / 12)} ft ${Math.round(a.height_cm / 2.54) % 12} in)` : '-'], ['Blood group', a.blood_group || '-'], ['Aadhaar', a.aadhaar || '-'], ['Mobile', a.phone || '-'], ['Address', a.address || '-'], ['Joining date', fdate(a.joined_on)],
          ['Father', [a.father_name, a.father_occupation].filter(Boolean).join(', ') || '-'], ["Father's mobile", a.father_phone || '-'], ["Father's Aadhaar", a.father_aadhaar || '-'], ['Mother', [a.mother_name, a.mother_occupation].filter(Boolean).join(', ') || '-'], ['Emergency contact', a.emergency_phone || '-'], ['Coach', a.coach || 'Unassigned']].flatMap(([k, v]) => [h('dt', null, k), h('dd', null, String(v))])),
        h('div', null, h('h3', null, 'Fees'), me.role !== 'coach' ? h('p', { style: 'margin:0 0 8px' }, h('button', { class: 'primary sm', onclick: () => { pm.close(); location.hash = '#/collect/' + a.id; } }, 'Collect fee')) : null, h('p', { style: 'margin:0 0 10px' }, 'Outstanding: ', h('strong', null, money(a.balance)), a.overdue ? h('span', { style: 'color:var(--bad)' }, ` (${money(a.overdue)} overdue)`) : ''),
          h('h3', null, 'Attendance, last 90 days'), h('p', { style: 'margin:0 0 6px' }, a.attendance.days ? `${a.attendance.rate}% over ${a.attendance.days} sessions` : 'No sessions recorded'), dots)),
      h('h3', { style: 'margin-top:16px' }, 'Subscriptions'),
      table([{ label: 'Plan', key: 'plan' }, { label: 'From', render: (s) => fdate(s.start_date) }, { label: 'To', render: (s) => fdate(s.end_date) }, { label: 'Amount', right: true, render: (s) => money(s.amount - s.discount) }, { label: 'Status', render: (s) => chip(s.status) }], a.subscriptions, { empty: 'No subscription yet' }),
      h('h3', { style: 'margin-top:16px' }, 'Recent invoices'),
      table([{ label: 'Description', key: 'description' }, { label: 'Due', render: (i) => fdate(i.due_date) }, { label: 'Amount', right: true, render: (i) => money(i.amount) }, { label: 'Paid', right: true, render: (i) => money(i.paid_amount) }], a.invoices.slice(0, 8), { empty: 'No invoices' })));
  }

  /* height can be typed as 152, 152 cm, 5'4, 5 ft 4 in */
  const parseHeight = (t) => {
    t = (t || '').trim().toLowerCase(); if (!t) return null;
    let m = t.match(/^(\d+(?:\.\d+)?)\s*(?:cm)?$/); if (m) return Number(m[1]);
    m = t.match(/^(\d+)\s*(?:ft|feet|'|′|-|\s)\s*(\d+(?:\.\d+)?)?\s*(?:in|inch|inches|"|″)?$/); if (m) return Math.round((Number(m[1]) * 12 + Number(m[2] || 0)) * 2.54 * 10) / 10;
    return NaN;
  };
  const ftIn = (cm) => { const i = Math.round(cm / 2.54); return `${Math.floor(i / 12)} ft ${i % 12} in`; };

  function edit(a = null) {
    const v = a || { joined_on: todayISO(), admission_date: todayISO(), status: 'active' };
    const sportSel = selectIn('sport_id', sports.filter((s) => s.active || s.id === v.sport_id).map((s) => [s.id, s.name]), v.sport_id, { blank: '- none -' });
    const catSel = selectIn('category_id', [], '', { blank: '- none -' });
    const coachSel = selectIn('coach_id', [], '', { blank: 'Unassigned' });
    const hint = h('div', { class: 'hint' });
    const fill = (keepCat, keepCoach) => {
      const sid = Number(sportSel.value);
      catSel.replaceChildren(h('option', { value: '' }, '- none -'), ...categories.filter((c) => c.sport_id === sid).map((c) => h('option', { value: c.id }, c.name)));
      coachSel.replaceChildren(h('option', { value: '' }, 'Unassigned'), ...coaches.filter((c) => c.status === 'active' && (!sid || c.sport_id === sid)).map((c) => h('option', { value: c.id }, `${c.name} (${c.athletes}/${c.max_athletes})`)));
      catSel.value = keepCat ?? ''; coachSel.value = keepCoach ?? '';
    };
    fill(v.category_id, v.coach_id);
    const err = h('div', { class: 'formerr', role: 'alert' });
    const ageIn = textIn('age_display', '', { readonly: true, tabindex: '-1', placeholder: 'Filled from date of birth' });
    const heightIn = textIn('height_text', v.height_cm ? `${v.height_cm} cm` : '', { placeholder: 'e.g. 152 cm or 5 ft 0 in' });
    const heightHint = h('div', { class: 'hint' }, 'Type in cm, or feet and inches');
    const dobIn = textIn('dob', v.dob, { type: 'date', max: todayISO(), required: true });
    const showAge = () => { const d = dobIn.value ? new Date(dobIn.value) : null; if (!d) { ageIn.value = ''; return; } const n = new Date(); let y = n.getFullYear() - d.getFullYear(); if (n.getMonth() < d.getMonth() || (n.getMonth() === d.getMonth() && n.getDate() < d.getDate())) y--; ageIn.value = y >= 0 ? `${y} years` : ''; };
    const showHeight = () => { const cm = parseHeight(heightIn.value); heightHint.textContent = cm === null ? 'Type in cm, or feet and inches' : Number.isNaN(cm) ? 'Not understood. Try 152 or 5 ft 0 in' : `= ${Math.round(cm)} cm = ${ftIn(cm)}`; };
    showAge(); showHeight();
    dobIn.addEventListener('input', showAge); heightIn.addEventListener('input', showHeight);
    const T = (t) => h('h3', { class: 'section' }, t);
    const body = h('div', null,
      h('div', { class: 'form' },
        T('Admission'),
        field('Admission no.', textIn('admission_no', v.code || '', { placeholder: 'Leave blank to generate' })), field('Admission date', textIn('admission_date', v.admission_date, { type: 'date' })),
        field('Biometric ID (optional)', textIn('biometric_id', v.biometric_id, { placeholder: 'User no. on the fingerprint device' }), 'Used to match punches when you import the device file'), h('div'),
        T('1. Athlete details'),
        h('div', { class: 'full' }, field('Athlete name *', textIn('name', v.name, { required: true }))),
        field('Date of birth *', dobIn), field('Age', ageIn),
        field('Weight (kg)', textIn('weight_kg', v.weight_kg, { type: 'number', min: 10, max: 250, step: '0.1' })), h('label', null, 'Height', heightIn, heightHint),
        field('Gender', selectIn('gender', ['Male', 'Female', 'Other'], v.gender, { blank: '-' })), field('Blood group', selectIn('blood_group', ['A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-'], v.blood_group, { blank: '-' })),
        field('Aadhaar number (optional)', textIn('aadhaar', v.aadhaar, { inputmode: 'numeric', maxlength: 14, placeholder: '12 digits' })), field('Mobile number', textIn('phone', v.phone, { type: 'tel', placeholder: '10 digits' })),
        h('div', { class: 'full' }, field('Full residential address *', h('textarea', { name: 'address', required: true }, v.address || ''))),
        field('Joining date *', textIn('joined_on', v.joined_on, { type: 'date', required: true })), field('Email (optional)', textIn('email', v.email, { type: 'email' })),
        T('2. Parent / guardian details'),
        field("Father's name *", textIn('father_name', v.father_name, { required: true })), field("Father's occupation", textIn('father_occupation', v.father_occupation)),
        field("Father's mobile number *", textIn('father_phone', v.father_phone, { type: 'tel', placeholder: '10 digits' })), field("Father's Aadhaar number (optional)", textIn('father_aadhaar', v.father_aadhaar, { inputmode: 'numeric', maxlength: 14, placeholder: '12 digits' })),
        field("Mother's name", textIn('mother_name', v.mother_name)), field("Mother's occupation", textIn('mother_occupation', v.mother_occupation)),
        field('Emergency contact number *', textIn('emergency_phone', v.emergency_phone, { type: 'tel', placeholder: '10 digits' })), h('div'),
        T('Sport & training'),
        field('Sport', sportSel), field('Category', catSel), field('Coach', coachSel), field('Status', selectIn('status', ['active', 'inactive', 'suspended'], v.status)),
        h('div', { class: 'full' }, field('Notes', h('textarea', { name: 'notes' }, v.notes || '')))), hint, err);
    async function suggest() {
      const b = formData(body);
      if (!b.sport_id || !b.dob) return;
      const r = await api.get('/categories/suggest', { sport_id: b.sport_id, dob: b.dob, gender: b.gender });
      if (r.category) { catSel.value = r.category.id; hint.textContent = `Category set to "${r.category.name}" from age and gender. You can change it.`; }
      else hint.textContent = 'No category matches this age and gender in that sport. Add one under Setup.';
    }
    sportSel.addEventListener('change', () => { fill(); suggest(); });
    dobIn.addEventListener('change', suggest);
    body.querySelector('[name=gender]').addEventListener('change', suggest);
    const collect = () => {
      const d = formData(body); delete d.age_display;
      const cm = parseHeight(d.height_text); delete d.height_text;
      if (Number.isNaN(cm)) throw new Error('Height not understood. Use cm (152) or feet and inches (5 ft 0 in)');
      d.height_cm = cm;
      if (!d.admission_no) delete d.admission_no;
      return d;
    };
    const m = modal(a ? 'Edit athlete' : 'New athlete admission', body, { footer: [h('button', { onclick: () => m.close() }, 'Cancel'),
      a ? h('button', { class: 'danger', onclick: async () => { if (await confirmBox(`Delete ${a.name}? This also deletes their invoices, payments and attendance.`)) { await api.del('/athletes/' + a.id); m.close(); toast('Athlete deleted'); load(); } } }, 'Delete') : null,
      h('button', { class: 'primary', onclick: async () => {
        err.textContent = '';
        try { const d = collect(); const r = a ? await api.put('/athletes/' + a.id, d) : await api.post('/athletes', d); m.close(); toast(a ? 'Saved' : `Admitted with admission no. ${r.code}`); load(); if (!a) { const go = await confirmBox(`${d.name} is admitted. Collect the admission fee now?`, 'Collect fee'); if (go) location.hash = '#/collect/' + r.id; } }
        catch (e) { err.textContent = e.message; body.parentElement.scrollIntoView({ block: 'end' }); }
      } }, 'Save')] });
    m.el.querySelector('.modal').style.width = 'min(820px, 100%)';
  }

  const f = (name, node) => { node.value = state[name]; node.addEventListener('change', () => { state[name] = node.value; if (name === 'sport_id') { state.category_id = ''; catF.value = ''; fillCats(); } load(1); }); return node; };
  const sportF = f('sport_id', selectIn('sport_id', sports.map((s) => [s.id, s.name]), '', { blank: 'All sports' }));
  const catF = f('category_id', selectIn('category_id', [], '', { blank: 'All categories' }));
  const fillCats = () => { catF.replaceChildren(h('option', { value: '' }, 'All categories'), ...categories.filter((c) => !state.sport_id || c.sport_id === Number(state.sport_id)).map((c) => h('option', { value: c.id }, state.sport_id ? c.name : `${c.sport} · ${c.name}`))); catF.value = state.category_id; };
  fillCats();
  const search = h('input', { type: 'search', placeholder: 'Search name, adm. no., mobile…', value: state.search, 'aria-label': 'Search athletes', oninput: debounce(() => { state.search = search.value; load(1); }) });
  el.append(
    h('div', { class: 'pagehead' }, h('div', null, h('h1', null, 'Athletes'), count),
      h('div', { class: 'actions' }, h('button', { onclick: () => api.download('/export/athletes', state).catch((e) => toast(e.message, true)) }, '⬇ Export CSV'), canEdit ? h('button', { class: 'primary', onclick: () => edit() }, '+ Add athlete') : null)),
    h('div', { class: 'filters' }, search, sportF, catF,
      f('coach_id', selectIn('coach_id', [['none', 'No coach'], ...coaches.map((c) => [c.id, c.name])], '', { blank: 'All coaches' })),
      f('status', selectIn('status', ['active', 'inactive', 'suspended'], '', { blank: 'Any status' })),
      f('dues', selectIn('dues', [['1', 'Has overdue fees']], '', { blank: 'All fee states' }))),
    list);
  await load();
}
