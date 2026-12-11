import { showReceipt } from '../receipt.js';
import { h, money, int, chip, table, pager, modal, confirmBox, field, textIn, selectIn, formData, toast, debounce, fdate, todayISO, loading } from '../ui.js';

export async function render(el, { me, api }) {
  const [sports, plans] = await Promise.all([api.get('/sports'), api.get('/plans')]);
  const panel = h('div'); let tab = 'invoices';
  const tabs = h('div', { class: 'tabs', role: 'tablist' });
  const names = { invoices: 'Invoices & dues', payments: 'Payments', subs: 'Subscriptions', plans: 'Plans' };
  const drawTabs = () => tabs.replaceChildren(...Object.entries(names).map(([k, v]) => h('button', { role: 'tab', 'aria-selected': String(k === tab), class: k === tab ? 'on' : '', onclick: () => { tab = k; drawTabs(); show(); } }, v)));
  const show = () => { panel.replaceChildren(loading()); ({ invoices, payments, subs: subscriptions, plans: planTab })[tab]().catch((e) => panel.replaceChildren(h('div', { class: 'card' }, e.message))); };

  /* ----- invoices ----- */
  async function invoices() {
    const s = { search: '', status: 'overdue', sport_id: '', page: 1 };
    const out = h('div'), sum = h('div', { class: 'muted', style: 'margin-bottom:8px' });
    async function load(page = 1) {
      s.page = page; const r = await api.get('/invoices', { ...s, limit: 25 });
      sum.textContent = `${int(r.total)} invoices · billed ${money(r.billed)} · collected ${money(r.collected)} · balance ${money(r.billed - r.collected)}`;
      out.replaceChildren(table([
        { label: 'Athlete', render: (i) => h('span', null, i.athlete, ' ', h('span', { class: 'muted small' }, i.athlete_code)) }, { label: 'Sport', key: 'sport' }, { label: 'Description', key: 'description' },
        { label: 'Due', nowrap: true, render: (i) => fdate(i.due_date) }, { label: 'Amount', right: true, render: (i) => money(i.amount) }, { label: 'Balance', right: true, render: (i) => money(i.balance) }, { label: 'Status', render: (i) => chip(i.status) },
        { label: '', render: (i) => i.balance > 0 ? h('button', { class: 'sm primary', onclick: () => pay(i, () => load(s.page)) }, 'Record payment') : null }], r.rows, { empty: 'No invoices match' }), pager(r, load));
    }
    const ctl = (n, node) => { node.addEventListener('change', () => { s[n] = node.value; load(); }); return node; };
    panel.replaceChildren(h('div', { class: 'filters' },
      h('input', { type: 'search', placeholder: 'Search athlete or ID…', 'aria-label': 'Search invoices', oninput: debounce((e) => { s.search = e.target.value; load(); }) }),
      Object.assign(ctl('status', selectIn('status', ['overdue', 'pending', 'partial', 'paid'], 'overdue', { blank: 'Any status' })), {}),
      ctl('sport_id', selectIn('sport_id', sports.map((x) => [x.id, x.name]), '', { blank: 'All sports' })),
      h('button', { onclick: () => api.download('/export/invoices', s).catch((e) => toast(e.message, true)) }, '⬇ CSV'),
      h('button', { onclick: async () => { const r = await api.post('/invoices/generate', {}); toast(r.created ? `Created ${r.created} new invoices` : 'Everything is already invoiced'); load(); } }, 'Generate due invoices'),
      h('button', { onclick: () => oneOff(() => load()) }, '+ One-off charge')), sum, out);
    await load();
  }
  function pay(inv, done) {
    const err = h('div', { class: 'formerr', role: 'alert' });
    const f = h('div', null, h('p', { style: 'margin-top:0' }, h('strong', null, inv.athlete), ' · ', inv.description, h('br'), 'Balance: ', h('strong', null, money(inv.balance))),
      h('div', { class: 'form' }, field('Amount (₹)', textIn('amount', inv.balance, { type: 'number', min: 1, max: inv.balance, step: '0.01' })), field('Method', selectIn('method', ['cash', 'upi', 'card', 'bank', 'cheque', 'other'], 'upi')), field('Date', textIn('paid_on', todayISO(), { type: 'date', max: todayISO() })), field('Note', textIn('note', ''))), err);
    const m = modal('Record payment', f, { small: true, footer: [h('button', { onclick: () => m.close() }, 'Cancel'), h('button', { class: 'primary', onclick: async () => { try { const r = await api.post('/payments', { ...formData(f), invoice_id: inv.id }); m.close(); toast(`Receipt ${r.receipt_no} saved`); done(); } catch (e) { err.textContent = e.message; } } }, 'Save payment')] });
  }
  async function oneOff(done) {
    const err = h('div', { class: 'formerr' }); const list = h('select', { name: 'athlete_id' }); const q = h('input', { type: 'search', placeholder: 'Type to find athlete…' });
    q.addEventListener('input', debounce(async () => { const r = await api.get('/athletes', { search: q.value, limit: 15, status: 'active' }); list.replaceChildren(...r.rows.map((a) => h('option', { value: a.id }, `${a.name} (${a.code})`))); }));
    const f = h('div', null, h('div', { class: 'form' }, h('div', { class: 'full' }, field('Find athlete', q)), h('div', { class: 'full' }, field('Athlete', list)), field('Description', textIn('description', 'Kit & jersey')), field('Amount (₹)', textIn('amount', '', { type: 'number', min: 1 })), field('Due date', textIn('due_date', todayISO(), { type: 'date' }))), err);
    const m = modal('One-off charge', f, { footer: [h('button', { onclick: () => m.close() }, 'Cancel'), h('button', { class: 'primary', onclick: async () => { try { await api.post('/invoices', formData(f)); m.close(); toast('Invoice created'); done(); } catch (e) { err.textContent = e.message; } } }, 'Create invoice')] });
  }

  /* ----- payments ----- */
  async function payments() {
    const s = { from: '', to: '', method: '', sport_id: '', page: 1 }; const out = h('div'), sum = h('div', { class: 'muted', style: 'margin-bottom:8px' });
    async function load(page = 1) {
      s.page = page; const r = await api.get('/payments', { ...s, limit: 25 }); sum.textContent = `${int(r.total)} payments · ${money(r.amount)}`;
      out.replaceChildren(table([{ label: 'Receipt', key: 'receipt_no', nowrap: true }, { label: 'Date', render: (p) => fdate(p.paid_on) }, { label: 'Athlete', render: (p) => `${p.athlete} (${p.athlete_code})` }, { label: 'For', key: 'description' }, { label: 'Method', key: 'method' }, { label: 'Amount', right: true, render: (p) => money(p.amount) },
        { label: '', render: (p) => h('span', { class: 'nowrap' }, h('button', { class: 'sm', onclick: () => showReceipt(p.receipt_no) }, 'Receipt'), ' ', me.role === 'admin' ? h('button', { class: 'sm danger', onclick: async () => { if (await confirmBox(`Reverse receipt ${p.receipt_no}? The invoice balance will be restored.`, 'Reverse')) { await api.del('/payments/' + p.id); toast('Payment reversed'); load(s.page); } } }, 'Reverse') : null) }], r.rows, { empty: 'No payments in this range' }), pager(r, load));
    }
    const ctl = (n, node) => { node.addEventListener('change', () => { s[n] = node.value; load(); }); return node; };
    panel.replaceChildren(h('div', { class: 'filters' }, field('From', ctl('from', textIn('from', '', { type: 'date' }))), field('To', ctl('to', textIn('to', '', { type: 'date' }))), ctl('method', selectIn('m', ['cash', 'upi', 'card', 'bank', 'cheque', 'other'], '', { blank: 'Any method' })), ctl('sport_id', selectIn('s', sports.map((x) => [x.id, x.name]), '', { blank: 'All sports' })), h('button', { onclick: () => api.download('/export/payments', s).catch((e) => toast(e.message, true)) }, '⬇ CSV')), sum, out);
    await load();
  }

  /* ----- subscriptions ----- */
  async function subscriptions() {
    const s = { status: 'active', expiring_by: '' }; const out = h('div');
    async function load() {
      const rows = await api.get('/subscriptions', s);
      out.replaceChildren(table([{ label: 'Athlete', render: (r) => `${r.athlete} (${r.athlete_code})` }, { label: 'Plan', key: 'plan' }, { label: 'Start', render: (r) => fdate(r.start_date) }, { label: 'End', render: (r) => fdate(r.end_date) }, { label: 'Per period', right: true, render: (r) => money(r.amount - r.discount) }, { label: 'Status', render: (r) => chip(r.status) },
        { label: '', render: (r) => h('span', { class: 'nowrap' }, ...['active', 'paused', 'cancelled'].filter((x) => x !== r.status).map((x) => h('button', { class: 'sm', style: 'margin-right:4px', onclick: async () => { await api.put('/subscriptions/' + r.id, { status: x, end_date: r.end_date, discount: r.discount }); load(); } }, x === 'active' ? 'Resume' : x === 'paused' ? 'Pause' : 'Cancel'))) }], rows, { empty: 'No subscriptions' }));
    }
    const st = selectIn('status', ['active', 'paused', 'cancelled'], 'active', { blank: 'Any status' }); st.onchange = () => { s.status = st.value; load(); };
    const ex = selectIn('x', [[(() => { const d = new Date(); d.setDate(d.getDate() + 30); return d.toISOString().slice(0, 10); })(), 'Ending within 30 days']], '', { blank: 'Any end date' }); ex.onchange = () => { s.expiring_by = ex.value; if (ex.value) { s.status = 'active'; st.value = 'active'; } load(); };
    panel.replaceChildren(h('div', { class: 'filters' }, st, ex, h('button', { class: 'primary', onclick: () => newSub(load) }, '+ New subscription')), out); await load();
  }
  function newSub(done) {
    const err = h('div', { class: 'formerr' }); const list = h('select', { name: 'athlete_id' }); const q = h('input', { type: 'search', placeholder: 'Type to find athlete…' });
    const planSel = selectIn('plan_id', plans.filter((p) => p.active).map((p) => [p.id, `${p.name} · ${money(p.amount)} / ${p.period_months} mo`]));
    q.addEventListener('input', debounce(async () => { const r = await api.get('/athletes', { search: q.value, limit: 15, status: 'active' }); list.replaceChildren(...r.rows.map((a) => h('option', { value: a.id }, `${a.name} (${a.code}) ${a.sport || ''}`))); }));
    const f = h('div', null, h('div', { class: 'form' }, h('div', { class: 'full' }, field('Find athlete', q)), h('div', { class: 'full' }, field('Athlete', list)), field('Plan', planSel), field('Start date', textIn('start_date', todayISO(), { type: 'date' })), field('End date (optional)', textIn('end_date', '', { type: 'date' })), field('Discount per period (₹)', textIn('discount', 0, { type: 'number', min: 0 }))), err);
    const m = modal('New subscription', f, { footer: [h('button', { onclick: () => m.close() }, 'Cancel'), h('button', { class: 'primary', onclick: async () => { try { await api.post('/subscriptions', formData(f)); m.close(); toast('Subscription added. Use "Generate due invoices" to bill it.'); done(); } catch (e) { err.textContent = e.message; } } }, 'Save')] });
  }

  /* ----- plans ----- */
  async function planTab() {
    const rows = await api.get('/plans');
    const edit = (p) => { const v = p || { period_months: 1 }; const err = h('div', { class: 'formerr' });
      const f = h('div', null, h('div', { class: 'form' }, field('Name *', textIn('name', v.name)), field('Sport', selectIn('sport_id', sports.map((s) => [s.id, s.name]), v.sport_id, { blank: 'Any sport' })), field('Amount (₹) *', textIn('amount', v.amount, { type: 'number', min: 0 })), field('Billing period (months)', textIn('period_months', v.period_months, { type: 'number', min: 1, max: 24 }))), err);
      const m = modal(p ? 'Edit plan' : 'New plan', f, { footer: [h('button', { onclick: () => m.close() }, 'Cancel'), p ? h('button', { class: 'danger', onclick: async () => { try { if (await confirmBox('Delete this plan?')) { await api.del('/plans/' + p.id); m.close(); show(); } } catch (e) { err.textContent = e.message; } } }, 'Delete') : null, h('button', { class: 'primary', onclick: async () => { try { p ? await api.put('/plans/' + p.id, formData(f)) : await api.post('/plans', formData(f)); m.close(); toast('Saved'); plans.length = 0; plans.push(...await api.get('/plans')); show(); } catch (e) { err.textContent = e.message; } } }, 'Save')] }); };
    panel.replaceChildren(h('div', { class: 'filters' }, h('button', { class: 'primary', onclick: () => edit() }, '+ New plan')), table([{ label: 'Plan', key: 'name' }, { label: 'Sport', render: (p) => p.sport || 'Any' }, { label: 'Amount', right: true, render: (p) => money(p.amount) }, { label: 'Every', render: (p) => `${p.period_months} month${p.period_months > 1 ? 's' : ''}` }, { label: 'Subscribers', key: 'subscribers', right: true }, { label: '', render: (p) => h('button', { class: 'sm', onclick: () => edit(p) }, 'Edit') }], rows));
  }

  el.append(h('div', { class: 'pagehead' }, h('h1', null, 'Fees & Subscriptions')), tabs, panel);
  drawTabs(); show();
}
