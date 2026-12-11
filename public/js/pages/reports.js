import { h, money, int, pct, chip, table, toast, selectIn, field, loading, daysAgo, todayISO } from '../ui.js';
import { hbar, columns, line, share, SERIES } from '../charts.js';

const DOW = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

export async function render(el, { me, api }) {
  const finance = me.role !== 'coach';
  const sports = await api.get('/sports');
  const panel = h('div'); let tab = 'athletes'; const f = { sport_id: '' };
  const tabsDef = { athletes: 'Athletes', coaches: 'Coaches', attendance: 'Attendance', ...(finance ? { revenue: 'Revenue', dues: 'Dues' } : {}) };
  const tabs = h('div', { class: 'tabs', role: 'tablist' });
  const drawTabs = () => tabs.replaceChildren(...Object.entries(tabsDef).map(([k, v]) => h('button', { role: 'tab', 'aria-selected': String(k === tab), class: k === tab ? 'on' : '', onclick: () => { tab = k; drawTabs(); show(); } }, v)));
  const card = (title, node, sub) => h('div', { class: 'card' }, h('h2', null, title), sub ? h('p', { class: 'muted small', style: 'margin:-8px 0 10px' }, sub) : null, node);
  const dist = (by) => api.get('/analytics/distribution', { by, sport_id: f.sport_id });
  const show = async () => { panel.replaceChildren(loading()); try { const n = await views[tab](); panel.replaceChildren(n); } catch (e) { panel.replaceChildren(card('Could not load', h('p', null, e.message))); } };

  const views = {
    async athletes() {
      const [cat, age, gender, sport, matrix, plan, trends] = await Promise.all([dist('category'), dist('age'), dist('gender'), api.get('/analytics/distribution', { by: 'sport' }), api.get('/analytics/sport-matrix'), api.get('/analytics/distribution', { by: 'plan' }), api.get('/analytics/trends', { months: 12 })]);
      const m = f.sport_id ? matrix.filter((r) => r.sport === sports.find((s) => s.id === Number(f.sport_id))?.name) : matrix;
      return h('div', { class: 'grid g2' },
        card('By category', hbar(cat, { label: 'Athletes by category' }), 'Active athletes'), card('By age group', columns(age.map((a) => a.label), [{ name: 'Athletes', values: age.map((a) => a.value), color: SERIES[0] }], { height: 200 })),
        card('By gender', share(gender)), card('Active athletes per sport', hbar(sport, { label: 'Athletes by sport' })),
        card('New athletes per month', columns(trends.map((t) => t.month.slice(2)), [{ name: 'New athletes', values: trends.map((t) => t.new_athletes), color: SERIES[2] }], { height: 200 })), card('Active subscriptions by plan', hbar(plan.map((p) => ({ label: p.label, value: p.value })))),
        h('div', { class: 'card', style: 'grid-column:1/-1' }, h('h2', null, 'Sport × category matrix'), table([{ label: 'Sport', key: 'sport' }, { label: 'Category', key: 'category' }, { label: 'Boys/Men', key: 'male', right: true }, { label: 'Girls/Women', key: 'female', right: true }, { label: 'Total', key: 'total', right: true }], m, { empty: 'No categories' })));
    },
    async coaches() {
      const rows = await api.get('/analytics/coaches');
      const active = rows.filter((r) => r.status === 'active');
      return h('div', { class: 'grid g2' },
        card('Load per coach (athletes vs limit)', hbar(active.map((r) => ({ label: r.name, value: r.athletes, color: r.athletes >= r.capacity ? 'var(--s8)' : undefined })), { label: 'Athletes per coach' }), 'Red = at or over the coach’s limit'),
        card('Attendance rate of each coach’s athletes (30 days)', hbar(active.filter((r) => r.attendance_rate !== null).sort((a, b) => b.attendance_rate - a.attendance_rate).map((r) => ({ label: r.name, value: r.attendance_rate })), { fmt: (v) => v + '%', max: 100, color: SERIES[2] })),
        h('div', { class: 'card', style: 'grid-column:1/-1' }, h('h2', null, 'Coach summary'), table([{ label: 'Coach', key: 'name' }, { label: 'Sport', key: 'sport' }, { label: 'Athletes', right: true, render: (r) => `${r.athletes}/${r.capacity}` }, { label: 'Attendance 30d', right: true, render: (r) => pct(r.attendance_rate) }, ...(finance ? [{ label: 'Collected 90d', right: true, render: (r) => money(r.revenue_90d) }, { label: 'Overdue', right: true, render: (r) => money(r.overdue) }] : [])], rows)));
    },
    async attendance() {
      const a = await api.get('/analytics/attendance', { days: 60, sport_id: f.sport_id });
      const wk = DOW.map((d, i) => ({ label: d, value: a.by_weekday.find((x) => x.dow === i)?.value ?? 0 })).filter((d) => d.value);
      return h('div', { class: 'grid g2' },
        card('Daily attendance rate, last 60 days', line(a.daily.map((d) => ({ label: d.label, value: d.value })), { min: 0, max: 100 }), 'Present + late as a share of athletes marked that day'),
        card('By weekday', columns(wk.map((d) => d.label), [{ name: 'Rate %', values: wk.map((d) => d.value), color: SERIES[0] }], { height: 200 })),
        card('By sport', hbar(a.by_sport, { fmt: (v) => v + '%', max: 100, color: SERIES[2] })), card('Status mix', share(a.by_status)),
        h('div', { class: 'card', style: 'grid-column:1/-1' }, h('h2', null, 'Athletes at risk'), h('p', { class: 'muted small', style: 'margin:-8px 0 10px' }, 'Below 60% with at least 5 sessions recorded in the period. Worth a call to the guardian.'),
          table([{ label: 'Athlete', render: (r) => `${r.name} (${r.code})` }, { label: 'Sport', key: 'sport' }, { label: 'Coach', key: 'coach' }, { label: 'Sessions', key: 'days', right: true }, { label: 'Rate', right: true, render: (r) => h('span', { class: 'chip bad' }, r.rate + '%') }], a.at_risk, { empty: 'No athletes below 60%' })));
    },
    async revenue() {
      const [t, r] = await Promise.all([api.get('/analytics/trends', { months: 12 }), api.get('/analytics/revenue')]);
      const rate = t.map((x) => ({ label: x.month, value: x.billed ? Math.round((x.collected / x.billed) * 100) : 0 }));
      return h('div', { class: 'grid g2' },
        card('Billed vs collected by month', columns(t.map((x) => x.month.slice(2)), [{ name: 'Billed', values: t.map((x) => x.billed), color: SERIES[0] }, { name: 'Collected', values: t.map((x) => x.collected), color: SERIES[2] }])),
        card('Collected as % of billed (same month)', line(rate, { min: 0, max: 100 }), 'Late payments for older invoices count in the month they were paid, so this can exceed 100%'),
        card('Revenue by sport, last 12 months', hbar(r.by_sport, { fmt: money })), card('Payment methods', share(r.by_method, { fmt: money })), card('Revenue by coach’s athletes', hbar(r.by_coach, { fmt: money, color: SERIES[6] })));
    },
    async dues() {
      const d = await api.get('/analytics/dues');
      return h('div', { class: 'grid g2' }, card('Outstanding by age', share(d.buckets, { fmt: money })), card('Invoices by age', hbar(d.buckets.map((b) => ({ label: b.label, value: b.invoices })), { color: SERIES[3] })),
        h('div', { class: 'card', style: 'grid-column:1/-1' }, h('h2', null, 'Largest overdue balances'), table([{ label: 'Athlete', render: (r) => `${r.name} (${r.code})` }, { label: 'Sport', key: 'sport' }, { label: 'Contact', render: (r) => r.guardian_phone || r.phone || '-' }, { label: 'Oldest due', key: 'oldest' }, { label: 'Overdue', right: true, render: (r) => money(r.due) }], d.top)));
    },
  };

  const sportSel = selectIn('s', sports.map((s) => [s.id, s.name]), '', { blank: 'All sports' }); sportSel.onchange = () => { f.sport_id = sportSel.value; show(); };
  el.append(h('div', { class: 'pagehead' }, h('h1', null, 'Reports & Analysis'), h('div', { class: 'actions' }, field('', sportSel), h('button', { onclick: () => window.print() }, '🖶 Print'),
    h('button', { onclick: () => api.download('/export/attendance', { from: daysAgo(89), to: todayISO() }).catch((e) => toast(e.message, true)) }, '⬇ Attendance CSV'), finance ? h('button', { onclick: () => api.download('/export/payments').catch((e) => toast(e.message, true)) }, '⬇ Payments CSV') : null)), tabs, panel);
  drawTabs(); await show();
}
