// Pick many people, then send each their WhatsApp message one after another.
// WhatsApp does not allow a website to send many messages at once, so the next person opens after each tap.
import { h, modal, toast, field, selectIn } from './ui.js';
import { getLang, setLang, STYLES, getStyle, setStyle, getTarget, setTarget, waLink, cleanPhone, copyText } from './whatsapp.js';

const csvCell = (v) => { const s = String(v ?? ''); return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };

/**
 * items: [{ id, name, sub, phone, make({ lang, style }) -> text }]
 * options: { title, intro, styles: true|false, csvName }
 */
export function openBulk(items, { title, intro, styles = false, csvName = 'whatsapp-messages.csv' }) {
  const st = { lang: getLang(), style: getStyle(), target: getTarget(), sel: new Set(items.filter((i) => cleanPhone(i.phone)).map((i) => i.id)), sent: new Set(), queue: null, pos: 0 };
  const body = h('div'); const m = modal(title, body);
  m.el.querySelector('.modal').style.width = 'min(820px, 100%)';
  const text = (i) => i.make({ lang: st.lang, style: st.style });
  const chosen = () => items.filter((i) => st.sel.has(i.id) && cleanPhone(i.phone));
  const link = (i) => waLink(i.phone, text(i), st.target);

  function controls() {
    const lang = selectIn('lang', [['en', 'English'], ['hi', 'हिंदी']], st.lang); lang.onchange = () => { st.lang = lang.value; setLang(st.lang); render(); };
    const target = selectIn('target', [['web', 'WhatsApp Web (computer)'], ['app', 'WhatsApp app (phone)']], st.target); target.onchange = () => { st.target = target.value; setTarget(st.target); render(); };
    const sty = styles ? selectIn('style', STYLES, st.style) : null; if (sty) sty.onchange = () => { st.style = sty.value; setStyle(st.style); render(); };
    return h('div', { style: 'display:flex;gap:10px;flex-wrap:wrap;margin-bottom:12px' }, h('div', { style: 'min-width:140px' }, field('Language', lang)), sty ? h('div', { style: 'min-width:170px' }, field('Message design', sty)) : null, h('div', { style: 'min-width:210px' }, field('Open with', target)));
  }

  function listView() {
    const ok = items.filter((i) => cleanPhone(i.phone));
    const all = h('input', { type: 'checkbox', style: 'width:auto', 'aria-label': 'Select all', checked: ok.length > 0 && ok.every((i) => st.sel.has(i.id)), onchange: (e) => { ok.forEach((i) => (e.target.checked ? st.sel.add(i.id) : st.sel.delete(i.id))); render(); } });
    const n = chosen().length;
    const preview = chosen()[0] || ok[0];
    return h('div', null,
      intro ? h('p', { class: 'muted', style: 'margin-top:0' }, intro) : null, controls(),
      h('label', { style: 'display:flex;gap:8px;align-items:center;margin-bottom:8px;font-weight:600;color:var(--text)' }, all, `Select all (${ok.length}) · ${n} selected`),
      h('div', { class: 'tablewrap', style: 'max-height:42vh' }, h('table', null, h('tbody', null, items.map((i) => {
        const has = !!cleanPhone(i.phone), l = has ? link(i) : null;
        return h('tr', null,
          h('td', { style: 'width:32px' }, h('input', { type: 'checkbox', style: 'width:auto', disabled: !has, checked: st.sel.has(i.id), 'aria-label': 'Select ' + i.name, onchange: (e) => { e.target.checked ? st.sel.add(i.id) : st.sel.delete(i.id); render(); } })),
          h('td', null, h('strong', null, i.name), h('div', { class: 'muted small' }, i.sub || '')),
          h('td', { class: 'r nowrap' }, !has ? h('span', { class: 'chip bad' }, 'No valid mobile number') : [st.sent.has(i.id) ? h('span', { class: 'chip good', style: 'margin-right:6px' }, 'Opened') : null,
            h('a', { href: l, target: '_blank', rel: 'noopener', class: 'btn sm', style: 'text-decoration:none', onclick: () => { st.sent.add(i.id); setTimeout(render, 80); } }, 'Open')]));
      })))),
      preview ? h('details', { style: 'margin-top:10px' }, h('summary', { style: 'cursor:pointer;color:var(--accent)' }, `Preview message for ${preview.name}`), h('pre', { style: 'white-space:pre-wrap;font:inherit;background:var(--surface-2);padding:12px;border-radius:8px;margin:8px 0 0' }, text(preview))) : null,
      h('div', { style: 'display:flex;gap:8px;flex-wrap:wrap;margin-top:14px' },
        h('button', { class: 'primary', disabled: !n, onclick: () => { st.queue = chosen(); st.pos = 0; render(); } }, `▶ Send selected one by one (${n})`),
        h('button', { disabled: !n, onclick: () => { const rows = [['Name', 'Mobile', 'Message'], ...chosen().map((i) => [i.name, '91' + cleanPhone(i.phone), text(i)])]; const blob = new Blob(['﻿' + rows.map((r) => r.map(csvCell).join(',')).join('\r\n')], { type: 'text/csv;charset=utf-8' }); const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(blob), download: csvName }); document.body.append(a); a.click(); a.remove(); } }, '⬇ Download list (CSV)'),
        h('button', { disabled: !n, onclick: async () => { toast((await copyText(chosen().map((i) => `${i.name} (${cleanPhone(i.phone)})\n${text(i)}`).join('\n\n------\n\n'))) ? 'All messages copied' : 'Could not copy', false); } }, 'Copy all messages')));
  }

  function stepView() {
    const q = st.queue;
    if (st.pos >= q.length) return h('div', { style: 'text-align:center;padding:20px' }, h('h2', null, '🎉 All done'), h('p', { class: 'muted' }, `${q.length} message${q.length > 1 ? 's' : ''} opened in WhatsApp. Make sure you pressed Send on each.`), h('button', { class: 'primary', onclick: () => { st.queue = null; render(); } }, 'Back to list'));
    const i = q[st.pos], t = text(i), l = link(i);
    return h('div', null, controls(),
      h('div', { class: 'muted', style: 'margin-bottom:6px' }, `Message ${st.pos + 1} of ${q.length}`),
      h('div', { style: 'height:6px;background:var(--surface-2);border-radius:4px;margin-bottom:12px;overflow:hidden' }, h('div', { style: `height:100%;width:${(st.pos / q.length) * 100}%;background:var(--accent)` })),
      h('h2', { style: 'margin:0 0 2px' }, i.name), h('div', { class: 'muted small', style: 'margin-bottom:8px' }, `${i.sub || ''} · ${i.phone}`),
      h('pre', { style: 'white-space:pre-wrap;font:inherit;background:var(--surface-2);padding:14px;border-radius:10px;margin:0 0 12px' }, t),
      h('div', { style: 'display:flex;gap:8px;flex-wrap:wrap' },
        h('a', { href: l, target: '_blank', rel: 'noopener', style: 'text-decoration:none;padding:9px 18px;border-radius:8px;background:#1f9d55;color:#fff;font-weight:600;font-size:15px', onclick: () => { st.sent.add(i.id); setTimeout(() => { st.pos++; render(); }, 120); } }, '📲 Open WhatsApp, then next'),
        h('button', { onclick: async () => toast((await copyText(t)) ? 'Message copied' : 'Could not copy') }, 'Copy message'),
        h('button', { onclick: () => { st.pos++; render(); } }, 'Skip'),
        h('button', { class: 'ghost', onclick: () => { st.queue = null; render(); } }, 'Back to list')),
      h('p', { class: 'hint' }, 'In WhatsApp, check the message and press Send. Then come back to this tab for the next person.'));
  }
  function render() { body.replaceChildren(st.queue ? stepView() : listView()); }
  render(); return m;
}
