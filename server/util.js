import { bad } from './router.js';

export const num = (v, d = null) => (v === undefined || v === null || v === '' ? d : Number(v));
export const str = (v) => (v === undefined || v === null ? null : String(v).trim() || null);
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
export function date(v, label = 'date', required = false) {
  if (v === undefined || v === null || v === '') { if (required) throw bad(`${label} is required`); return null; }
  if (!DATE_RE.test(v) || isNaN(new Date(v))) throw bad(`${label} must be YYYY-MM-DD`);
  return v;
}
export function required(obj, fields) {
  for (const f of fields) if (obj[f] === undefined || obj[f] === null || String(obj[f]).trim() === '') throw bad(`${f.replace(/_/g, ' ')} is required`);
}
export function oneOf(v, list, label) {
  if (!list.includes(v)) throw bad(`${label} must be one of: ${list.join(', ')}`);
  return v;
}
export const ageOn = (dob, ref = new Date()) => {
  if (!dob) return null;
  const d = new Date(dob);
  let a = ref.getFullYear() - d.getFullYear();
  const m = ref.getMonth() - d.getMonth();
  if (m < 0 || (m === 0 && ref.getDate() < d.getDate())) a--;
  return a;
};
export function csv(rows, columns) {
  const esc = (v) => { if (v === null || v === undefined) return ''; const s = String(v); return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
  return [columns.join(','), ...rows.map((r) => columns.map((c) => esc(r[c])).join(','))].join('\n');
}
/** Build a WHERE clause from [sql, value] pairs, skipping empty values. */
export function where(conds) {
  const parts = [], params = [];
  for (const [sql, val] of conds) {
    if (val === undefined || val === null || val === '') continue;
    parts.push(sql);
    if (sql.includes('?')) params.push(...(Array.isArray(val) ? val : [val]));
  }
  return { sql: parts.length ? 'WHERE ' + parts.join(' AND ') : '', params };
}
