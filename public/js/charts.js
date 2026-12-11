// Small dependency-free SVG charts. Colors come from CSS variables so light/dark just work.
import { h } from './ui.js';
const NS = 'http://www.w3.org/2000/svg';
const s = (tag, attrs = {}, ...kids) => { const e = document.createElementNS(NS, tag); for (const [k, v] of Object.entries(attrs)) if (v !== null && v !== undefined) e.setAttribute(k, v); kids.forEach((c) => e.append(c)); return e; };
const txt = (str, attrs) => { const e = s('text', attrs); e.textContent = str; return e; };
export const SERIES = ['var(--s1)', 'var(--s2)', 'var(--s3)', 'var(--s4)', 'var(--s5)', 'var(--s6)', 'var(--s7)', 'var(--s8)'];

let tip;
function showTip(e, html) {
  tip ||= document.body.appendChild(h('div', { id: 'tip' }));
  tip.textContent = html; tip.style.display = 'block';
  tip.style.left = Math.min(e.clientX + 12, innerWidth - 270) + 'px'; tip.style.top = e.clientY + 14 + 'px';
}
const hideTip = () => { if (tip) tip.style.display = 'none'; };
const hover = (el, text) => { el.addEventListener('mousemove', (e) => showTip(e, text)); el.addEventListener('mouseleave', hideTip); return el; };
const nice = (max) => { if (max <= 0) return 1; const p = 10 ** Math.floor(Math.log10(max)); const f = max / p; return (f <= 1 ? 1 : f <= 2 ? 2 : f <= 5 ? 5 : 10) * p; };
const short = (n) => (Math.abs(n) >= 1e7 ? (n / 1e7).toFixed(1) + 'Cr' : Math.abs(n) >= 1e5 ? (n / 1e5).toFixed(1) + 'L' : Math.abs(n) >= 1e3 ? (n / 1e3).toFixed(n % 1e3 ? 1 : 0) + 'k' : String(Math.round(n * 10) / 10));

function wrap(svg, legendItems, label) {
  svg.setAttribute('role', 'img'); if (label) svg.setAttribute('aria-label', label);
  return h('div', { class: 'chart' }, legendItems && legendItems.length > 1 ? h('div', { class: 'legend' }, legendItems.map((l) => h('span', null, h('i', { style: `background:${l.color}` }), l.name))) : null, svg);
}

/** Horizontal bars: data = [{label, value, capacity?}]. One series, color per entity optional. */
export function hbar(data, { fmt = (v) => String(v), color = SERIES[0], max, label } = {}) {
  if (!data.length) return h('div', { class: 'empty' }, 'No data yet');
  const rowH = 28, left = 112, right = 46, W = 400, H = data.length * rowH + 4;
  const m = max ?? Math.max(...data.map((d) => d.value), 1);
  const svg = s('svg', { viewBox: `0 0 ${W} ${H}` });
  data.forEach((d, i) => {
    const y = i * rowH + 2, w = Math.max(((d.value || 0) / m) * (W - left - right), d.value ? 2 : 0);
    const lab = d.label.length > 19 ? d.label.slice(0, 18) + '…' : d.label;
    svg.append(txt(lab, { x: left - 8, y: y + 15, 'text-anchor': 'end' }));
    svg.append(hover(s('rect', { class: 'bar', x: left, y: y + 3, width: w, height: 14, rx: 3, fill: d.color || color }), `${d.label}: ${fmt(d.value)}`));
    svg.append(txt(fmt(d.value), { x: left + w + 5, y: y + 15, class: 'val' }));
  });
  return wrap(svg, null, label);
}

/** Vertical grouped columns: categories = labels, series = [{name, values, color}] */
export function columns(labels, series, { fmt = short, height = 240, label } = {}) {
  const W = 620, H = height, L = 46, B = 26, T = 8, R = 6;
  const max = nice(Math.max(...series.flatMap((x) => x.values), 1));
  const svg = s('svg', { viewBox: `0 0 ${W} ${H}` });
  for (let i = 0; i <= 4; i++) {
    const y = T + ((H - T - B) * i) / 4;
    svg.append(s('line', { class: 'grid', x1: L, x2: W - R, y1: y, y2: y }), txt(short(max - (max * i) / 4), { x: L - 6, y: y + 4, 'text-anchor': 'end' }));
  }
  const gw = (W - L - R) / labels.length, bw = Math.min((gw - 6) / series.length, 22);
  labels.forEach((lb, i) => {
    const cx = L + gw * i + gw / 2;
    if (labels.length <= 14 || i % Math.ceil(labels.length / 12) === 0) svg.append(txt(lb, { x: cx, y: H - 8, 'text-anchor': 'middle' }));
    series.forEach((se, k) => {
      const v = se.values[i] || 0, bh = (v / max) * (H - T - B), x = cx - (bw * series.length) / 2 + k * bw + 1;
      svg.append(hover(s('rect', { class: 'bar', x, y: H - B - bh, width: Math.max(bw - 2, 2), height: bh, rx: 3, fill: se.color }), `${lb} · ${se.name}: ${fmt === short ? v.toLocaleString('en-IN') : fmt(v)}`));
    });
  });
  return wrap(svg, series.map((x) => ({ name: x.name, color: x.color })), label);
}

/** Line chart: points = [{label, value}], with hover dots. */
export function line(points, { height = 220, fmt = (v) => v + '%', color = SERIES[0], min = 0, max, label } = {}) {
  if (points.length < 2) return h('div', { class: 'empty' }, 'Not enough data yet');
  const W = 620, H = height, L = 40, B = 26, T = 8, R = 10;
  const hi = max ?? nice(Math.max(...points.map((p) => p.value), 1)), lo = min;
  const X = (i) => L + ((W - L - R) * i) / (points.length - 1), Y = (v) => H - B - ((v - lo) / (hi - lo)) * (H - T - B);
  const svg = s('svg', { viewBox: `0 0 ${W} ${H}` });
  for (let i = 0; i <= 4; i++) { const v = lo + ((hi - lo) * i) / 4, y = Y(v); svg.append(s('line', { class: 'grid', x1: L, x2: W - R, y1: y, y2: y }), txt(short(v), { x: L - 6, y: y + 4, 'text-anchor': 'end' })); }
  const step = Math.ceil(points.length / 7);
  points.forEach((p, i) => { if (i % step === 0) svg.append(txt(p.label.slice(5), { x: X(i), y: H - 8, 'text-anchor': 'middle' })); });
  svg.append(s('path', { d: points.map((p, i) => `${i ? 'L' : 'M'}${X(i)},${Y(p.value)}`).join(''), fill: 'none', stroke: color, 'stroke-width': 2, 'stroke-linejoin': 'round' }));
  points.forEach((p, i) => svg.append(hover(s('circle', { class: 'pt', cx: X(i), cy: Y(p.value), r: points.length > 45 ? 3 : 4, fill: color, stroke: 'var(--surface)', 'stroke-width': 2 }), `${p.label}: ${fmt(p.value)}`)));
  return wrap(svg, null, label);
}

/** Share bar: one stacked bar of parts with a legend (used instead of pie/donut). */
export function share(data, { fmt = (v) => String(v) } = {}) {
  const total = data.reduce((a, d) => a + d.value, 0);
  if (!total) return h('div', { class: 'empty' }, 'No data yet');
  const parts = data.slice(0, 8);
  const bar = h('div', { style: 'display:flex;height:14px;gap:2px;border-radius:4px;overflow:hidden;margin:6px 0 12px' },
    parts.map((d, i) => hover(h('div', { style: `flex:${d.value};background:${SERIES[i]};min-width:2px` }), `${d.label}: ${fmt(d.value)} (${Math.round((d.value / total) * 100)}%)`)));
  return h('div', null, bar, h('div', { class: 'legend' }, parts.map((d, i) => h('span', null, h('i', { style: `background:${SERIES[i]}` }), `${d.label} · ${fmt(d.value)} (${Math.round((d.value / total) * 100)}%)`))));
}
