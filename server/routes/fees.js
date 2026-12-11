import { db, tx, pad, today, addMonths } from '../db.js';
import { bad, notFound } from '../router.js';
import { num, str, date, required, oneOf, csv, where } from '../util.js';

const FIN = ['admin', 'accountant'];
const STATUS = `CASE WHEN i.paid_amount >= i.amount THEN 'paid' WHEN i.due_date < date('now','localtime') THEN 'overdue' WHEN i.paid_amount > 0 THEN 'partial' ELSE 'pending' END`;
const invSelect = `SELECT i.*, ${STATUS} AS status, (i.amount - i.paid_amount) AS balance, a.name AS athlete, a.code AS athlete_code, s.name AS sport
  FROM invoices i JOIN athletes a ON a.id = i.athlete_id LEFT JOIN sports s ON s.id = a.sport_id`;

function invoiceWhere(q) {
  const w = where([
    ['i.athlete_id = ?', q.athlete_id], ['a.sport_id = ?', q.sport_id], ['i.paid_amount < i.amount', q.unpaid],
    ['i.due_date >= ?', q.from], ['i.due_date <= ?', q.to],
    ['(a.name LIKE ? OR a.code LIKE ?)', q.search ? [`%${q.search}%`, `%${q.search}%`] : null],
    [`(${STATUS}) = ?`, q.status],
  ]);
  return w;
}


export function generateInvoices(upto, athleteId = null) {
  const subs = db.prepare(`SELECT sb.*, p.amount, p.period_months, p.name AS plan FROM subscriptions sb
    JOIN plans p ON p.id=sb.plan_id JOIN athletes a ON a.id=sb.athlete_id WHERE sb.status='active' AND a.status='active' AND (? IS NULL OR sb.athlete_id = ?)`).all(athleteId, athleteId);
  const ins = db.prepare('INSERT OR IGNORE INTO invoices (athlete_id,subscription_id,description,period_start,due_date,amount) VALUES (?,?,?,?,?,?)');
  let created = 0;
  tx(() => {
    for (const s of subs) {
      for (let k = 0; k < 600; k++) {
        const ps = addMonths(s.start_date, k * s.period_months);
        if (ps > upto || (s.end_date && ps > s.end_date)) break;
        const label = s.period_months === 1 ? ps.slice(0, 7) : `${ps} (${s.period_months} mo)`;
        created += Number(ins.run(s.athlete_id, s.id, `${s.plan} - ${label}`, ps, ps, Math.max(s.amount - s.discount, 0)).changes);
      }
    }
  });
  return created;
}

export function mount(app) {
  /* ---------- plans ---------- */
  app.get('/api/plans', () => db.prepare(`SELECT p.*, s.name AS sport,
      (SELECT COUNT(*) FROM subscriptions sb WHERE sb.plan_id=p.id AND sb.status='active') AS subscribers
    FROM plans p LEFT JOIN sports s ON s.id=p.sport_id ORDER BY s.name, p.period_months`).all());
  const planFields = (b) => {
    required(b, ['name', 'amount']);
    if (!(num(b.amount) >= 0)) throw bad('Amount must be a positive number');
    const pm = num(b.period_months, 1);
    if (!Number.isInteger(pm) || pm < 1 || pm > 24) throw bad('Period must be between 1 and 24 months');
    return [str(b.name), num(b.sport_id), num(b.amount), pm];
  };
  app.post('/api/plans', FIN, ({ body }) => {
    const r = db.prepare('INSERT INTO plans (name,sport_id,amount,period_months) VALUES (?,?,?,?)').run(...planFields(body));
    return { id: Number(r.lastInsertRowid) };
  });
  app.put('/api/plans/:id', FIN, ({ params, body }) => {
    db.prepare('UPDATE plans SET name=?,sport_id=?,amount=?,period_months=?,active=? WHERE id=?').run(...planFields(body), body.active === 0 ? 0 : 1, params.id);
  });
  app.delete('/api/plans/:id', FIN, ({ params }) => { db.prepare('DELETE FROM plans WHERE id=?').run(params.id); });

  /* ---------- subscriptions ---------- */
  app.get('/api/subscriptions', ({ query }) => {
    const w = where([['sb.athlete_id = ?', query.athlete_id], ['sb.status = ?', query.status], ['sb.plan_id = ?', query.plan_id],
      ['sb.end_date IS NOT NULL AND sb.end_date <= ?', query.expiring_by]]);
    return db.prepare(`SELECT sb.*, p.name AS plan, p.amount, p.period_months, a.name AS athlete, a.code AS athlete_code
      FROM subscriptions sb JOIN plans p ON p.id=sb.plan_id JOIN athletes a ON a.id=sb.athlete_id ${w.sql} ORDER BY sb.start_date DESC LIMIT 500`).all(...w.params);
  });
  app.post('/api/subscriptions', FIN, ({ body }) => {
    required(body, ['athlete_id', 'plan_id', 'start_date']);
    const start = date(body.start_date, 'start date', true), end = date(body.end_date, 'end date');
    if (end && end < start) throw bad('End date is before start date');
    const disc = num(body.discount, 0);
    if (disc < 0) throw bad('Discount cannot be negative');
    const plan = db.prepare('SELECT amount FROM plans WHERE id=?').get(num(body.plan_id));
    if (!plan) throw bad('Plan not found');
    if (disc > plan.amount) throw bad('Discount cannot exceed the plan amount');
    const r = db.prepare('INSERT INTO subscriptions (athlete_id,plan_id,start_date,end_date,discount) VALUES (?,?,?,?,?)').run(num(body.athlete_id), num(body.plan_id), start, end, disc);
    return { id: Number(r.lastInsertRowid) };
  });
  app.put('/api/subscriptions/:id', FIN, ({ params, body }) => {
    oneOf(body.status, ['active', 'paused', 'cancelled'], 'status');
    db.prepare('UPDATE subscriptions SET status=?, end_date=?, discount=? WHERE id=?').run(body.status, date(body.end_date, 'end date'), num(body.discount, 0), params.id);
  });
  app.delete('/api/subscriptions/:id', FIN, ({ params }) => { db.prepare('DELETE FROM subscriptions WHERE id=?').run(params.id); });

  /* ---------- invoices ---------- */
  app.get('/api/invoices', ({ query }) => {
    const w = invoiceWhere(query);
    const limit = Math.min(num(query.limit, 25), 500), page = Math.max(num(query.page, 1), 1);
    const total = db.prepare(`SELECT COUNT(*) AS n FROM (${invSelect} ${w.sql})`).get(...w.params).n;
    const sum = db.prepare(`SELECT COALESCE(SUM(amount),0) AS billed, COALESCE(SUM(paid_amount),0) AS collected FROM (${invSelect} ${w.sql})`).get(...w.params);
    const rows = db.prepare(`${invSelect} ${w.sql} ORDER BY i.due_date DESC, i.id DESC LIMIT ? OFFSET ?`).all(...w.params, limit, (page - 1) * limit);
    return { rows, total, page, pages: Math.max(Math.ceil(total / limit), 1), billed: sum.billed, collected: sum.collected };
  });
  /** One-off charge such as registration, kit or tournament fee. */
  app.post('/api/invoices', FIN, ({ body }) => {
    required(body, ['athlete_id', 'description', 'amount', 'due_date']);
    if (!(num(body.amount) > 0)) throw bad('Amount must be greater than zero');
    const r = db.prepare('INSERT INTO invoices (athlete_id,description,due_date,amount) VALUES (?,?,?,?)').run(num(body.athlete_id), str(body.description), date(body.due_date, 'due date', true), num(body.amount));
    return { id: Number(r.lastInsertRowid) };
  });
  app.delete('/api/invoices/:id', FIN, ({ params }) => {
    const inv = db.prepare('SELECT paid_amount FROM invoices WHERE id=?').get(params.id);
    if (!inv) throw notFound();
    if (inv.paid_amount > 0) throw bad('This invoice has payments. Remove the payments first.');
    db.prepare('DELETE FROM invoices WHERE id=?').run(params.id);
  });
  /** Create an invoice for every billing period that has started and has no invoice yet. Safe to run repeatedly. */
  app.post('/api/invoices/generate', FIN, ({ body }) => ({ created: generateInvoices(date(body.upto, 'upto') || today(), num(body.athlete_id)) }));

  /* ---------- payments ---------- */
  app.get('/api/payments', ({ query }) => {
    const w = where([['p.athlete_id = ?', query.athlete_id], ['p.paid_on >= ?', query.from], ['p.paid_on <= ?', query.to], ['p.method = ?', query.method], ['a.sport_id = ?', query.sport_id]]);
    const limit = Math.min(num(query.limit, 25), 500), page = Math.max(num(query.page, 1), 1);
    const from = `FROM payments p JOIN athletes a ON a.id=p.athlete_id JOIN invoices i ON i.id=p.invoice_id LEFT JOIN sports s ON s.id=a.sport_id ${w.sql}`;
    const t = db.prepare(`SELECT COUNT(*) AS n, COALESCE(SUM(p.amount),0) AS total ${from}`).get(...w.params);
    const rows = db.prepare(`SELECT p.*, a.name AS athlete, a.code AS athlete_code, s.name AS sport, i.description ${from} ORDER BY p.paid_on DESC, p.id DESC LIMIT ? OFFSET ?`).all(...w.params, limit, (page - 1) * limit);
    return { rows, total: t.n, amount: t.total, page, pages: Math.max(Math.ceil(t.n / limit), 1) };
  });
  app.post('/api/payments', FIN, ({ body }) => tx(() => {
    required(body, ['invoice_id', 'amount']);
    const amount = num(body.amount);
    if (!(amount > 0)) throw bad('Amount must be greater than zero');
    const paidOn = date(body.paid_on, 'payment date') || today();
    if (paidOn > today()) throw bad('Payment date cannot be in the future');
    const inv = db.prepare('SELECT * FROM invoices WHERE id=?').get(num(body.invoice_id));
    if (!inv) throw notFound('Invoice not found');
    const balance = Math.round((inv.amount - inv.paid_amount) * 100) / 100;
    if (amount > balance + 0.001) throw bad(`Amount exceeds the balance of ${balance}`);
    const r = db.prepare('INSERT INTO payments (invoice_id,athlete_id,amount,paid_on,method,note) VALUES (?,?,?,?,?,?)')
      .run(inv.id, inv.athlete_id, amount, paidOn, oneOf(body.method || 'cash', ['cash', 'upi', 'card', 'bank', 'cheque', 'other'], 'method'), str(body.note));
    const id = Number(r.lastInsertRowid);
    db.prepare('UPDATE payments SET receipt_no=? WHERE id=?').run('RC-' + pad(id, 6), id);
    db.prepare('UPDATE invoices SET paid_amount = paid_amount + ? WHERE id=?').run(amount, inv.id);
    return { id, receipt_no: 'RC-' + pad(id, 6) };
  }));
  /**
   * Fee submission: one amount received from a family, spread over the athlete's unpaid invoices
   * (oldest due date first). Every payment created shares one receipt number.
   * Body: { athlete_id, amount, method, paid_on, note, invoice_ids? }  (invoice_ids limits which invoices are paid)
   */
  app.post('/api/fees/submit', FIN, ({ body }) => tx(() => {
    required(body, ['athlete_id', 'amount']);
    const amount = Math.round(num(body.amount) * 100) / 100;
    if (!(amount > 0)) throw bad('Amount must be greater than zero');
    const paidOn = date(body.paid_on, 'payment date') || today();
    if (paidOn > today()) throw bad('Payment date cannot be in the future');
    const method = oneOf(body.method || 'cash', ['cash', 'upi', 'card', 'bank', 'cheque', 'other'], 'method');
    const athlete = db.prepare('SELECT id FROM athletes WHERE id=?').get(num(body.athlete_id));
    if (!athlete) throw notFound('Athlete not found');
    let invs = db.prepare('SELECT * FROM invoices WHERE athlete_id=? AND paid_amount < amount ORDER BY due_date, id').all(athlete.id);
    if (Array.isArray(body.invoice_ids) && body.invoice_ids.length) {
      const ids = new Set(body.invoice_ids.map(Number));
      invs = invs.filter((i) => ids.has(i.id));
    }
    if (!invs.length) throw bad('There are no unpaid invoices to pay');
    const due = Math.round(invs.reduce((t, i) => t + (i.amount - i.paid_amount), 0) * 100) / 100;
    if (amount > due + 0.001) throw bad(`Amount is more than the ${due} due on the selected invoices`);
    const ins = db.prepare('INSERT INTO payments (invoice_id,athlete_id,amount,paid_on,method,note) VALUES (?,?,?,?,?,?)');
    const bump = db.prepare('UPDATE invoices SET paid_amount = paid_amount + ? WHERE id=?');
    let left = amount, first = null; const paymentIds = [];
    for (const inv of invs) {
      if (left <= 0.0001) break;
      const part = Math.min(left, Math.round((inv.amount - inv.paid_amount) * 100) / 100);
      const id = Number(ins.run(inv.id, athlete.id, part, paidOn, method, str(body.note)).lastInsertRowid);
      first ??= id; paymentIds.push(id); bump.run(part, inv.id); left = Math.round((left - part) * 100) / 100;
    }
    const receipt_no = 'RC-' + pad(first, 6);
    db.prepare(`UPDATE payments SET receipt_no=? WHERE id IN (${paymentIds.map(() => '?').join(',')})`).run(receipt_no, ...paymentIds);
    return { receipt_no, amount, balance_after: Math.round((due - amount) * 100) / 100 };
  }));
  /** Everything needed to print a receipt. */
  app.get('/api/receipts/:no', ({ params }) => {
    const lines = db.prepare(`SELECT p.id, p.amount, p.paid_on, p.method, p.note, i.description, i.amount AS invoice_amount, i.paid_amount AS invoice_paid
      FROM payments p JOIN invoices i ON i.id=p.invoice_id WHERE p.receipt_no=? ORDER BY i.due_date, p.id`).all(params.no);
    if (!lines.length) throw notFound('Receipt not found');
    const athlete = db.prepare(`SELECT a.code, a.name, a.father_name, a.father_phone, a.phone, s.name AS sport, c.name AS category,
        (SELECT COALESCE(SUM(amount - paid_amount),0) FROM invoices WHERE athlete_id=a.id) AS balance
      FROM payments p JOIN athletes a ON a.id=p.athlete_id LEFT JOIN sports s ON s.id=a.sport_id LEFT JOIN categories c ON c.id=a.category_id WHERE p.receipt_no=? LIMIT 1`).get(params.no);
    return { receipt_no: params.no, paid_on: lines[0].paid_on, method: lines[0].method, note: lines[0].note, total: lines.reduce((t, l) => t + l.amount, 0), lines, athlete };
  });
  app.delete('/api/payments/:id', ['admin'], ({ params }) => tx(() => {
    const p = db.prepare('SELECT * FROM payments WHERE id=?').get(params.id);
    if (!p) throw notFound();
    db.prepare('UPDATE invoices SET paid_amount = MAX(paid_amount - ?, 0) WHERE id=?').run(p.amount, p.invoice_id);
    db.prepare('DELETE FROM payments WHERE id=?').run(params.id);
  }));


  /* ---------- CSV ---------- */
  app.get('/api/export/invoices', FIN, ({ query }) => {
    const w = invoiceWhere(query);
    const rows = db.prepare(`${invSelect} ${w.sql} ORDER BY i.due_date DESC`).all(...w.params);
    return { __csv: csv(rows, ['id', 'athlete_code', 'athlete', 'sport', 'description', 'due_date', 'amount', 'paid_amount', 'balance', 'status']), filename: `invoices-${today()}.csv` };
  });
  app.get('/api/export/payments', FIN, ({ query }) => {
    const w = where([['p.paid_on >= ?', query.from], ['p.paid_on <= ?', query.to]]);
    const rows = db.prepare(`SELECT p.receipt_no, p.paid_on, a.code AS athlete_code, a.name AS athlete, i.description, p.amount, p.method, p.note
      FROM payments p JOIN athletes a ON a.id=p.athlete_id JOIN invoices i ON i.id=p.invoice_id ${w.sql} ORDER BY p.paid_on DESC`).all(...w.params);
    return { __csv: csv(rows, ['receipt_no', 'paid_on', 'athlete_code', 'athlete', 'description', 'amount', 'method', 'note']), filename: `payments-${today()}.csv` };
  });
}
