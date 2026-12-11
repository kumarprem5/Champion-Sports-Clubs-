let token = null;
try { token = localStorage.getItem('club_token'); } catch {}
export const session = { get token() { return token; }, set(t) { token = t; try { t ? localStorage.setItem('club_token', t) : localStorage.removeItem('club_token'); } catch {} } };
let onAuthFail = () => {};
export const setAuthFailHandler = (f) => { onAuthFail = f; };

const qs = (o) => { const p = new URLSearchParams(); for (const [k, v] of Object.entries(o || {})) if (v !== '' && v !== null && v !== undefined) p.set(k, v); const s = p.toString(); return s ? '?' + s : ''; };

async function req(method, path, body, query) {
  const r = await fetch('/api' + path + qs(query), { method, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) });
  if (r.status === 401 && path !== '/login') { onAuthFail(); throw new Error('Please sign in again'); }
  const data = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(data.error || `Request failed (${r.status})`);
  return data;
}
export const api = {
  get: (p, q) => req('GET', p, undefined, q), post: (p, b) => req('POST', p, b ?? {}), put: (p, b) => req('PUT', p, b ?? {}), del: (p) => req('DELETE', p, {}),
  async upload(path, file) {
    const r = await fetch('/api' + path, { method: 'POST', headers: { 'Content-Type': 'application/octet-stream', Authorization: 'Bearer ' + token }, body: file });
    const data = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(data.error || `Upload failed (${r.status})`);
    return data;
  },
  async download(path, query) {
    const r = await fetch('/api' + path + qs(query), { headers: { Authorization: 'Bearer ' + token } });
    if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error || 'Download failed');
    const name = /filename="(.+)"/.exec(r.headers.get('content-disposition') || '')?.[1] || 'export.csv';
    const url = URL.createObjectURL(await r.blob());
    const a = Object.assign(document.createElement('a'), { href: url, download: name }); document.body.append(a); a.click(); a.remove(); URL.revokeObjectURL(url);
  },
};
