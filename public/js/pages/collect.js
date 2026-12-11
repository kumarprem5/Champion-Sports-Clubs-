import { h, money, int, chip, table, modal, field, textIn, selectIn, formData, toast, debounce, fdate, todayISO, loading } from '../ui.js';
import { showReceipt } from '../receipt.js';

export async function render(el, { me, api, arg }) {
  const [plans] = await Promise.all([api.get('/plans')]);
  const search = h('input', { type: 'search', placeholder: 'Search by name, admission no. or mobile…', 'aria-label': 'Find athlete', autofocus: true });
  const results = h('div', { class: 'pick' });
  const work = h('div', { style: 'margin-top:16px' });

  async function find() {
    const q = search.value.trim();
    if (q.length < 2) { results.replaceChildren(); return; }
    const r = await api.get('/athletes', { search: q, limit: 8 });
    results.replaceChildren(...(r.rows.length ? r.rows.map((a) => h('button', { onclick: () => { location.hash = '#/collect/' + a.id; } },
      h('span', null, h('strong', null, a.name), ' ', h('span', { class: 'muted small' }, `${a.code} · ${[a.sport, a.category].filter(Boolean).join(' · ') || 'no sport'}`)),
      h('span', { style: a.overdue > 0 ? 'color:var(--bad);font-weight:600' : 'color:var(--text-2)' }, a.balance > 0 ? `Due ${money(a.balance)}` : 'No dues'))) : [h('div', { class: 'muted' }, 'No athlete found')]));
  }
  search.addEventListener('input', debounce(find, 200));

  async function open(id) {
    work.replaceChildren(loading());
    const [a, inv] = await Promise.all([api.get('/athletes/' + id), api.get('/invoices', { athlete_id: id, unpaid: 1, limit: 200 })]);
    const rows = [...inv.rows].sort((x, y) => x.due_date.localeCompare(y.due_date) || x.id - y.id);
    const checked = new Set(rows.map((r) => r.id));
    const amountIn = h('input', { name: 'amount', type: 'number', min: 1, step: '0.01', 'aria-label': 'Amount received' });
    const totalOut = h('strong'); const err = h('div', { class: 'formerr', role: 'alert' });
    const selectedDue = () => Math.round(rows.filter((r) => checked.has(r.id)).reduce((t, r) => t + r.balance, 0) * 100) / 100;
    const sync = () => { const d = selectedDue(); totalOut.textContent = money(d); amountIn.max = d; amountIn.value = d || ''; payBtn.disabled = !d; };
    const payBtn = h('button', { class: 'primary', style: 'font-size:15px;padding:9px 18px' }, 'Collect fee & make receipt');
    const method = selectIn('method', ['cash', 'upi', 'card', 'bank', 'cheque', 'other'], 'cash');
    const paidOn = textIn('paid_on', todayISO(), { type: 'date', max: todayISO() });
    const note = textIn('note', '', { placeholder: 'Cheque / UPI reference (optional)' });
    const checkAll = h('input', { type: 'checkbox', checked: true, style: 'width:auto', 'aria-label': 'Select all invoices', onchange: (e) => { rows.forEach((r) => (e.target.checked ? checked.add(r.id) : checked.delete(r.id))); work.querySelectorAll('.inv-cb').forEach((c) => (c.checked = e.target.checked)); sync(); } });

    payBtn.onclick = async () => {
      err.textContent = '';
      const amt = Number(amountIn.value);
      if (!(amt > 0)) { err.textContent = 'Enter the amount received'; return; }
      payBtn.disabled = true;
      try {
        const r = await api.post('/fees/submit', { athlete_id: id, amount: amt, method: method.value, paid_on: paidOn.value, note: note.value, invoice_ids: [...checked] });
        toast(`Collected ${money(amt)}. Receipt ${r.receipt_no}`);
        await open(id); showReceipt(r.receipt_no);
      } catch (e) { err.textContent = e.message; payBtn.disabled = false; }
    };

    const hasSub = a.subscriptions.some((s) => s.status === 'active');
    work.replaceChildren(
      h('div', { class: 'card' }, h('div', { class: 'profile-head', style: 'margin:0' },
        h('div', { class: 'avatar' }, a.name.split(/\s+/).slice(0, 2).map((w) => w[0]).join('').toUpperCase()),
        h('div', { style: 'flex:1;min-width:200px' }, h('div', null, h('strong', { style: 'font-size:16px' }, a.name), ' ', chip(a.status)),
          h('div', { class: 'muted' }, `Adm. no. ${a.code} · ${[a.sport, a.category].filter(Boolean).join(' · ') || 'no sport'}`), h('div', { class: 'muted' }, `Father: ${a.father_name || '-'} · ${a.father_phone || a.emergency_phone || '-'}`)),
        h('div', { style: 'text-align:right' }, h('div', { class: 'muted small' }, 'Total outstanding'), h('div', { style: 'font-size:24px;font-weight:650;color:' + (a.overdue > 0 ? 'var(--bad)' : 'var(--text)') }, money(a.balance))))),
      h('div', { class: 'pagehead', style: 'margin:16px 0 8px' }, h('h2', { style: 'margin:0' }, 'Unpaid fees'), h('div', { class: 'actions' },
        !hasSub ? h('button', { onclick: () => assign(a) }, '+ Assign fee plan') : h('button', { onclick: async () => { const r = await api.post('/invoices/generate', { athlete_id: id }); toast(r.created ? `Created ${r.created} new invoices` : 'Nothing new to bill'); open(id); } }, 'Bill pending periods'),
        h('button', { onclick: () => charge(a) }, '+ Add charge (admission, kit…)'))),
      rows.length ? h('div', { class: 'tablewrap' }, h('table', null, h('thead', null, h('tr', null, h('th', null, checkAll), h('th', null, 'Fee'), h('th', null, 'Due date'), h('th', null, 'Status'), h('th', { class: 'r' }, 'Amount'), h('th', { class: 'r' }, 'Balance'))),
        h('tbody', null, rows.map((r) => h('tr', null, h('td', null, h('input', { type: 'checkbox', class: 'inv-cb', checked: true, style: 'width:auto', 'aria-label': 'Pay ' + r.description, onchange: (e) => { e.target.checked ? checked.add(r.id) : checked.delete(r.id); sync(); } })), h('td', null, r.description), h('td', { class: 'nowrap' }, fdate(r.due_date)), h('td', null, chip(r.status)), h('td', { class: 'r num' }, money(r.amount)), h('td', { class: 'r num' }, h('strong', null, money(r.balance))))))))
        : h('div', { class: 'card empty' }, 'No unpaid fees. ', hasSub ? 'Use "Bill pending periods" if a new period has started.' : 'Assign a fee plan or add a one-off charge to bill this athlete.'),
      rows.length ? h('div', { class: 'card', style: 'margin-top:14px' }, h('div', { class: 'sticky-total', style: 'margin-bottom:12px' }, h('span', null, 'Selected fees total: ', totalOut), h('span', { class: 'muted small' }, 'Part payments are applied to the oldest selected fee first.')),
        h('div', { class: 'form' }, field('Amount received (₹)', amountIn), field('Payment mode', method), field('Date', paidOn), field('Reference / note', note)), err, h('div', { style: 'margin-top:12px' }, payBtn)) : '',
      a.payments.length ? h('div', { style: 'margin-top:20px' }, h('h2', null, 'Recent receipts'), table([{ label: 'Receipt', key: 'receipt_no', nowrap: true }, { label: 'Date', render: (p) => fdate(p.paid_on) }, { label: 'Mode', key: 'method' }, { label: 'Amount', right: true, render: (p) => money(p.amount) }, { label: '', render: (p) => h('button', { class: 'sm', onclick: () => showReceipt(p.receipt_no) }, 'View / print') }], a.payments.slice(0, 8))) : '');
    sync();
  }

  function assign(a) {
    const err = h('div', { class: 'formerr' });
    const list = plans.filter((p) => p.active && (!p.sport_id || p.sport === a.sport));
    const f = h('div', null, h('div', { class: 'form' }, field('Fee plan', selectIn('plan_id', list.map((p) => [p.id, `${p.name} · ${money(p.amount)} / ${p.period_months} mo`]))), field('Starts on', textIn('start_date', todayISO(), { type: 'date' })), field('Discount per period (₹)', textIn('discount', 0, { type: 'number', min: 0 }))), err);
    const m = modal('Assign fee plan', f, { small: true, footer: [h('button', { onclick: () => m.close() }, 'Cancel'), h('button', { class: 'primary', onclick: async () => { try { await api.post('/subscriptions', { ...formData(f), athlete_id: a.id }); await api.post('/invoices/generate', { athlete_id: a.id }); m.close(); toast('Plan assigned and fees billed'); open(a.id); } catch (e) { err.textContent = e.message; } } }, 'Assign & bill')] });
    if (!list.length) err.textContent = 'No plans exist for this sport. Create one under Fees & Subscriptions > Plans.';
  }
  function charge(a) {
    const err = h('div', { class: 'formerr' });
    const f = h('div', null, h('div', { class: 'form' }, field('What for', textIn('description', 'Admission fee')), field('Amount (₹)', textIn('amount', '', { type: 'number', min: 1 })), field('Due date', textIn('due_date', todayISO(), { type: 'date' }))), err);
    const m = modal('Add a charge', f, { small: true, footer: [h('button', { onclick: () => m.close() }, 'Cancel'), h('button', { class: 'primary', onclick: async () => { try { await api.post('/invoices', { ...formData(f), athlete_id: a.id }); m.close(); toast('Charge added'); open(a.id); } catch (e) { err.textContent = e.message; } } }, 'Add')] });
  }

  el.append(h('div', { class: 'pagehead' }, h('h1', null, 'Fee Submission')), h('div', { class: 'card' }, h('label', null, 'Find athlete', search), results), work);
  if (arg && /^\d+$/.test(arg)) await open(Number(arg));
  else work.replaceChildren(h('div', { class: 'empty muted' }, 'Search for an athlete above to see their dues and collect a fee.'));
}
