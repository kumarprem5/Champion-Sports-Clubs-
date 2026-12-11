import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';
import { readToken } from './auth.js';

export class HttpError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}
export const bad = (m) => new HttpError(400, m);
export const notFound = (m = 'Not found') => new HttpError(404, m);

const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.json': 'application/json', '.ico': 'image/x-icon', '.png': 'image/png' };

export function createApp(publicDir, guard = null) {
  const routes = [];
  const add = (method) => (path, roles, handler) => {
    if (typeof roles === 'function') { handler = roles; roles = null; }   // null = any logged-in user
    const keys = [];
    const re = new RegExp('^' + path.replace(/:(\w+)/g, (_, k) => { keys.push(k); return '([^/]+)'; }) + '/?$');
    routes.push({ method, re, keys, roles, handler, open: roles === 'open' });
  };

  async function readBody(req) {
    const binary = (req.headers['content-type'] || '').startsWith('application/octet-stream');
    const chunks = []; let size = 0;
    for await (const c of req) { size += c.length; if (size > (binary ? 200e6 : 2e6)) throw new HttpError(413, 'Body too large'); chunks.push(c); }
    if (binary) return Buffer.concat(chunks);
    if (!chunks.length) return {};
    try { return JSON.parse(Buffer.concat(chunks).toString()); } catch { throw bad('Invalid JSON'); }
  }

  async function handle(req, res) {
    const url = new URL(req.url, 'http://x');
    try {
      if (url.pathname.startsWith('/api/')) {
        const route = routes.find((r) => r.method === req.method && r.re.test(url.pathname));
        if (!route) {
          if (routes.some((r) => r.re.test(url.pathname))) throw new HttpError(405, 'Method not allowed');
          throw notFound('Unknown endpoint');
        }
        const m = url.pathname.match(route.re);
        const params = Object.fromEntries(route.keys.map((k, i) => [k, decodeURIComponent(m[i + 1])]));
        let user = null;
        if (!route.open) {
          const h = req.headers.authorization || '';
          user = readToken(h.startsWith('Bearer ') ? h.slice(7) : null);
          if (!user) throw new HttpError(401, 'Not signed in');
          if (Array.isArray(route.roles) && !route.roles.includes(user.role)) throw new HttpError(403, 'You do not have permission for this action');
          if (guard && !guard(user, req.method, url.pathname)) throw new HttpError(403, 'Your login can only mark attendance');
        }
        const body = ['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method) ? await readBody(req) : {};
        const query = Object.fromEntries(url.searchParams);
        const out = await route.handler({ req, res, params, query, body, user });
        if (out && out.__file) {
          res.writeHead(200, { 'Content-Type': 'application/octet-stream', 'Content-Disposition': `attachment; filename="${out.filename}"`, 'Content-Length': out.__file.length });
          return res.end(out.__file);
        }
        if (out && out.__csv !== undefined) {
          res.writeHead(200, { 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': `attachment; filename="${out.filename}"` });
          return res.end(out.__csv);
        }
        res.writeHead(200, { 'Content-Type': 'application/json' });
        return res.end(JSON.stringify(out ?? { ok: true }));
      }
      // static files
      let p = normalize(decodeURIComponent(url.pathname)).replace(/^(\.\.[/\\])+/, '');
      if (p === '/' || p === '\\') p = '/index.html';
      const file = join(publicDir, p);
      if (!file.startsWith(publicDir)) throw new HttpError(403, 'Forbidden');
      try {
        const data = await readFile(file);
        res.writeHead(200, { 'Content-Type': MIME[extname(file)] || 'application/octet-stream' });
        res.end(data);
      } catch { throw notFound(); }
    } catch (e) {
      const status = e.status || (/UNIQUE|constraint/i.test(e.message) ? 409 : 500);
      let message = e.message;
      if (!e.status && /UNIQUE/i.test(message)) message = 'A record with these details already exists';
      else if (!e.status && /FOREIGN KEY/i.test(message)) message = 'This record is linked to other data and cannot be changed this way';
      else if (!e.status && /CHECK/i.test(message)) message = 'One of the values is not allowed';
      if (status === 500) console.error(e);
      res.writeHead(status, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: message }));
    }
  }

  return {
    get: add('GET'), post: add('POST'), put: add('PUT'), delete: add('DELETE'),
    listen(port, cb) { return createServer(handle).listen(port, cb); },
    server: () => createServer(handle),
  };
}
