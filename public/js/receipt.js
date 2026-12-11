import { h, modal, money, fdate } from './ui.js';
import { api } from './api.js';

const ONES = ['', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten', 'Eleven', 'Twelve', 'Thirteen', 'Fourteen', 'Fifteen', 'Sixteen', 'Seventeen', 'Eighteen', 'Nineteen'];
const TENS = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety'];
const below100 = (n) => (n < 20 ? ONES[n] : TENS[Math.floor(n / 10)] + (n % 10 ? ' ' + ONES[n % 10] : ''));
const below1000 = (n) => (n >= 100 ? ONES[Math.floor(n / 100)] + ' Hundred' + (n % 100 ? ' ' + below100(n % 100) : '') : below100(n));
/** Indian system: 12,34,567 -> Twelve Lakh Thirty Four Thousand ... */
export function rupeesInWords(amount) {
  const rupees = Math.floor(amount), paise = Math.round((amount - rupees) * 100);
  if (rupees === 0 && paise === 0) return 'Zero Rupees Only';
  const parts = [];
  let n = rupees;
  for (const [div, name] of [[10000000, 'Crore'], [100000, 'Lakh'], [1000, 'Thousand']]) { const q = Math.floor(n / div); if (q) parts.push(below1000(q) + ' ' + name); n %= div; }
  if (n) parts.push(below1000(n));
  let out = parts.join(' ') + (rupees ? ' Rupees' : '');
  if (paise) out += (rupees ? ' and ' : '') + below100(paise) + ' Paise';
  return out + ' Only';
}

let config = null;
async function club() { try { config ||= await api.get('/config'); } catch { config = { club_name: 'Champion Sports Club Rewari', club_address: '' }; } return config; }

/** Open a printable receipt for a receipt number. */
export async function showReceipt(no) {
  const [r, cfg] = await Promise.all([api.get('/receipts/' + encodeURIComponent(no)), club()]);
  const a = r.athlete;
  const row = (k, v) => h('div', { style: 'display:flex;gap:8px;padding:2px 0' }, h('span', { class: 'muted', style: 'min-width:120px' }, k), h('strong', null, v || '-'));
  const body = h('div', { class: 'receipt' },
    h('div', { style: 'text-align:center;border-bottom:2px solid var(--text);padding-bottom:10px;margin-bottom:12px' }, h('div', { style: 'font-size:20px;font-weight:700' }, cfg.club_name), cfg.club_address ? h('div', { class: 'muted small' }, cfg.club_address) : null, h('div', { style: 'margin-top:6px;font-weight:600;letter-spacing:.08em' }, 'FEE RECEIPT')),
    h('div', { style: 'display:flex;justify-content:space-between;flex-wrap:wrap;gap:8px' }, row('Receipt no.', r.receipt_no), row('Date', fdate(r.paid_on))),
    h('div', { style: 'margin:8px 0;padding:8px 0;border-top:1px solid var(--line);border-bottom:1px solid var(--line)' },
      row('Admission no.', a.code), row('Athlete', a.name), row("Father's name", a.father_name), row('Sport / category', [a.sport, a.category].filter(Boolean).join(' · '))),
    h('table', { style: 'margin-top:6px' }, h('thead', null, h('tr', null, h('th', null, 'Particulars'), h('th', { class: 'r' }, 'Amount'))),
      h('tbody', null, r.lines.map((l) => h('tr', null, h('td', null, l.description, l.invoice_paid < l.invoice_amount ? h('span', { class: 'muted small' }, `  (part payment; ${money(l.invoice_amount - l.invoice_paid)} still due)`) : null), h('td', { class: 'r num' }, money(l.amount)))),
        h('tr', null, h('td', null, h('strong', null, 'Total received')), h('td', { class: 'r num' }, h('strong', null, money(r.total)))))),
    h('p', { style: 'margin:10px 0 2px' }, h('span', { class: 'muted' }, 'Amount in words: '), h('strong', null, rupeesInWords(r.total))),
    h('p', { style: 'margin:2px 0' }, h('span', { class: 'muted' }, 'Payment mode: '), h('strong', { style: 'text-transform:capitalize' }, r.method), r.note ? h('span', { class: 'muted' }, `  ·  ${r.note}`) : null),
    h('p', { style: 'margin:2px 0' }, h('span', { class: 'muted' }, 'Total balance still due: '), h('strong', null, money(a.balance))),
    h('div', { style: 'display:flex;justify-content:space-between;margin-top:36px' }, h('span', { class: 'muted small' }, 'Parent / guardian signature'), h('span', { class: 'muted small' }, 'Authorised signatory')));
  const m = modal('Receipt ' + r.receipt_no, body, { footer: [h('button', { onclick: () => m.close() }, 'Close'),
    h('button', { class: 'primary', onclick: () => { document.body.classList.add('printing-receipt'); window.print(); } }, '🖶 Print receipt')] });
  window.addEventListener('afterprint', () => document.body.classList.remove('printing-receipt'), { once: true });
}
