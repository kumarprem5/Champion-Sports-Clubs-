import { scryptSync, randomBytes, timingSafeEqual, createHmac } from 'node:crypto';
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { DATA_DIR } from './db.js';

function loadSecret() {
  if (process.env.APP_SECRET) return process.env.APP_SECRET;
  const f = resolve(DATA_DIR, '.secret');
  if (existsSync(f)) return readFileSync(f, 'utf8');
  const s = randomBytes(32).toString('hex');
  writeFileSync(f, s, { mode: 0o600 });
  return s;
}
const SECRET = loadSecret();

export function hashPassword(pw) {
  const salt = randomBytes(16).toString('hex');
  return `${salt}:${scryptSync(pw, salt, 64).toString('hex')}`;
}
export function verifyPassword(pw, stored) {
  const [salt, hash] = stored.split(':');
  const a = Buffer.from(hash, 'hex');
  const b = scryptSync(pw, salt, 64);
  return a.length === b.length && timingSafeEqual(a, b);
}
const b64 = (b) => Buffer.from(b).toString('base64url');
const sign = (s) => createHmac('sha256', SECRET).update(s).digest('base64url');

export function makeToken(user, ttlHours = 12) {
  const body = b64(JSON.stringify({ id: user.id, role: user.role, name: user.name, coach_id: user.coach_id ?? null, exp: Date.now() + ttlHours * 3600e3 }));
  return `${body}.${sign(body)}`;
}
export function readToken(tok) {
  if (!tok) return null;
  const [body, sig] = tok.split('.');
  if (!body || !sig) return null;
  const expected = Buffer.from(sign(body)), got = Buffer.from(sig);
  if (expected.length !== got.length || !timingSafeEqual(expected, got)) return null;
  try {
    const p = JSON.parse(Buffer.from(body, 'base64url').toString());
    return p.exp > Date.now() ? p : null;
  } catch { return null; }
}
