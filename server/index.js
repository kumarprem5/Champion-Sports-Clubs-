import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { db } from './db.js';
import { hashPassword } from './auth.js';
import { createApp } from './router.js';
import * as core from './routes/core.js';
import * as fees from './routes/fees.js';
import * as attendance from './routes/attendance.js';
import * as analytics from './routes/analytics.js';
import { dailyBackup } from './backup.js';

const here = dirname(fileURLToPath(import.meta.url));
/** A coach login can only mark attendance for their own athletes (and see today's birthdays among them). Everything else is refused. */
const COACH_OK = { GET: ['/api/me', '/api/config', '/api/attendance/roster', '/api/attendance/filters', '/api/birthdays'], POST: ['/api/attendance/bulk', '/api/change-password'] };
const coachGuard = (user, method, path) => user.role !== 'coach' || (COACH_OK[method] || []).includes(path.replace(/\/$/, ''));
export const app = createApp(resolve(here, '..', 'public'), coachGuard);
[core, fees, attendance, analytics].forEach((m) => m.mount(app));

// First run: create an admin account.
if (!db.prepare('SELECT 1 FROM users LIMIT 1').get()) {
  const pw = process.env.ADMIN_PASSWORD || 'admin12345';
  db.prepare("INSERT INTO users (username,name,role,password_hash) VALUES ('admin','Administrator','admin',?)").run(hashPassword(pw));
  console.log(`Created first user  admin / ${process.env.ADMIN_PASSWORD ? '(from ADMIN_PASSWORD)' : pw}  - change it after signing in.`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  dailyBackup(); setInterval(dailyBackup, 6 * 3600e3).unref();
  const port = Number(process.env.PORT) || 3000;
  app.listen(port, () => console.log(`Champion Sports Club Rewari running at http://localhost:${port}`));
}
