# Sports Club Manager

Web app for running a sports club: athletes, sports and categories, coaches, fees, subscriptions,
daily attendance, and analysis dashboards. Built for clubs of 500+ athletes.

**No installation of packages is needed.** It uses only what ships with Node.js 22.13 or newer
(built-in SQLite and HTTP server). The browser UI has no build step and no external libraries.

## Run it

```bash
node --version            # must be 22.13 or newer
npm run seed              # optional: ~650 demo athletes with 90 days of history
npm start                 # http://localhost:3000
```

Sign in with `admin` / `admin12345` (created on first start; set `ADMIN_PASSWORD` to choose your own, and
change it under Setup > My password). After seeding, two more demo logins exist: `accounts` and `coach`,
password `demo12345`. **Remove them under Setup > Staff logins before real use.**

Starting with an empty database (no seed) is fine: add sports, categories, coaches and plans under
Setup / Coaches / Fees, then add athletes.

| Setting | Env var | Default |
|---|---|---|
| Port | `PORT` | 3000 |
| Data folder (database + secret) | `DATA_DIR` | `./data` |
| Token signing secret | `APP_SECRET` | auto-generated in `data/.secret` |
| First admin password | `ADMIN_PASSWORD` | `admin12345` |

## Biometric attendance (file import)

1. Enrol each athlete on the fingerprint/face device. Note the **user number** the device gives them.
2. In the app: Athletes > Edit > **Biometric ID**, enter that user number.
3. Export the punch log from the device or its software as CSV or text (TXT/DAT).
4. Attendance > **Import biometric file**. Optionally set a "Mark Late after" time, press **Preview**, check the
   numbers, then **Import**.

The first punch of each athlete each day marks Present (or Late if after your time). Marks already saved are kept
unless you tick "Replace marks". Unknown device IDs, future dates, inactive athletes and unreadable lines are
reported, not imported. Only the ID number is stored in this app, never fingerprints or face data.
Tested layouts: tab-separated device dumps, CSV/semicolon files with a header (User ID / Emp Code, Date, Time or
a combined Date/Time column), day-first dates (03/11/2026) and ISO dates. Direct push from devices is not included.

## Backup and restore

All data is in one SQLite file: `data/club.db` (on Render: `/var/data/club.db`).

- **In the app (admin):** Setup > Backup & restore. Download a backup file, or upload one to restore.
  Restoring replaces all data, saves a safety copy first, and signs you out (use the logins in the backup).
- **Automatic:** one backup per day is saved in `data/backups/` (last 14 kept). Those sit on the same disk, so
  also download a copy regularly and keep it elsewhere.
- **By hand:** stop the app and copy the whole `data/` folder; to restore, put it back and start the app.

## What it does

- **Athletes**: full profile (guardian, blood group, address), search and filters, sortable list, CSV export.
  Category is suggested automatically from sport, age (from date of birth) and gender.
- **Sports & categories**: each sport has age/gender categories (e.g. "Under 14 Girls").
- **Coaches**: profile, athlete limit, load bars, move athletes between coaches, and one-click
  **auto-distribute** of unassigned athletes by sport (lightest load first, never beyond a coach's limit).
- **Fees & subscriptions**: plans (monthly / quarterly / annual / any period), subscriptions with
  discounts, automatic invoice generation per billing period (safe to run repeatedly), one-off charges,
  part-payments, receipts, payment reversal, overdue tracking.
- **Attendance**: pick a date, filter by sport / category / coach, tap Present / Late / Absent / Excused,
  save once. Coach logins only see their own athletes.
- **Analysis**: dashboard plus Reports with athletes by sport/category/age/gender, coach workload and
  results, attendance trends and at-risk athletes, revenue and collection rate, dues ageing and top
  defaulters. CSV exports for athletes, invoices, payments, attendance.
- **Roles**: `admin` (everything), `accountant` (fees; read-only elsewhere), `coach` (attendance only, see below).
- **Coach login**: sees one screen, Attendance, and only the athletes assigned to that coach. It cannot open athletes,
  fees, reports, setup, exports or other coaches' athletes (enforced on the server, not just hidden). Every coach login
  must be linked to a coach record (Setup > Staff logins).
- **WhatsApp to the father when an athlete is absent**: after saving attendance (or via the "WhatsApp absent parents"
  button) each absent athlete gets a WhatsApp button. WhatsApp opens with a short message ready; staff press Send.
  English or Hindi. The app does not send messages by itself (that needs the paid WhatsApp Business API).
- **Birthday wishes (bulk)**: choose Send birthday wishes, tick who to wish (or Select all), pick a design (Fancy, Festive, Short)
  and language (English/Hindi), then send one after another. Athletes 18 and over are wished directly on their own number.
  Also: download the list as CSV, or copy all messages. WhatsApp does not allow a website to send many at once, so each
  tap opens the next person's chat. On computers links open WhatsApp Web (emoji-safe); on phones the WhatsApp app.
- **Birthday list**: today's birthdays appear on the Attendance page (coach: own athletes) and on the admin dashboard
  (today plus next 7 days), each with a "Send wishes" WhatsApp button, English or Hindi.

Attendance rate counts Present and Late as attended.

## Layout

```
server/index.js        start-up, routes mounted here
server/db.js           SQLite schema
server/routes/*.js     core (athletes, coaches, sports...), fees, attendance, analytics
server/seed.js         demo data
server/test.js         API tests (npm test)
public/                the web app (plain ES modules)
```

## Before putting it on the internet

- Run it behind HTTPS (e.g. Caddy or nginx as a reverse proxy); sign-in tokens travel in headers.
- Change all default passwords and set `APP_SECRET`.
- SQLite handles a club of this size comfortably on one server. If you later need several servers or
  multiple branches writing at once, move to PostgreSQL (the SQL is plain and the schema is in `server/db.js`).
- Known limits of this first version: one sport per athlete, no SMS/email reminders, no online payments,
  no password-reset-by-email (an admin can remove and re-create a login).
