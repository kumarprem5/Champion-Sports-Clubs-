// Reads punch files exported from fingerprint / face devices (ZKTeco, eSSL, Realtime and similar).
// Layouts differ between brands, so this detects the delimiter, the header row, the ID column and the date/time column(s).
import { bad } from './router.js';

const p2 = (n) => String(n).padStart(2, '0');
const ID_HEADERS = ['userid', 'user id', 'user', 'empcode', 'emp code', 'employee code', 'employee id', 'empid', 'enrollno', 'enroll no', 'enrollment no', 'personid', 'person id', 'id', 'no', 'no.', 'badge', 'badgenumber', 'card no', 'cardno', 'acno', 'ac-no', 'ac no'];
const DT_HEADERS = ['datetime', 'date/time', 'date time', 'time', 'timestamp', 'punch time', 'punchtime', 'punch', 'check time', 'checktime', 'verify time', 'logdate', 'log date', 'attendance time'];
const DATE_HEADERS = ['date', 'punch date', 'attendance date', 'day'];
const TIME_HEADERS = ['time', 'punch time', 'in time', 'intime', 'check in', 'checkin', 'first punch', 'in'];
const norm = (h) => String(h || '').trim().toLowerCase().replace(/[_]+/g, ' ');

function splitLine(line, delim) {
  if (delim === ' ') return line.trim().split(/\s+/);
  const out = []; let cur = '', q = false;
  for (const ch of line) {
    if (ch === '"') q = !q;
    else if (ch === delim && !q) { out.push(cur); cur = ''; }
    else cur += ch;
  }
  out.push(cur);
  return out.map((x) => x.trim());
}
function detectDelimiter(lines) {
  const sample = lines.slice(0, 20).join('\n');
  const counts = { '\t': (sample.match(/\t/g) || []).length, ',': (sample.match(/,/g) || []).length, ';': (sample.match(/;/g) || []).length, '|': (sample.match(/\|/g) || []).length };
  const best = Object.entries(counts).sort((a, b) => b[1] - a[1])[0];
  return best[1] >= Math.min(lines.length, 3) ? best[0] : ' ';
}

/** Returns { date: 'YYYY-MM-DD', time: 'HH:MM' } or null. Day-first for slashes and dashes (Indian format). */
export function parseDateTime(text) {
  const s = String(text || '').trim();
  let m = s.match(/(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})(?:[T\s]+(\d{1,2}):(\d{2})(?::\d{2})?\s*([AaPp][Mm])?)?/);
  let y, mo, d, hh = null, mm = null, ap = null;
  if (m) { [, y, mo, d, hh, mm, ap] = m; }
  else {
    m = s.match(/(\d{1,2})[-/.](\d{1,2})[-/.](\d{2,4})(?:[T\s]+(\d{1,2}):(\d{2})(?::\d{2})?\s*([AaPp][Mm])?)?/);
    if (!m) return null;
    [, d, mo, y, hh, mm, ap] = m;
    if (y.length === 2) y = '20' + y;
  }
  y = +y; mo = +mo; d = +d;
  if (mo < 1 || mo > 12 || d < 1 || d > 31 || y < 2000 || y > 2100) return null;
  const dt = new Date(y, mo - 1, d); if (dt.getMonth() !== mo - 1) return null;
  let time = null;
  if (hh !== null && hh !== undefined) {
    let h = +hh; if (ap) { const pm = /p/i.test(ap); if (pm && h < 12) h += 12; if (!pm && h === 12) h = 0; }
    if (h > 23 || +mm > 59) return null;
    time = `${p2(h)}:${p2(+mm)}`;
  }
  return { date: `${y}-${p2(mo)}-${p2(d)}`, time };
}
const parseTimeOnly = (t) => { const m = String(t || '').trim().match(/^(\d{1,2}):(\d{2})(?::\d{2})?\s*([AaPp][Mm])?$/); if (!m) return null; let h = +m[1]; if (m[3]) { const pm = /p/i.test(m[3]); if (pm && h < 12) h += 12; if (!pm && h === 12) h = 0; } return h > 23 || +m[2] > 59 ? null : `${p2(h)}:${p2(+m[2])}`; };

/** Parse a whole file. Returns { punches: [{id, date, time}], badLines: [{line, text}], layout }. */
export function parsePunchFile(buffer) {
  let text = Buffer.isBuffer(buffer) ? buffer.toString('utf8') : String(buffer);
  if (text.includes('\u0000')) throw bad('This looks like an Excel (.xls/.xlsx) or binary file. Export the punches as CSV or TXT and try again');
  text = text.replace(/^﻿/, '');
  const lines = text.split(/\r?\n/).filter((l) => l.trim());
  if (!lines.length) throw bad('The file is empty');
  if (lines.length > 200000) throw bad('The file has too many lines. Import one month at a time');
  const delim = detectDelimiter(lines);
  const rows = lines.map((l) => splitLine(l, delim));

  // Header row: first row with no digits-only first cell and recognisable names
  let idCol = -1, dtCol = -1, dateCol = -1, timeCol = -1, start = 0;
  const head = rows[0].map(norm);
  const looksHeader = head.some((h) => ID_HEADERS.includes(h) || DT_HEADERS.includes(h) || DATE_HEADERS.includes(h)) && !parseDateTime(rows[0].join(' '));
  if (looksHeader) {
    start = 1;
    idCol = head.findIndex((h) => ID_HEADERS.includes(h));
    dtCol = head.findIndex((h) => ['datetime', 'date/time', 'date time', 'timestamp', 'punch time', 'punchtime', 'check time', 'checktime', 'verify time', 'logdate', 'log date', 'attendance time', 'punch'].includes(h));
    dateCol = head.findIndex((h) => DATE_HEADERS.includes(h));
    timeCol = head.findIndex((h, i) => TIME_HEADERS.includes(h) && i !== dateCol && i !== dtCol);
    if (dtCol < 0 && dateCol < 0) dtCol = head.findIndex((h) => DT_HEADERS.includes(h));
    if (idCol < 0) throw bad(`Could not find the user ID column. Columns found: ${rows[0].join(', ')}`);
    if (dtCol < 0 && dateCol < 0) throw bad(`Could not find the date/time column. Columns found: ${rows[0].join(', ')}`);
  } else {
    // No header: ID in the first column, date/time in the next
    idCol = 0;
    const first = rows[0];
    dtCol = first.findIndex((c, i) => i > 0 && parseDateTime(c));
    if (dtCol < 0) { // date and time in separate cells, or whitespace-split
      dateCol = first.findIndex((c, i) => i > 0 && parseDateTime(c));
      if (dateCol < 0) throw bad('Could not recognise dates in this file. Expected rows like: 12, 2026-11-03 09:15:00');
    }
  }
  const punches = [], badLines = [];
  for (let i = start; i < rows.length; i++) {
    const r = rows[i];
    const id = (r[idCol] || '').replace(/^0+(?=\d)/, '').trim();
    let dt = null;
    if (dtCol >= 0) dt = parseDateTime(r[dtCol]);
    if ((!dt || !dt.time) && dateCol >= 0) {
      const d = parseDateTime(r[dateCol]);
      let t = timeCol >= 0 ? parseTimeOnly(r[timeCol]) : null;
      if (!t) { const nxt = parseTimeOnly(r[dateCol + 1]); t = nxt; }
      if (d) dt = { date: d.date, time: d.time || t };
    }
    if (!id || !dt || !dt.time) { if (badLines.length < 200) badLines.push({ line: i + 1, text: lines[i].slice(0, 120) }); continue; }
    punches.push({ id, date: dt.date, time: dt.time });
  }
  if (!punches.length) throw bad('No punches could be read from this file');
  return { punches, badLines, layout: { delimiter: delim === '\t' ? 'tab' : delim === ' ' ? 'space' : delim, header: looksHeader, rows: rows.length - start } };
}
