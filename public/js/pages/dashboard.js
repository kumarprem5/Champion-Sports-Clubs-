import { h, money, int, pct, chip, table } from '../ui.js';
import { hbar, columns, line, share, SERIES } from '../charts.js';
import { clubName } from '../whatsapp.js';
import { openBirthdays } from '../birthdays.js';
import { fdate } from '../ui.js';

export async function render(el, { me, api }) {
  const [o, trends, bySport, byCoach, att, dues] = await Promise.all([
    api.get('/analytics/overview'), api.get('/analytics/trends', { months: 12 }), api.get('/analytics/distribution', { by: 'sport' }),
    api.get('/analytics/distribution', { by: 'coach' }), api.get('/analytics/attendance', { days: 30 }), api.get('/analytics/dues'),
  ]);
  const finance = me.role !== 'coach';
  const [club, bdays] = await Promise.all([clubName(), api.get('/birthdays', { days: 7 }).catch(() => [])]);
  const bdayCard = () => h('div', { class: 'card', style: 'margin-bottom:14px' },
    h('div', { style: 'display:flex;justify-content:space-between;gap:10px;align-items:center;flex-wrap:wrap' },
      h('div', null, h('h2', { style: 'margin:0 0 4px' }, `🎂 Birthdays: today and the next 7 days (${bdays.length})`),
        h('div', { class: 'muted' }, bdays.length ? bdays.slice(0, 8).map((b) => `${b.name} (${b.days_until === 0 ? 'today' : fdate(b.date)})`).join(' · ') + (bdays.length > 8 ? ` · +${bdays.length - 8} more` : '') : 'No birthdays this week')),
      bdays.length ? h('button', { class: 'primary', onclick: () => openBirthdays(bdays, club) }, '🎁 Send birthday wishes…') : null));

  const kpi = (l, v, d, cls = '') => h('div', { class: 'kpi ' + cls }, h('div', { class: 'l' }, l), h('div', { class: 'v' }, v), h('div', { class: 'd ' + (d?.cls || '') }, d?.text ?? ' '));
  el.append(
    h('div', { class: 'pagehead' }, h('h1', null, 'Dashboard'), h('span', { class: 'muted' }, new Date().toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }))),
    h('div', { class: 'kpis' },
      kpi('Active athletes', int(o.athletes.active), { text: `+${o.athletes.new_this_month} joined this month` }),
      kpi('Coaches', int(o.coaches), { text: `${o.athletes.unassigned} athletes without a coach`, cls: o.athletes.unassigned ? 'down' : '' }),
      kpi('Attendance (30 days)', pct(o.attendance.rate_30d), { text: o.attendance.today_marked ? `Today: ${pct(o.attendance.today_rate)} of ${o.attendance.today_marked} marked` : 'Not marked today' }),
      finance ? kpi('Collected this month', money(o.revenue.collected_this_month), { text: `Last month in full: ${money(o.revenue.collected_last_month)}` }) : null,
      finance ? kpi('Overdue dues', money(o.dues.overdue), { text: `${o.dues.overdue_athletes} athletes · total outstanding ${money(o.dues.outstanding)}` }, o.dues.overdue ? 'alert' : '') : null,
      finance ? kpi('Subscriptions ending soon', int(o.expiring_subscriptions), { text: 'within the next 30 days' }) : null),
    bdayCard(),
    h('div', { class: 'grid g2' },
      finance ? h('div', { class: 'card' }, h('h2', null, 'Billed vs collected, last 12 months'), columns(trends.map((t) => t.month.slice(2)), [{ name: 'Billed', values: trends.map((t) => t.billed), color: SERIES[0] }, { name: 'Collected', values: trends.map((t) => t.collected), color: SERIES[2] }], { label: 'Billed versus collected by month' })) : null,
      h('div', { class: 'card' }, h('h2', null, 'Daily attendance rate, last 30 days'), line(att.daily.map((d) => ({ label: d.label, value: d.value })), { min: 0, max: 100, label: 'Daily attendance rate' })),
      h('div', { class: 'card' }, h('h2', null, 'Athletes by sport'), hbar(bySport.map((d) => ({ label: d.label, value: d.value })), { label: 'Athletes by sport' })),
      h('div', { class: 'card' }, h('h2', null, 'Athletes per coach'), hbar(byCoach.map((d) => ({ label: d.label, value: d.value, color: d.label === 'Unassigned' ? 'var(--s4)' : undefined })), { label: 'Athletes per coach' })),
      finance ? h('div', { class: 'card' }, h('h2', null, 'Outstanding fees by age'), share(dues.buckets, { fmt: money })) : null,
      h('div', { class: 'card' }, h('h2', null, 'Low attendance (below 60%, last 30 days)'),
        table([{ label: 'Athlete', render: (r) => h('a', { href: '#/athletes' }, r.name) }, { label: 'Sport', key: 'sport' }, { label: 'Days', key: 'days', right: true }, { label: 'Rate', render: (r) => h('span', { class: 'chip bad' }, r.rate + '%') }], att.at_risk.slice(0, 6), { empty: 'Nobody is below 60%' }))));
}
