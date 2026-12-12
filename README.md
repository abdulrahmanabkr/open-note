# CampusNotes

A campus note-sharing platform where students publish lecture notes, handouts and past questions as page images, and every student on campus can find and read them. A separate admin noticeboard carries school, educational and business updates.

Built with **React + TypeScript** (frontend), **Node.js + Express** (backend) and **MySQL 8 / MariaDB 10.11** (database).

**Live deployment**

| Part | URL |
| --- | --- |
| Web app (custom domain) | <https://www.campusnotes.app> |
| Web app (AWS Amplify) | <https://main.d31yx1pzrkrp7o.amplifyapp.com> |
| API (EC2 + nginx) | <https://opennote-abdul.duckdns.org/api> |
| Health check | <https://opennote-abdul.duckdns.org/api/health> |

> **Branding note.** The product is presented as **CampusNotes** (previously OpenNote, then NoteSpace — the public web domain is `campusnotes.app`, a Namecheap domain connected to Amplify as a manual/external-DNS custom domain; both the root and `www` serve the same app, with `www` as the canonical address used in links). Some production identifiers intentionally keep the historical `opennote` spelling — the API hostname `opennote-abdul.duckdns.org`, the database and user `opennote`, the PM2 process `opennote-api`, the repository `open-note`, the Firebase project `opennote-61195`, the `localStorage` key `opennote.token`, and the local-seed-only demo `@opennote.app` accounts. These are infrastructure and compatibility identifiers, not user-facing branding; renaming them would require coordinated DNS, database, authentication and deployment changes.

---

## Table of contents

- [What is included](#what-is-included)
- [Architecture](#architecture)
- [Quick start (local development)](#quick-start-local-development)
- [Demo accounts](#demo-accounts)
- [Environment variables](#environment-variables)
- [Project structure](#project-structure)
- [How the main flows work](#how-the-main-flows-work)
- [API reference](#api-reference)
- [Database model](#database-model)
- [Scripts](#scripts)
- [Deployment to AWS (step by step)](#deployment-to-aws-step-by-step)
- [Operations runbook](#operations-runbook)
- [Troubleshooting](#troubleshooting)
- [Security checklist](#security-checklist)
- [Costs](#costs)
- [Known limitations and next steps](#known-limitations-and-next-steps)

---

## What is included

### For students
- **Email + password accounts** with hashed passwords and JWT sessions. New accounts must confirm their email address through a Resend-powered verification link before they can sign in.
- **Post a note** with 1–5000 pages from JPG, PNG, WEBP, GIF, AVIF, TIFF, BMP or PDF files (images up to 8 MB, PDFs up to 50 MB), described by title, subject, course code, department, level, session and note type. PDFs and multi-page TIFFs are split into one page image per page.
- **Publisher attribution** on every note: full name, class/level, department and the exact publish time.
- **Browse and filter** by school/faculty, department, level and note type, plus free-text search across titles, subjects, course codes and descriptions. Sort by newest, oldest, most viewed or most downloaded.
- **Read notes page by page** in the browser, with a full-screen lightbox, page downloads and shareable links.
- **Save/bookmark** notes and revisit them from a personal dashboard.
- **Manage your own notes**: edit details, add pages, remove pages or delete the note.
- **Profile page** to keep name, school, department, level, matric number and bio current.
- **Profile pictures**: upload any JPG, PNG, WEBP, GIF or AVIF image (up to 8 MB), change it later or remove it to fall back to initials. The picture appears in the header, on your dashboard, on every note you publish and in the admin directory.
- **Notifications**: get an email (Resend) and/or Telegram message when a note or announcement is published. Email is on by default; connect Telegram from your profile with a one-tap bot link. Both channels can be paused at any time.

### For admins
- **Three roles**: `student`, `admin`, `superadmin`.
- **Announcement publishing** with categories (school update, educational, business) and pinning.
- **Admin overview** with community stats and the latest uploads.
- **User directory** with search and role filters. Superadmins can promote/demote users and delete accounts.
- **Moderation on demand**: admins can edit or delete any note.

### Design & UX
- Editorial, responsive interface (Fraunces + Inter) that works from phone to desktop.
- Colourful design system (violet/pink/amber/teal gradients) with light and dark sections.
- URL-driven filters, so a search result can be bookmarked or shared.
- Accessible forms with inline validation, toasts for feedback and friendly empty/error states.
- Seeded demo content for local development (8 notes, 5 announcements, 8 accounts) and local sample note pages.

---

## Architecture

### Local development

```
Browser ──> Vite dev server :5173 ──> Express API :4000 ──> MySQL :3306 (or :3307)
                                            └──> backend/uploads (images on disk)
```

- The frontend calls `VITE_API_URL` (default `http://localhost:4000/api`).
- CORS on the API allows only the origins listed in `CLIENT_ORIGIN`.
- Images are served by Express from `/uploads/...`.

### Production deployment

```
Browser
  │  HTTPS
  ▼
AWS Amplify Hosting  ────────────────►  static React build (frontend/dist)
  │  HTTPS + CORS
  ▼
https://opennote-abdul.duckdns.org
  │  nginx :443  (Let's Encrypt certificate)
  ▼
Express API :4000  (pm2, systemd)
  │
  ├──► MariaDB 10.11 :3306 (loopback only)
  └──► /home/ec2-user/open-note/backend/uploads
```

| Part | Where it runs | Notes |
| --- | --- | --- |
| React frontend | **AWS Amplify Hosting** | Builds from GitHub `main`, output `frontend/dist` |
| Express API | **EC2** (Amazon Linux 2023) | pm2 + systemd, behind nginx |
| Database | **EC2** (MariaDB 10.11) | loopback only, not exposed to the internet |
| Uploaded images | **EC2 disk** | `backend/uploads`, served by nginx via the API |
| TLS certificate | **Let's Encrypt** (certbot) | auto-renewed by `certbot-renew.timer` |
| DNS | **DuckDNS** | `opennote-abdul.duckdns.org` → Elastic IP |

---

## Quick start (local development)

### 1. Requirements
- Node.js **20+** (tested on Node 24)
- MySQL **8+** or MariaDB **10.11+**, or Docker for the included MySQL container

### 2. Install dependencies
From the project root:

```bash
npm install
npm run install:all
```

### 3. Configure the environment

```bash
cp backend/.env.example backend/.env
```

The defaults match `docker-compose.yml`. **Change `JWT_SECRET` before deploying.** `RESEND_API_KEY` can stay empty locally: the API prints the verification link and returns `devVerifyUrl` so you can finish registration without email delivery.

The frontend reads `VITE_API_URL` (defaults to `http://localhost:4000/api`). To override:

```bash
cp frontend/.env.example frontend/.env
```

### 4. Start MySQL

With Docker:

```bash
docker compose up -d mysql
```

Or use an existing MySQL server and create a database/user:

```sql
CREATE DATABASE opennote CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
CREATE USER 'opennote'@'localhost' IDENTIFIED BY 'opennote';
GRANT ALL PRIVILEGES ON opennote.* TO 'opennote'@'localhost';
FLUSH PRIVILEGES;
```

Then set `DB_HOST`, `DB_PORT`, `DB_USER`, `DB_PASSWORD` and `DB_NAME` in `backend/.env`.

> The schema also runs unchanged on MariaDB 10.11 (that is what production uses).

### 5. Create the schema and seed demo data

```bash
npm run db:init
```

This is safe to re-run: tables use `IF NOT EXISTS` and the seeder skips content that already exists. To seed only:

```bash
npm run db:seed
```

### 6. Run both apps

```bash
npm run dev
```

- Frontend: <http://localhost:5173>
- API: <http://localhost:4000/api>
- Health check: <http://localhost:4000/api/health>

Or run them separately:

```bash
npm run dev:backend
npm run dev:frontend
```

### Local MySQL as a background service (optional, Linux)

On this development machine MySQL runs on port **3307** with its data directory in `~/tmp/opennote-mysql`, managed by a systemd **user** service so it survives closing the terminal:

```ini
# ~/.config/systemd/user/opennote-mysql.service
[Unit]
Description=CampusNotes development MySQL (port 3307)

[Service]
Type=simple
ExecStart=/usr/sbin/mysqld --datadir=%h/tmp/opennote-mysql --port=3307 \
  --bind-address=127.0.0.1 --socket=%h/tmp/opennote-mysql/mysql.sock \
  --pid-file=%h/tmp/opennote-mysql/mysql.pid \
  --log-error=%h/tmp/opennote-mysql/mysql.log --mysqlx=0
Restart=on-failure
RestartSec=5

[Install]
WantedBy=default.target
```

```bash
systemctl --user daemon-reload
systemctl --user enable --now opennote-mysql
loginctl enable-linger "$USER"     # start at boot, before login
systemctl --user status opennote-mysql
```

Set `DB_PORT=3307` in `backend/.env` to use it.

> Without `enable-linger`, the service stops when the last login session ends — which is what caused the recurring "database unreachable" errors during development.

---

## Demo accounts

| Role | Email | Password |
| --- | --- | --- |
| Superadmin | `admin@opennote.app` | `Admin1234!` |
| Admin | `updates@opennote.app` | `Admin1234!` |
| Student | `zara@opennote.app` | `Student1234!` |
| Student | `david@opennote.app` | `Student1234!` |
| Student | `fatima@opennote.app` | `Student1234!` |

There are no demo quick-fill buttons on the login screen. In local development, type one of the seeded credentials above into the form manually.

> The seeded accounts are inserted by `npm run db:seed` on a fresh database (mainly for local development) with `email_verified = 1`, so they skip the verification step.

> **Production cleanup:** all demo accounts were removed from the production database — the demo superadmin `admin@opennote.app` on 2026-12-04, and the remaining seeded accounts (`updates@`, `zara@`, `fatima@`, `aisha@`, `grace@`, `chinedu@`, all `@opennote.app`) on 2026-12-12, along with the 6 notes published by the demo students. Announcements they authored remain, showing as CampusNotes team posts. Real accounts were untouched, leaving `abdulrahmanabkr015@gmail.com` as the only superadmin. Do not run `npm run db:seed` against production: on a fresh database it recreates these demo accounts (they are local-development fixtures).

---

## Environment variables

### Backend (`backend/.env`)

| Variable | Required | Default | Purpose |
| --- | --- | --- | --- |
| `NODE_ENV` | production | `development` | `production` enables strict secret checks and cache headers |
| `PORT` | no | `4000` | API port |
| `CLIENT_ORIGIN` | yes | `http://localhost:5173` | Allowed browser origins, comma-separated, no trailing slash |
| `APP_URL` | yes | `http://localhost:5173` | Public web-app URL used in verification links (no trailing slash) |
| `JWT_SECRET` | **yes** | dev fallback | Signing key for sessions and form tokens; **required** when `NODE_ENV=production` |
| `RESEND_API_KEY` | production | — | Resend API key used to send verification and notification emails |
| `MAIL_FROM` | production | `CampusNotes <no-reply@campusnotes.app>` | Sender shown in emails; must be a verified Resend domain |
| `TELEGRAM_BOT_TOKEN` | for Telegram | — | Bot token from [@BotFather](https://t.me/BotFather) |
| `TELEGRAM_BOT_USERNAME` | for Telegram | — | Bot username without `@`, used in the connection link |
| `TELEGRAM_WEBHOOK_SECRET` | recommended | — | Random string Telegram must send with every webhook call |
| `PUBLIC_API_URL` | for Telegram | `http://localhost:4000/api` | Public API base including `/api`; the webhook is registered at `${PUBLIC_API_URL}/telegram/webhook` |
| `TURNSTILE_SITE_KEY` | for bot protection | — | Public Cloudflare Turnstile site key, served to the browser by `GET /api/config` |
| `TURNSTILE_SECRET_KEY` | for bot protection | — | Secret key used for server-side Turnstile verification; both keys must be set to enable challenges |
| `TELEGRAM_LINK_COOLDOWN_SECONDS` | no | `60` | Minimum wait between Telegram connection links for one account |
| `VERIFY_TOKEN_TTL_HOURS` | no | `24` | Lifetime of an email verification link |
| `VERIFY_RESEND_COOLDOWN_SECONDS` | no | `60` | Minimum wait between verification resends for one account |
| `DB_HOST` | yes | `127.0.0.1` | Database host |
| `DB_PORT` | yes | `3306` | Database port (`3307` on the dev machine) |
| `DB_USER` | yes | `opennote` | Database user |
| `DB_PASSWORD` | yes | `opennote` | Database password |
| `DB_NAME` | yes | `opennote` | Database name |

`config.ts` throws on startup if `NODE_ENV=production` and `JWT_SECRET` is missing. The server file is `chmod 600` and never committed.

The no-key bot layer (form tokens, honeypot, login lockout) is **always on** and needs no extra variables; it reuses `JWT_SECRET`. Turnstile stays **dormant** unless both `TURNSTILE_SITE_KEY` and `TURNSTILE_SECRET_KEY` are set. This makes rollout safe: the app keeps working while the keys are being created, and removing either key disables enforcement immediately.

### Frontend (`frontend/.env` or Amplify environment variables)

| Variable | Purpose |
| --- | --- |
| `VITE_API_URL` | Full API base **including `/api`**, e.g. `https://opennote-abdul.duckdns.org/api` |
| `VITE_FIREBASE_API_KEY` | Optional. Firebase web-app config; analytics stays off unless the API key, project ID, app ID and measurement ID are all set. |
| `VITE_FIREBASE_AUTH_DOMAIN` | Optional. Firebase auth domain from the copied web-app config. |
| `VITE_FIREBASE_PROJECT_ID` | Optional. Firebase project ID. |
| `VITE_FIREBASE_STORAGE_BUCKET` | Optional. Firebase storage bucket. |
| `VITE_FIREBASE_MESSAGING_SENDER_ID` | Optional. Firebase messaging sender ID. |
| `VITE_FIREBASE_APP_ID` | Optional. Firebase web-app ID. |
| `VITE_FIREBASE_MEASUREMENT_ID` | Optional. GA4 measurement ID (`G-…`); required to enable analytics. |

Notes:
- Vite inlines these values **at build time** — changing any of them requires a rebuild/redeploy.
- Production Firebase values are committed in `frontend/.env.production`. Leave the `VITE_FIREBASE_*` variables unset to keep analytics disabled.
- `client.ts` strips the trailing `/api` to build absolute image URLs (`API_ORIGIN`), so the `/api` suffix is required.
- The JWT is stored in `localStorage` under `opennote.token` and lasts 7 days.

---

## Project structure

```
open-note/
├── amplify.yml                     # AWS Amplify build spec (frontend only)
├── backend/
│   ├── src/
│   │   ├── config.ts              # env + upload limits
│   │   ├── index.ts               # express app, CORS, static uploads
│   │   ├── db/
│   │   │   ├── schema.sql         # MySQL/MariaDB tables
│   │   │   ├── pool.ts            # mysql2 pool
│   │   │   ├── init.ts            # create DB + apply schema + seed
│   │   │   └── seed.ts            # schools, courses, accounts, notes, updates
│   │   ├── lib/                   # http helpers, jwt, zod schemas, users, mail, Telegram, notifications
│   │   ├── middleware/            # auth/roles, multer uploads
│   │   └── routes/                # auth, notes, announcements, notifications, Telegram, taxonomy, admin, stats
│   ├── uploads/
│   │   ├── notes/                 # runtime note pages (gitignored)
│   │   ├── avatars/               # runtime profile pictures (gitignored)
│   │   └── samples/               # seeded sample note pages (committed)
│   └── scripts/smoke-test.mjs     # end-to-end API smoke test
├── frontend/
│   └── src/
│       ├── api/                   # fetch client + shared types
│       ├── components/            # layout, cards, filters, viewer, icons…
│       ├── context/               # auth + toast providers
│       ├── pages/                 # home, note detail, post, dashboard, admin…
│       ├── lib/                    # dates, levels, form guard, Firebase analytics
│       └── index.css              # design system
├── docker-compose.yml             # MySQL 8.4 (local)
└── package.json                   # convenience scripts
```

---

## How the main flows work

### Publishing a note
1. The student picks 1–5000 images or PDFs and fills in the course details.
2. The browser sends `multipart/form-data` to `POST /api/notes`.
3. Multer stores uploads in `backend/uploads/notes/<userId>/`. PDFs, multi-page TIFFs and BMP files are rendered into one PNG per page, then the originals are removed.
4. MySQL stores the relative paths of the resulting page images.

### Publisher details
Every note response joins the publisher row and returns:

```json
"publisher": {
  "id": 3,
  "fullName": "Zara Ibrahim",
  "level": "300",
  "departmentName": "Computer Science",
  "role": "student"
}
```

The note also carries `createdAt`; the UI shows both a relative time ("2 days ago") and the exact date/time.

### Profile pictures
1. The student picks an image on `/profile` — JPG, PNG, WEBP, GIF or AVIF, up to 8 MB.
2. The browser sends `multipart/form-data` to `POST /api/auth/me/avatar` with the field `avatar`.
3. Multer stores it in `backend/uploads/avatars/<userId>/` and `users.avatar_path` is updated.
4. The previous file is deleted, and the new picture is returned in the `user` payload so the UI updates immediately.
5. `DELETE /api/auth/me/avatar` clears the column and deletes the file, so the initials avatar returns.

The API exposes `avatarPath` on `user` and on every note's `publisher`; the frontend converts it to an absolute URL with `assetUrl()`. Uploading is only allowed for the signed-in user's own account.

### Filtering
`GET /api/notes` accepts:

| Param | Example | Notes |
| --- | --- | --- |
| `q` | `CSC 301` | Searches title, subject, course code and description |
| `schoolId` | `2` | Faculty / college |
| `departmentId` | `4` | Department |
| `level` | `300` | Stored as `100`…`700`, displayed as `100L`…`700L` |
| `noteType` | `past_question` | `lecture_note`, `handout`, `past_question`, `summary`, `textbook`, `other` |
| `courseCode` | `CSC 301` | Partial match |
| `publisherId` | `3` | Notes by one publisher |
| `sort` | `newest` | `newest`, `oldest`, `popular`, `downloads` |
| `page`, `limit` | `2`, `12` | Pagination |

All filters combine with AND and are mirrored in the URL on the frontend.

### Registration and email verification
1. `POST /api/auth/register` creates the account with `email_verified = 0` and returns the profile plus `verificationSent` — **no JWT**.
2. The API generates a 32-byte random token, stores only its SHA-256 hash with a 24-hour expiry (Unix seconds), and emails `APP_URL/verify-email?token=…` through Resend.
3. `POST /api/auth/login` returns **403** until the address is confirmed.
4. The `/verify-email` page posts the token to `POST /api/auth/verify-email`, which marks the account verified and returns a JWT, signing the user in.
5. `POST /api/auth/resend-verification` issues a fresh link (60-second cooldown, and the same response whether or not the account exists).
6. Links are single-use: verifying or reissuing clears the previous token.

In development (`NODE_ENV` not `production`) the API also returns `devVerifyUrl` and logs the link, so the flow can be tested without a Resend key. Production never exposes it.

**Matriculation-number privacy.** Registration optionally collects a matric/student ID (`matricNo`, maximum 40 characters; leaving it blank is fine — blank/`null` is stored as `null` — and it can also be set or changed later on the Profile page). It is treated as private data: the API returns it only in the owner's own responses (register/login/`GET /auth/me`/profile updates, shown on the student's Profile and Dashboard) and to `admin`/`superadmin` accounts (admin user directory and search, plus the superadmin-only new-registration alert). Public note and announcement payloads use explicit publisher/author fields that never include it, and `GET /api/auth/lookup/:id` is restricted to admin roles — a student cannot read another student's matric number through the API.

> Accounts that existed before this feature was added are marked verified by the migration, so existing users are not locked out.

### Notifications
When a note is published (`POST /api/notes`) or an admin publishes an announcement (`POST /api/announcements`), the API notifies every **verified** user who has that channel enabled, excluding the person who published it.

- **New registrations alert superadmins only.** When `POST /api/auth/register` creates an account, the API sends a registration alert to every verified user with the `superadmin` role who has email or Telegram enabled. The alert includes the new student's name, email, school, department, level, matric number and registration time, and links to `/admin`. Students and regular admins never receive it.
- **Email** is enabled by default for every account and uses the same Resend configuration as verification. The message links to the note or the announcements feed and includes a link to notification settings.
- **Telegram** is enabled by default in the database but only delivers after a user connects a chat. From **Profile → Notifications**, `POST /api/notifications/telegram/link` creates a 15-minute, single-use code and returns `https://t.me/<bot>?start=<code>`. The user presses **Start**; the bot webhook stores the chat ID and confirms the connection. The profile page polls until the link is confirmed.
- Users can pause email or Telegram independently (`PATCH /api/notifications/settings`) or disconnect Telegram entirely (`DELETE /api/notifications/telegram`). Sending `/stop` to the bot also pauses Telegram messages.
- Delivery runs in the background after the publish response, with a small concurrency limit. Email sends are spaced globally to stay under Resend's 10 requests/second limit. Telegram calls retry transient network or server errors up to three times. Failures are logged as `[notify]` and `[mail]`/`[telegram]` lines and never block publishing.
- The webhook is registered automatically at startup when `TELEGRAM_BOT_TOKEN` is set, using `${PUBLIC_API_URL}/telegram/webhook` and the optional secret header.

> **Sending domain:** production mail is sent from the verified `campusnotes.app` domain in Resend (`MAIL_FROM=CampusNotes <no-reply@campusnotes.app>`; DKIM at `resend._domainkey`, SPF/MX on the `send` subdomain via Forge, DMARC `p=none`), so verification and notification emails deliver to any address. Without a verified domain, Resend's shared sandbox sender (`onboarding@resend.dev`) only delivers to the Resend account owner and rejects other recipients with `403`.

### Analytics

CampusNotes sends Google Analytics 4 events through Firebase Analytics. Analytics is **optional and inert by default**: it only initialises when all four required values (`VITE_FIREBASE_API_KEY`, `VITE_FIREBASE_PROJECT_ID`, `VITE_FIREBASE_APP_ID`, `VITE_FIREBASE_MEASUREMENT_ID`) are present. If the config is missing, an ad blocker blocks the SDK, or the browser is unsupported, the module becomes a no-op and the app keeps working normally.

Production settings:

| Setting | Value |
| --- | --- |
| Firebase project | `opennote-61195` |
| Firebase web app ID | `1:1029913576800:web:9a1c2942e9edc2a73b8a05` |
| GA4 measurement ID | `G-FYBEFG4KBC` |
| Config file | [`frontend/.env.production`](frontend/.env.production) |

The values in `.env.production` are public client identifiers, not secrets. Amplify environment variables override the file if a different project is ever needed. Vite inlines these values at **build time**, so changing them requires a rebuild/redeploy.

#### Events tracked

| Event | Fired when |
| --- | --- |
| `page_view` | The SPA route changes |
| `login`, `sign_up` | A user signs in or completes registration |
| `note_publish`, `note_update` | A note is created or edited |
| `view_note` | A note detail page loads |
| `bookmark_add`, `bookmark_remove` | A note is saved or unsaved |
| `announcement_publish`, `announcement_update` | An admin publishes or edits a noticeboard update |

No emails, names, passwords, or note contents are sent. Events carry only IDs, roles, categories, and page paths.

#### Debug mode and DebugView

DebugView only lists hits that carry a debug flag. CampusNotes supports two ways to enable it:

- **One session:** open the app with `?debug_mode=true` (or `?debug=1`).
- **Persistent:** run `localStorage.setItem('debug_mode', 'true')` in the console and reload. Turn it off with `localStorage.removeItem('debug_mode')`.

While debug mode is on, every event includes `debug_mode: true`, which GA sends as `ep.debug_mode=true`, and the console prints `[analytics] …` lines such as:

```
[analytics] Firebase Analytics is ready in debug mode.
[analytics] event announcement_publish { category: "school", debug_mode: true }
```

> **Implementation detail — keep this when editing analytics code:** the debug flag is attached to each event by `withDebugParams()` in [`frontend/src/lib/analytics.ts`](frontend/src/lib/analytics.ts), not only to the SDK config. In this Firebase SDK version, config-level `debug_mode` is not reliably copied onto outgoing hits, so a config-only setup leaves DebugView empty even though Realtime receives data.

#### Verify analytics end to end

1. Open the app with `?debug_mode=true` after a hard refresh, or in a fresh tab.
2. **Console:** confirm `[analytics] Firebase Analytics is ready in debug mode.`
3. **Network:** filter for `collect`.
4. Perform an action (navigate, sign in, or post an announcement).
5. Select a `collect` request and confirm:
   - it targets `region1.google-analytics.com/g/collect` (or `google-analytics.com/g/collect`)
   - the body contains `ep.debug_mode=true`
   - the response is `204`
6. Open GA4/Firebase **Analytics → DebugView**, select the current device, and wait up to ~30 seconds.

DebugView is **not retroactive**: events sent before debug mode was enabled will not appear. Realtime reports show ordinary traffic even when DebugView is empty.

Useful console check:

```js
// gtag should be a function and dataLayer should contain the config + events
console.log(typeof window.gtag, window.dataLayer);
```

#### Use a different Firebase project

1. Create a project at [console.firebase.google.com](https://console.firebase.google.com/) and add a **Web** app.
2. Open **Project settings → Your apps → SDK setup and configuration** and copy the config values.
3. Put them in `frontend/.env.local` for local development, or replace `frontend/.env.production` for production:
   ```env
   VITE_FIREBASE_API_KEY=...
   VITE_FIREBASE_AUTH_DOMAIN=...
   VITE_FIREBASE_PROJECT_ID=...
   VITE_FIREBASE_STORAGE_BUCKET=...
   VITE_FIREBASE_MESSAGING_SENDER_ID=...
   VITE_FIREBASE_APP_ID=...
   VITE_FIREBASE_MEASUREMENT_ID=G-...
   ```
4. Enable Google Analytics in the Firebase project if prompted, then rebuild/redeploy.
5. Repeat the verification steps above.

> Firebase Analytics uses cookies/local storage and may require consent in some jurisdictions. Add a consent banner before enabling it for public traffic.

### Bot protection and rate limits

Protection is layered. A **no-key layer is always on**, and Cloudflare Turnstile is an optional stronger check that activates when its keys are configured.

**Always on (no third-party account needed)**

- **Signed form tokens.** `GET /api/form-token` returns a short-lived HMAC-signed timestamp. Registration, login, note create/edit and announcement create/edit submit it as `formToken`. The API rejects a missing or tampered token, a submission faster than **1 second**, and a token older than **4 hours**. This stops naive bots that fetch a page and post immediately.
- **Honeypot field.** The same forms include an off-screen `websiteUrl` input. Humans never see it; if a bot fills it, the API rejects the request.
- **Per-account login lockout.** After **10 failed passwords for the same email within 15 minutes**, that email is locked for **15 minutes**, regardless of IP. Unknown emails are tracked too, so the response does not reveal whether an account exists.
- **Per-IP rate limits.** See the table below.
- **Email verification.** An account cannot sign in until its address is confirmed.

**Optional: Cloudflare Turnstile**

Turnstile is **dormant until both keys are configured**, so the app is never locked out while the widget is being set up.

| Form | Action | Token field |
| --- | --- | --- |
| Registration | `register` | `turnstileToken` (JSON) |
| Login | `login` | `turnstileToken` (JSON) |
| Note create | `note_publish` | `turnstileToken` (multipart) |
| Note edit | `note_update` | `turnstileToken` (multipart) |
| Announcement create | `announcement_publish` | `turnstileToken` (JSON) |
| Announcement edit | `announcement_update` | `turnstileToken` (JSON) |

- `GET /api/config` returns `{ "turnstile": { "enabled": true, "siteKey": "…" } }`. The frontend reads it at runtime, so **enabling protection does not require a frontend rebuild**.
- The API verifies tokens against `https://challenges.cloudflare.com/turnstile/v0/siteverify`, checks the returned action matches the form, and fails closed with a clear error if Cloudflare cannot be reached.
- If the widget is enabled but no token is present, the request is rejected with **400** and `details.turnstile`. A failed token also returns **400**; a verification outage returns **503**.
- The note upload middleware runs before the token check, so rejected note requests still delete any files they received.

**Rate limits**

Limits are fixed-window, keyed by client IP, and stored in memory:

| Scope | Window | Max |
| --- | --- | --- |
| Login | 15 minutes | 30 |
| Registration | 1 hour | 10 |
| Verification link check | 1 hour | 60 |
| Resend verification | 1 hour | 10 |
| Note create/edit | 1 hour | 40 |
| Announcement create/edit | 1 hour | 60 |
| Profile edits | 1 hour | 60 |
| Avatar upload/remove | 1 hour | 20 |
| Bookmark changes | 1 hour | 120 |
| Notification settings / Telegram link | 1 hour | 60 |
| Admin role changes / user deletion | 1 hour | 60 |

- Exceeding a limit returns **429** with `Retry-After`, `RateLimit-Limit`, `RateLimit-Remaining` and `RateLimit-Reset` headers.
- Limits apply before uploads and database writes, so rejected requests do not save files.
- Loopback requests **without** `X-Forwarded-For` bypass Turnstile, form-token and rate-limit checks. This keeps local smoke tests working; nginx sets the forwarding header in production, and `trust proxy` makes `req.ip` the real client. The honeypot is still checked.
- In-memory counters and lockouts reset on restart and are not shared between instances. If you ever run more than one API instance, move them to Redis or a shared store.

**Enable Turnstile (optional)**

1. Open the [Cloudflare dashboard](https://dash.cloudflare.com/) → **Turnstile** → **Add widget**.
2. Name it `CampusNotes`, add the hostnames `www.campusnotes.app`, `campusnotes.app`, `main.d31yx1pzrkrp7o.amplifyapp.com` and `opennote-abdul.duckdns.org` (and `localhost` if you want it in development), and choose **Managed** mode.
3. Copy the **Site Key** and **Secret Key**.
4. Add both to `backend/.env`:
   ```env
   TURNSTILE_SITE_KEY=0x4AAAA...
   TURNSTILE_SECRET_KEY=0x4AAAA...
   ```
5. Restart the API so the new env is loaded:
   ```bash
   pm2 restart opennote-api --update-env
   ```
6. Open the app and confirm the widget appears on login/registration and before publishing. `GET /api/config` should now report `"enabled": true`.
7. To roll back, remove either key and restart; the widget disappears and enforcement stops.

For local development Cloudflare publishes always-pass test keys (`1x00000000000000000000AA` site key and `1x0000000000000000000000000000000AA` secret), which can be used in `backend/.env` without creating a widget.


### Session handling
- `POST /api/auth/login` returns `{ token, user }`.
- The token is kept in `localStorage` (`opennote.token`) and restored on load.
- `ProtectedRoute` redirects unauthenticated visitors to `/login?next=…`.
- If an authenticated request returns `401`, the token is cleared and a global `opennote:unauthorized` event signs the UI out.
- Because the token persists, opening the app while already signed in goes straight to the requested page (e.g. `/admin`) rather than showing the login form. Use **Sign out** to switch accounts.

---

## API reference

Base URL (production): `https://opennote-abdul.duckdns.org/api`
Local: `http://localhost:4000/api`
Authenticated requests use `Authorization: Bearer <jwt>`.

Everything except `POST /auth/register`, `POST /auth/login`, `POST /auth/verify-email`, `POST /auth/resend-verification`, `GET /config`, `GET /form-token`, `/taxonomy` and `/telegram/webhook` requires a signed-in user. The webhook authenticates Telegram with `TELEGRAM_WEBHOOK_SECRET` instead of a JWT. The web app mirrors this: only `/login`, `/register` and `/verify-email` are reachable without a session; every other page redirects to the login screen.

### Auth
| Method | Path | Access | Purpose |
| --- | --- | --- | --- |
| POST | `/auth/register` | public | Create a student account and send a verification email (returns no JWT) |
| POST | `/auth/login` | public | Email/password login; **403** until the email is verified |
| POST | `/auth/verify-email` | public | Confirm an email token and return a JWT |
| POST | `/auth/resend-verification` | public | Send a fresh verification link |
| GET | `/auth/me` | auth | Current profile |
| PATCH | `/auth/me` | auth | Update profile/class details |
| POST | `/auth/me/avatar` | auth | Upload or replace the profile picture (multipart, field `avatar`) |
| DELETE | `/auth/me/avatar` | auth | Remove the profile picture |

### Notes
| Method | Path | Access | Purpose |
| --- | --- | --- | --- |
| GET | `/notes` | auth | Filtered, paginated list |
| GET | `/notes/:id` | auth | Detail + images + publisher, increments views |
| POST | `/notes` | auth | Create note (multipart, field `images`) |
| PATCH | `/notes/:id` | owner/admin | Edit metadata, add pages |
| DELETE | `/notes/:id` | owner/admin | Delete note and its files |
| DELETE | `/notes/:id/images/:imageId` | owner/admin | Remove one page |
| GET | `/notes/:id/images/:imageId/download` | public | Download a page |
| GET | `/notes/mine` | auth | Your notes |
| GET | `/notes/bookmarks/mine` | auth | Saved notes |
| POST/DELETE | `/notes/:id/bookmark` | auth | Save/unsave |

### Announcements
| Method | Path | Access | Purpose |
| --- | --- | --- | --- |
| GET | `/announcements` | auth | Feed (pinned first); filters `category`, `q` |
| GET | `/announcements/:id` | auth | Single update |
| POST | `/announcements` | admin | Publish an update (notifies users) |
| PATCH | `/announcements/:id` | admin | Edit/pin |
| DELETE | `/announcements/:id` | admin | Delete |

### Notifications
| Method | Path | Access | Purpose |
| --- | --- | --- | --- |
| GET | `/notifications/settings` | auth | Email/Telegram preferences and connection state |
| PATCH | `/notifications/settings` | auth | Toggle `emailEnabled` / `telegramEnabled` |
| POST | `/notifications/telegram/link` | auth | Create a 15-minute Telegram deep link |
| DELETE | `/notifications/telegram` | auth | Disconnect the Telegram chat |
| POST | `/telegram/webhook` | Telegram secret | Bot updates (`/start`, `/stop`) |

### Reference data & administration
| Method | Path | Access | Purpose |
| --- | --- | --- | --- |
| GET | `/config` | public | Runtime bot-protection settings (`turnstile.enabled`, `turnstile.siteKey`) |
| GET | `/form-token` | public | Signed timestamp (`token`, `issuedAt`) for the no-key form guard; valid 4 hours, submit at least 1 second after issue |
| GET | `/taxonomy` | public | Schools, departments, levels, note types |
| GET | `/taxonomy/courses` | public | Courses by department/level |
| GET | `/stats` | auth | Landing-page counters |
| GET | `/admin/stats` | admin | Dashboard counters + latest notes |
| GET | `/admin/users` | admin | User directory (search/filter/paginate) |
| PATCH | `/admin/users/:id/role` | superadmin | Change a role |
| DELETE | `/admin/users/:id` | superadmin | Delete an account and its notes |

Uploads are served from `GET /uploads/...`.

---

## Database model

- `schools` → `departments` → `courses`
- `users` (role, school, department, level, matric number, bio, avatar path, email-verification state, notification preferences, Telegram chat/link state)
- `notes` (publisher, department/school/course, level, session, type, views, downloads, timestamps)
- `note_images` (one row per page, ordered)
- `announcements` (category, pinned flag, author)
- `bookmarks` (user ↔ note)

The full schema is in [`backend/src/db/schema.sql`](backend/src/db/schema.sql).

---

## Scripts

### Root
| Command | What it does |
| --- | --- |
| `npm run install:all` | Install backend + frontend dependencies |
| `npm run db:init` | Create database, apply schema, seed |
| `npm run db:seed` | Seed demo content only |
| `npm run dev` | Run API + web app together |
| `npm run build` | Type-check/build both apps |
| `npm start` | Run the compiled API |

### Backend
| Command | What it does |
| --- | --- |
| `npm run dev` | API with hot reload (tsx) |
| `npm run typecheck` | TypeScript check |
| `npm run smoke` | End-to-end API test (API must be running) |
| `npm run build` / `npm start` | Compile to `dist/` / run compiled API |
| `npm run db:init` / `db:seed` | Schema + seed / seed only |

### Frontend
| Command | What it does |
| --- | --- |
| `npm run dev` | Vite dev server |
| `npm run build` | Type-check + production build |
| `npm run preview` | Preview the production build |

Run the smoke test after starting the API:

```bash
cd backend
API_URL=http://localhost:4000 npm run smoke
```

It creates a temporary student, note and announcement, verifies permissions, uploads, downloads, bookmarks and admin routes, then deletes everything it created. Because `/api/notes` and `/api/announcements` require auth, the test sends the seeded student's token on those reads.

It also covers email verification: registration returns no JWT, unverified login is rejected with **403**, resending works, and a development `devVerifyUrl` activates the account. In production the verification link is only in the email, so those later authenticated checks fall back to the seeded student. Notification settings are exercised (load, disable email, re-enable email); actual email/Telegram delivery is logged but not asserted, so the suite does not need live provider credentials. **Against production the suite publishes and deletes a test note and announcement, which sends real notification emails/Telegram messages to users who enabled them.** Run it during a quiet period or ask users to pause notifications first.

---

## Deployment to AWS (step by step)

This is the exact procedure used for the current live deployment. Commands are for **Amazon Linux 2023**; the Ubuntu equivalents are noted where they differ.

### Overview

| Layer | Service | Why |
| --- | --- | --- |
| Frontend | Amplify Hosting | Free TLS, CDN, GitHub builds |
| API | EC2 | The app writes files to disk and needs a long-running Node process |
| Database | MariaDB on the same EC2 | Simple, cheap, private by default |
| DNS/TLS | DuckDNS + Let's Encrypt | Free hostname and certificate |

Amplify **cannot** run the Express API or MySQL — it only serves static files. Deploying the frontend alone leaves sign-in broken, which is why both parts are required.

---

### Part 1 — Frontend on Amplify

#### 1.1 Connect the repository

1. AWS Console → **Amplify** → **Create new app → Host web app**.
2. Choose **GitHub**, authorise AWS, select `abdulrahmanabkr/open-note`, branch `main`.
3. Leave **App root** empty — the repo's `amplify.yml` selects the frontend.

#### 1.2 Build spec (`amplify.yml`, committed at the repo root)

```yaml
version: 1
frontend:
  phases:
    preBuild:
      commands:
        - cd frontend
        - npm ci --cache .npm --prefer-offline
    build:
      commands:
        - npm run build
  artifacts:
    baseDirectory: frontend/dist
    files:
      - '**/*'
  cache:
    paths:
      - frontend/node_modules/**/*
```

> The root `package.json` build script compiles **both** apps. If Amplify runs it without backend dependencies installed, the build fails with `sh: line 1: tsc: command not found`. The build spec above avoids that by building only `frontend/`.

If Amplify ignores `amplify.yml`, paste the YAML into **App settings → Build settings → Edit**.

A successful log looks like:

```
# Executing command: cd frontend
# Executing command: npm run build
> opennote-frontend@1.0.0 build
> tsc --noEmit -p tsconfig.json && vite build
```

#### 1.3 Environment variable

**Hosting → Environment variables** (branch `main`):

```
VITE_API_URL = https://opennote-abdul.duckdns.org/api
```

Optional Firebase Analytics variables (omit all of them to keep analytics off):

```
VITE_FIREBASE_API_KEY = ...
VITE_FIREBASE_AUTH_DOMAIN = ...
VITE_FIREBASE_PROJECT_ID = ...
VITE_FIREBASE_STORAGE_BUCKET = ...
VITE_FIREBASE_MESSAGING_SENDER_ID = ...
VITE_FIREBASE_APP_ID = ...
VITE_FIREBASE_MEASUREMENT_ID = G-...
```

Rules:
- Must be the **exact** URL — nothing before `https://`, nothing after `/api`.
- Do **not** paste the DuckDNS website URL by mistake (`https://www.duckdns.org/dhttps://…` is a real failure mode).
- Changing it does **not** rebuild automatically: run **Deployments → Redeploy this version**.

#### 1.4 SPA rewrite rule

Without it, refreshing `/login` or `/notes/1` returns a 404. In **Hosting → Rewrites and redirects → Manage → Add rule**:

- **Source:** `</^[^.]+$|\.(?!(css|gif|ico|jpg|jpeg|js|png|txt|svg|woff|woff2|ttf|map|json|webp)$)([^.]+$)/>`
- **Target address:** `/index.html`
- **Type:** `200 (Rewrite)`

If you use the **JSON editor** instead of the form, every backslash must be doubled:

```json
[
  {
    "source": "</^[^.]+$|\\.(?!(css|gif|ico|jpg|jpeg|js|png|txt|svg|woff|woff2|ttf|map|json|webp)$)([^.]+$)/>",
    "target": "/index.html",
    "status": "200"
  }
]
```

A simpler rule that also works for this app (routes have no dots, assets do):

- **Source:** `</^[^.]*$/>` → **Target:** `/index.html` → **200 (Rewrite)**

---

### Part 2 — Backend + database on EC2

#### 2.1 Launch the instance

| Setting | Value used |
| --- | --- |
| Name | `opennote-api` |
| AMI | Amazon Linux 2023 (Ubuntu 24.04 also works — see the note below) |
| Type | `t3.micro` (1 GB) with 2 GB swap; `t3.small` is more comfortable |
| Storage | 8 GB gp3 (25 GB recommended for real uploads) |
| Key pair | `opennote-key` |
| Elastic IP | associated, so the address never changes |

Security group (`opennote-api-sg` recommended; the current one is the auto-created `launch-wizard-1`):

| Type | Port | Source |
| --- | --- | --- |
| SSH | 22 | **My IP** |
| HTTP | 80 | `0.0.0.0/0` (needed for certificate issuance + redirect) |
| HTTPS | 443 | `0.0.0.0/0` |

Never open `3306` or `4000`.

#### 2.2 Connect

```bash
chmod 400 ~/Downloads/opennote-key.pem
ssh -i ~/Downloads/opennote-key.pem ec2-user@<ELASTIC_IP>
```

Or add an alias to `~/.ssh/config`:

```
Host opennote
    HostName 13.62.101.92
    User ec2-user
    IdentityFile ~/Downloads/opennote-key.pem
    IdentitiesOnly yes
```

Then simply `ssh opennote`.

> Amazon Linux logs in as `ec2-user`; Ubuntu images use `ubuntu`. `ubuntu@…` against Amazon Linux gives `Permission denied (publickey)`.

#### 2.3 Install packages

```bash
sudo dnf install -y nginx mariadb1011-server git certbot python3-certbot-nginx nodejs20 nodejs20-npm
sudo systemctl enable --now mariadb
```

Installed versions in production: nginx 1.30.7, Node 20.20.2 / npm 10.8.2, MariaDB 10.11.19, certbot 2.6.0.

**Ubuntu equivalent:**

```bash
sudo apt update
sudo apt install -y nginx mysql-server git certbot python3-certbot-nginx
curl -fsSL https://deb.nodesource.com/setup_22.x | sudo -E bash -
sudo apt install -y nodejs
sudo systemctl enable --now mysql
```

**Why MariaDB and not MySQL 8?** Amazon Linux 2023 does not ship a MySQL server package (only MariaDB 10.5–12.3). MariaDB is wire-compatible with `mysql2`, and the schema (`InnoDB`, `utf8mb4`, `ENUM`, foreign keys, `ON DUPLICATE KEY UPDATE`) runs unchanged. If you specifically need MySQL 8, add Oracle's community repository or use RDS.

#### 2.4 Add swap (1 GB instance only)

```bash
sudo fallocate -l 2G /swapfile
sudo chmod 600 /swapfile
sudo mkswap /swapfile
sudo swapon /swapfile
echo '/swapfile none swap sw 0 0' | sudo tee -a /etc/fstab
```

Tune MariaDB for a small box (`/etc/my.cnf.d/opennote.cnf`):

```ini
[mysqld]
innodb_buffer_pool_size = 128M
performance_schema = OFF
max_connections = 50
```

```bash
sudo systemctl restart mariadb
```

#### 2.5 Create the database and app user

```bash
sudo mariadb
```

```sql
CREATE DATABASE opennote CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
CREATE USER 'opennote'@'localhost' IDENTIFIED BY '<strong-password>';
CREATE USER 'opennote'@'127.0.0.1' IDENTIFIED BY '<strong-password>';
GRANT ALL PRIVILEGES ON opennote.* TO 'opennote'@'localhost';
GRANT ALL PRIVILEGES ON opennote.* TO 'opennote'@'127.0.0.1';
FLUSH PRIVILEGES;
```

Create both host entries — the app connects over TCP to `127.0.0.1`, and name resolution can map that to `localhost`.

Verify it listens only on loopback:

```bash
ss -ltn | grep 3306      # 127.0.0.1:3306
mysql -h 127.0.0.1 -u opennote -p opennote -e "SELECT 1;"
```

#### 2.6 Clone, configure and build

```bash
cd ~
git clone https://github.com/abdulrahmanabkr/open-note.git
cd open-note/backend

npm ci          # full install: tsc and tsx are needed to build and seed
npm run build
```

Create `backend/.env` (`chmod 600`):

```env
NODE_ENV=production
PORT=4000
CLIENT_ORIGIN=https://www.campusnotes.app,https://campusnotes.app,https://main.d31yx1pzrkrp7o.amplifyapp.com
APP_URL=https://www.campusnotes.app

JWT_SECRET=<openssl rand -hex 32>

RESEND_API_KEY=<re_...>
MAIL_FROM=CampusNotes <no-reply@yourdomain.com>

DB_HOST=127.0.0.1
DB_PORT=3306
DB_USER=opennote
DB_PASSWORD=<strong-password>
DB_NAME=opennote
```

```bash
openssl rand -hex 32        # generate JWT_SECRET
chmod 600 .env
npm run db:init             # schema + seed (run once)
```

`CLIENT_ORIGIN` must match the Amplify URL exactly, with no trailing slash. Multiple origins are comma-separated. Changes require `pm2 restart opennote-api --update-env`.

#### 2.7 Set up Resend for verification emails

Registration creates an unverified account and emails a confirmation link. The API sends that mail through [Resend](https://resend.com); without a key, production registration still succeeds but the user never receives a link and cannot sign in.

1. Create a free Resend account and add your sending domain under **Domains → Add Domain**.
2. Add the DNS records Resend shows (SPF, DKIM and, for the root domain, DMARC) at your DNS provider. Wait until the domain status is **Verified**.
3. Create an API key under **API Keys** with **Sending access**, then set in `backend/.env`:
   ```env
   APP_URL=https://www.campusnotes.app
   RESEND_API_KEY=re_xxxxxxxxxxxxxxxx
   MAIL_FROM=CampusNotes <no-reply@yourdomain.com>
   ```
   `MAIL_FROM` must use the verified domain. `APP_URL` is the public frontend URL (the `www.campusnotes.app` custom domain), so links open the public site rather than localhost.
4. Restart and confirm the key is loaded:
   ```bash
   pm2 restart opennote-api --update-env
   pm2 logs opennote-api --lines 30 --nostream
   ```
5. Register a throwaway account on the live site, confirm the email arrives, open the link, and sign in.

**Sending mail:** production uses the verified `campusnotes.app` domain in Resend, so real students at any address receive mail. (Resend's shared `onboarding@resend.dev` sandbox sender only delivers to the Resend account owner; it remains only as the code default for local development without a key.) In development (`NODE_ENV` not `production`) the API returns `devVerifyUrl` and logs the link, so no key is needed locally.

#### 2.8 Set up Telegram notifications

1. Open [@BotFather](https://t.me/BotFather) in Telegram, send `/newbot`, choose a name and a username ending in `bot`, and copy the token.
2. Add these lines to `backend/.env`:
   ```env
   TELEGRAM_BOT_TOKEN=<token from BotFather>
   TELEGRAM_BOT_USERNAME=<username without @>
   TELEGRAM_WEBHOOK_SECRET=<openssl rand -hex 32>
   PUBLIC_API_URL=https://opennote-abdul.duckdns.org/api
   ```
3. Restart the API. On startup it calls Telegram's `setWebhook` with `${PUBLIC_API_URL}/telegram/webhook` and the secret header:
   ```bash
   pm2 restart opennote-api --update-env
   pm2 logs opennote-api --lines 30 --nostream | grep telegram
   ```
4. Confirm the webhook from any machine:
   ```bash
   curl -s "https://api.telegram.org/bot<token>/getWebhookInfo"
   ```
   It should show the DuckDNS URL, no `last_error_message`, and pending updates near zero.
5. Sign in to CampusNotes, open **Profile → Notifications**, click **Connect Telegram**, press **Start** in the bot, and return to the page. It polls until the chat is linked.
6. Publish a test note or announcement from a second account and confirm the Telegram message arrives.

If automatic registration fails (for example the API cannot reach Telegram), register it manually:
```bash
curl -X POST "https://api.telegram.org/bot<token>/setWebhook" \
  -H 'Content-Type: application/json' \
  -d '{"url":"https://opennote-abdul.duckdns.org/api/telegram/webhook","secret_token":"<secret>","allowed_updates":["message"]}'
```

#### 2.9 Run the API with pm2

```bash
sudo npm install -g pm2
cd ~/open-note/backend
pm2 start dist/index.js --name opennote-api --time
pm2 save
sudo env PATH="$PATH:/usr/bin" pm2 startup systemd -u ec2-user --hp /home/ec2-user
```

This installs `pm2-ec2-user.service`, so the API starts on boot. Start pm2 from inside `backend/` — `config.uploadsDir` is `process.cwd()/uploads`.

```bash
pm2 ls
pm2 logs opennote-api
curl http://127.0.0.1:4000/api/health
```

#### 2.10 nginx reverse proxy

`/etc/nginx/conf.d/opennote-api.conf`:

```nginx
server {
    listen 80;
    listen [::]:80;
    server_name opennote-abdul.duckdns.org;

    # note uploads: PDFs up to 50 MB plus rendered page images
    client_max_body_size 200m;

    location / {
        proxy_pass http://127.0.0.1:4000;
        proxy_http_version 1.1;
        proxy_set_header Host              $host;
        proxy_set_header X-Real-IP         $remote_addr;
        proxy_set_header X-Forwarded-For   $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;

        # PDF/TIFF page rendering can take a while
        proxy_read_timeout 300s;
        proxy_send_timeout 300s;
    }
}
```

The stock Amazon Linux `nginx.conf` contains a catch-all `server { listen 80; … }` that would shadow this one. It was commented out (lines 37–53) and the original saved as `/etc/nginx/nginx.conf.orig`.

```bash
sudo nginx -t
sudo systemctl enable --now nginx
sudo systemctl reload nginx
curl -s http://127.0.0.1/api/health
```

SELinux on this instance is **Permissive**. If you switch it to Enforcing, allow nginx to reach the loopback API:

```bash
sudo setsebool -P httpd_can_network_connect 1
```

There is no host firewall (`firewalld` inactive); the security group is the firewall.

---

### Part 3 — DNS + HTTPS

#### 3.1 DNS

Create a free subdomain at [duckdns.org](https://www.duckdns.org) and point it at the Elastic IP:

```
opennote-abdul.duckdns.org  →  13.62.101.92
```

Verify from two public resolvers:

```bash
curl -s 'https://dns.google/resolve?name=opennote-abdul.duckdns.org&type=A'
curl -s -H 'accept: application/dns-json' 'https://cloudflare-dns.com/dns-query?name=opennote-abdul.duckdns.org&type=A'
```

A real domain works the same way: add an `A` record (`api.example.com → 13.62.101.92`).

#### 3.2 Certificate

```bash
sudo certbot --nginx \
  -d opennote-abdul.duckdns.org \
  --redirect \
  --agree-tos \
  --register-unsafely-without-email \
  --non-interactive
```

Certbot edits the nginx server block, adds the 443 listener, and installs an HTTP→HTTPS redirect. Current certificate: ECDSA, valid until **2027-02-20**.

```bash
curl https://opennote-abdul.duckdns.org/api/health
curl -I http://opennote-abdul.duckdns.org/api/health     # 301 → https
```

#### 3.3 Auto-renewal

The package ships `certbot-renew.timer` **disabled**; enable it or the certificate silently expires:

```bash
sudo systemctl enable --now certbot-renew.timer
systemctl list-timers | grep certbot
sudo certbot renew --dry-run
```

---

### Part 4 — Connect Amplify to the API

1. Set `VITE_API_URL` to `https://opennote-abdul.duckdns.org/api`.
2. **Redeploy** the branch (env changes alone do not rebuild).
3. Hard-refresh the site (`Ctrl+Shift+R`) or open a cache-busting URL (`/login?cb=2`).
4. Confirm the new bundle:

```bash
curl -s https://main.d31yx1pzrkrp7o.amplifyapp.com/login | grep -oE '/assets/[^"]+\.js'
curl -s https://main.d31yx1pzrkrp7o.amplifyapp.com/assets/<new-bundle>.js \
  | grep -oE 'https?://[a-zA-Z0-9_.:-]+/api'
```

The only URL printed must be `https://opennote-abdul.duckdns.org/api`.

---

### Part 5 — Verification checklist

```bash
# 1. API up on the server
curl -s http://127.0.0.1:4000/api/health

# 2. Public HTTPS
curl -s https://opennote-abdul.duckdns.org/api/health

# 3. Real login (use a real verified account — demo accounts no longer exist in production)
curl -s -X POST https://opennote-abdul.duckdns.org/api/auth/login \
  -H 'Content-Type: application/json' \
  -d '{"email":"<your-verified-admin-email>","password":"<your-admin-password>"}'

# 4. CORS preflight from the Amplify origin
curl -s -D - -o /dev/null -X OPTIONS https://opennote-abdul.duckdns.org/api/auth/login \
  -H 'Origin: https://main.d31yx1pzrkrp7o.amplifyapp.com' \
  -H 'Access-Control-Request-Method: POST' | grep -i access-control

# 5. Uploads
curl -s -o /dev/null -w '%{http_code}\n' \
  https://opennote-abdul.duckdns.org/uploads/samples/note-page-1.svg

# 6. Full API suite (on the server)
cd ~/open-note/backend && API_URL=http://127.0.0.1:4000 npm run smoke
```

Browser: sign in, open a note (images load), create a note with an image.

Email verification (production, after Resend is configured):

```bash
# Register a throwaway account
curl -s -X POST https://opennote-abdul.duckdns.org/api/auth/register \
  -H 'Content-Type: application/json' \
  -d '{"fullName":"Verify Test","email":"you@example.com","password":"Testing1234!","schoolId":2,"departmentId":4,"level":"300"}'

# Login must be blocked with 403 until the link is opened
curl -s -o /dev/null -w '%{http_code}\n' -X POST https://opennote-abdul.duckdns.org/api/auth/login \
  -H 'Content-Type: application/json' \
  -d '{"email":"you@example.com","password":"Testing1234!"}'
```

Then open the emailed link, confirm it lands on the Amplify `/verify-email` page, and check that login now returns a token. Use a mailbox you can actually read; production mail comes from the verified `campusnotes.app` domain, so any real address works (check spam for the first messages from a new domain).

The smoke test registers a temporary account, asserts that login is blocked with 403, and resends the verification link. In development it follows `devVerifyUrl` to complete verification; in production the link only exists in the email, so the authenticated checks continue with the seeded student. Note the smoke test assumes a seeded demo student exists, i.e. it is meant for a locally seeded (or staging) database — against production, where the demo accounts were removed on 2026-12-12, it will fail at the seeded-student login. Use the manual `TOKEN` example below with a real verified account instead.

Notifications (after Resend and/or Telegram are configured):

```bash
TOKEN=$(curl -s -X POST https://opennote-abdul.duckdns.org/api/auth/login \
  -H 'Content-Type: application/json' \
  -d '{"email":"<your-verified-admin-email>","password":"<your-admin-password>"}' | sed -n 's/.*"token":"\([^"]*\)".*/\1/p')

curl -s https://opennote-abdul.duckdns.org/api/notifications/settings \
  -H "Authorization: Bearer $TOKEN"
```

Then open **Profile → Notifications**, connect Telegram if enabled, publish a note from another account, and check the API logs for `[notify] note …`. The email recipient must be deliverable from the verified `campusnotes.app` domain (any real address works; first messages from a new domain may land in spam).

---

### Current production inventory

| Item | Value |
| --- | --- |
| Amplify app ID | `d31yx1pzrkrp7o` |
| Amplify URL | `https://main.d31yx1pzrkrp7o.amplifyapp.com` |
| Custom domain | `campusnotes.app` (Namecheap registrar/DNS, Amplify manual external-DNS custom domain; root and `www` both serve the app, `www` canonical in links) |
| AWS region / AZ | `eu-north-1` / `eu-north-1b` |
| EC2 instance | `i-052e732064f7b8ff2` (t3.micro, Amazon Linux 2023.12) |
| Elastic IP | `13.62.101.92` |
| Security group | `launch-wizard-1` |
| SSH | `ssh opennote` → `ec2-user@13.62.101.92` |
| API base | `https://opennote-abdul.duckdns.org/api` |
| App directory | `/home/ec2-user/open-note` |
| Uploads | `/home/ec2-user/open-note/backend/uploads` |
| Database | MariaDB 10.11.19, database `opennote`, user `opennote` |
| Email delivery | Resend, sender `CampusNotes <no-reply@campusnotes.app>` (verified domain; DKIM/SPF/MX/DMARC in place) |
| Notifications | Email on by default; Telegram opt-in via a bot deep link; publish and new-registration events are sent in the background |
| Superadmins | `abdulrahmanabkr015@gmail.com` only; demo superadmin `admin@opennote.app` removed 2026-12-04, all remaining demo accounts removed 2026-12-12 (with their 6 demo-student notes) |
| Analytics | Firebase project `opennote-61195`, measurement `G-FYBEFG4KBC`; config committed in `frontend/.env.production`; DebugView uses per-event `debug_mode` (commit `d547221`), verified 2026-12-08 with a `204` `collect` response containing `ep.debug_mode=true` |
| Telegram bot | `@opennotebot`, webhook `https://opennote-abdul.duckdns.org/api/telegram/webhook` |
| Process manager | pm2 7.1.2, unit `pm2-ec2-user.service` |
| Certificate | Let's Encrypt, expires 2027-02-20, auto-renew enabled |
| Runtime versions | Node 20.20.2, nginx 1.30.7, certbot 2.6.0 |

**Custom-domain DNS (Namecheap → Amplify, manual/external DNS).** The Amplify custom domain was added with *Manual configuration*, so DNS stays at Namecheap (**Advanced DNS → Host Records**). Namecheap quirks: the **Host** field takes only the part before the domain (Namecheap appends `campusnotes.app` itself), values must not end with a trailing dot, and Namecheap's equivalent of Amplify's **ANAME** is **ALIAS**. Records in place:

| Namecheap Type | Host | Value | Purpose |
| --- | --- | --- | --- |
| `CNAME` | `_490d510626360c5a9f196fd12814bd87` | `_589683d317768389a48b2f4b94eed88f.wzccmgtwzk.acm-validations.aws` | ACM certificate validation — **never delete** (needed for auto-renewal) |
| `CNAME` | `www` | `d11gfb504ccix.cloudfront.net` | Serves `www.campusnotes.app` (canonical) |
| `ALIAS` | `@` | `d11gfb504ccix.cloudfront.net` | Root `campusnotes.app` (serves the same app; canonical links use `www`) |

Backend `.env` matches: `APP_URL=https://www.campusnotes.app` and `CLIENT_ORIGIN` allows `https://www.campusnotes.app`, `https://campusnotes.app`, plus the Amplify URL as fallback. The API itself still lives at `https://opennote-abdul.duckdns.org/api` (moving it to e.g. `api.campusnotes.app` is a separate, later change). Verified live 2026-12-12: root resolves via ALIAS to CloudFront, `www` returns HTTP 200 over HTTPS. `amplify.yml` also sets `Cache-Control: ... s-maxage=0, must-revalidate` for `/index.html` and all SPA routes (catch-all `**` pattern), overriding Amplify's default 1-year shared-cache `s-maxage` — otherwise CDN edges can serve a stale `index.html` that references hashed CSS/JS assets deleted by the latest deploy (browser 404s). Hashed files under `/assets/*` are served as immutable.

Secrets (JWT key, DB password, Resend API key) live only in `/home/ec2-user/open-note/backend/.env` on the instance.

---

## Operations runbook

### Service control

```bash
# API
pm2 ls
pm2 restart opennote-api
pm2 logs opennote-api --lines 100
pm2 save

# Database
sudo systemctl status mariadb
sudo systemctl restart mariadb

# Web server / TLS
sudo systemctl status nginx
sudo nginx -t && sudo systemctl reload nginx
```

All three are enabled at boot: `nginx`, `mariadb`, `pm2-ec2-user`.

### Logs

| What | Where |
| --- | --- |
| API stdout / errors | `~/.pm2/logs/opennote-api-out.log`, `-error.log` |
| nginx access / errors | `/var/log/nginx/access.log`, `error.log` |
| MariaDB | `/var/log/mariadb/mariadb.log` |
| Let's Encrypt | `/var/log/letsencrypt/letsencrypt.log` |
| systemd | `journalctl -u nginx`, `journalctl -u mariadb` |

### Deploy an update

```bash
ssh opennote
cd ~/open-note
git pull
cd backend
npm ci
npm run build
npm run db:init
pm2 restart opennote-api
```

`dist/` is gitignored, so the build step is required. `npm run db:init` is safe to re-run: it applies the schema, additive migrations and seed data without overwriting existing rows.

> **Schema changes:** `db:init` also applies additive migrations (for example `users.avatar_path` and the email-verification columns). Run it once after pulling a release that adds a column, then restart pm2. The email-verification migration marks accounts that already existed as verified, so current users are not locked out.

> If `git pull` complains about local changes to `backend/scripts/smoke-test.mjs`, the deployed copy was patched to send auth tokens. Commit that fix from your machine first, or run `git checkout -- backend/scripts/smoke-test.mjs` on the server before pulling.

Frontend updates deploy automatically when `main` is pushed (Amplify builds it). If only the API URL changes, update the Amplify env var and redeploy.

### Backups and restore

Nothing is backed up automatically yet. `~/backup.sh`:

```bash
#!/usr/bin/env bash
set -euo pipefail
cd /home/ec2-user/open-note/backend
DBP=$(sed -n 's/^DB_PASSWORD=//p' .env)
mkdir -p /home/ec2-user/backups
STAMP=$(date +%F)

mysqldump -h 127.0.0.1 -u opennote -p"$DBP" --single-transaction opennote \
  | gzip > "/home/ec2-user/backups/db-$STAMP.sql.gz"

tar czf "/home/ec2-user/backups/uploads-$STAMP.tgz" \
  -C /home/ec2-user/open-note/backend uploads

find /home/ec2-user/backups -type f -mtime +14 -delete
```

```bash
chmod +x ~/backup.sh
crontab -e
# 0 3 * * * /home/ec2-user/backup.sh
```

Restore:

```bash
gunzip < db-YYYY-MM-DD.sql.gz | mysql -h 127.0.0.1 -u opennote -p opennote
tar xzf uploads-YYYY-MM-DD.tgz -C /home/ec2-user/open-note/backend
```

Also enable **EBS snapshots** weekly — that covers the whole disk, including uploads and `.env`.

### Certificates

```bash
sudo certbot certificates
sudo certbot renew --dry-run
sudo certbot --nginx -d <new-hostname>       # after adding DNS
```

Renewal runs twice daily via `certbot-renew.timer`; nginx is reloaded automatically.

### Disk, memory and swap

```bash
df -h /
free -h
swapon --show
du -sh ~/open-note/backend/uploads
```

To grow the EBS volume: EC2 console → **Volumes → Modify volume** → stop/start the instance if prompted, then:

```bash
sudo xfs_growfs /        # Amazon Linux (XFS)
# sudo resize2fs /dev/nvme0n1p1   # ext4
```

Uploads grow with usage; plan for S3/EFS before hosting many large notes.

### Secrets

- Rotate `JWT_SECRET`: edit `backend/.env`, `pm2 restart opennote-api --update-env`. **All users are signed out.**
- Rotate the DB password: `ALTER USER` in MariaDB, update `.env`, restart pm2.
- Rotate `RESEND_API_KEY`: create a new sending key in Resend, update `.env`, `pm2 restart opennote-api --update-env`, then revoke the old key.
- Rotate `TELEGRAM_BOT_TOKEN`: use `/revoke` in BotFather, update `.env`, restart pm2. Rotate `TELEGRAM_WEBHOOK_SECRET` at the same time; the webhook is re-registered on startup.
- Never commit `.env`; it is gitignored and `chmod 600`.

### Allowed origins

```bash
nano ~/open-note/backend/.env
# CLIENT_ORIGIN=https://main.d31yx1pzrkrp7o.amplifyapp.com,https://yourdomain.com
pm2 restart opennote-api --update-env
```

Origins must match exactly — scheme included, no trailing slash.

### Adding a custom domain

1. Point the domain at Amplify (Amplify → **Domain management**) or at the EC2 Elastic IP (for the API).
2. For a new API hostname: `sudo certbot --nginx -d api.example.com`, then update `VITE_API_URL` and redeploy.
3. Add the Amplify custom domain to `CLIENT_ORIGIN` and restart pm2.

### Moving to RDS / S3 later

- **RDS:** create a MySQL 8 instance in the same VPC, allow `3306` from the EC2 security group, then set `DB_HOST` to the RDS endpoint and run `npm run db:init` once.
- **S3 uploads:** the DB stores relative `/uploads/...` paths, so only the storage layer in `backend/src/middleware/upload.ts` and the static serving in `backend/src/index.ts` need to change.

---

## Troubleshooting

### Amplify build

| Symptom | Cause | Fix |
| --- | --- | --- |
| `sh: line 1: tsc: command not found` | Amplify ran the root `npm run build`, which compiles the backend without its dependencies | Use the committed `amplify.yml` (builds `frontend/` only), or paste it into Build settings |
| Build log shows `> opennote@1.0.0 build` | Amplify is ignoring the repo build spec | App settings → Build settings → Edit → paste `amplify.yml` |
| `Bad escaped character in JSON at position 34` | Single backslashes pasted into the rewrite **JSON** editor | Use the form editor, or double every backslash (`\\.`) |
| Build succeeds but the site is unchanged | Env var changed without a rebuild, or CDN/browser cache | Redeploy; hard-refresh or add `?cb=1` |
| Rewrite works but assets 404 | A rule matching files with extensions | Use the provided regex, which excludes css/js/images/fonts |

### "Could not reach the server. Is the API running?"

That message comes from `fetch` throwing — it never received an HTTP response. Check, in order:

1. **Is the API up?** `curl https://opennote-abdul.duckdns.org/api/health`
2. **Which URL is the bundle calling?** DevTools → Network → the failing request. Then:
   ```bash
   curl -s https://main.d31yx1pzrkrp7o.amplifyapp.com/login | grep -oE '/assets/[^"]+\.js'
   ```
   and grep that bundle for `/api`. If it still contains `api.yourdomain.com`, the env var was never fixed/redeployed.
3. **Malformed env var:** a value like `https://www.duckdns.org/dhttps://opennote-abdul.duckdns.org/api` produces a CORS error against the DuckDNS website. The value must be exactly `https://opennote-abdul.duckdns.org/api`.
4. **Mixed content:** an `http://` API from an `https://` page is blocked by the browser. The API must have a valid certificate.
5. **Stale bundle:** the old build pointed at the placeholder. Compare the loaded asset hash with the one referenced by the current `index.html`.

### CORS

| Symptom | Cause | Fix |
| --- | --- | --- |
| `No 'Access-Control-Allow-Origin' header` | Origin not in `CLIENT_ORIGIN` | Add it exactly (scheme, host, port) and restart pm2 |
| Works with curl, fails in browser | Browser enforces CORS; curl does not | Check the `Origin` request header and the `ACAO` response header |
| 500 `Not allowed by CORS` in API logs | Unknown origin hit the API | Expected — only listed origins are allowed |

### Bot protection

| Symptom | Cause | Fix |
| --- | --- | --- |
| `400 Please refresh the page and try again` | Form token missing, tampered, or older than 4 hours | Reload the page so a fresh token is fetched, then submit again |
| `400 The form was submitted too quickly` | The form was posted less than 1 second after it loaded | Wait a moment and submit again; real users rarely hit this |
| `400 Could not submit this form` | The hidden `websiteUrl` honeypot was filled (usually an automated client) | Clear autofill/bot tooling and submit the form manually |
| `429 Too many failed sign-in attempts for this account` | Per-account lockout after 10 failed passwords in 15 minutes | Wait 15 minutes, or sign in with the correct password from another account |
| No Turnstile widget appears | Keys are missing, or the frontend cached an old `/api/config` response | Set both `TURNSTILE_*` keys, restart pm2, and hard-refresh the page |
| `400 Please complete the bot check` | The form was submitted before the widget finished, or the token expired | Wait for the widget to show a checkmark, then submit again |
| `400 The bot check could not be verified` | Wrong site/secret pair, a token reused for another action, or an expired token | Confirm the keys belong to the same widget; reload and retry |
| `503 Could not verify the bot check` | The API could not reach `challenges.cloudflare.com` | Check outbound network/DNS, then retry; verification fails closed |
| `429 Too many … attempts` | Per-IP rate limit exceeded | Wait for the period in `Retry-After`, or test from another network |
| Widget works locally but not in production | Production hostname is not listed on the Turnstile widget | Add the Amplify hostname to the widget's hostname list |

### Database

| Symptom | Cause | Fix |
| --- | --- | --- |
| "Database unreachable" on sign-in (local) | MySQL was started by a terminal that closed | Use the systemd user service + `loginctl enable-linger` |
| `ER_ACCESS_DENIED_ERROR` | Wrong credentials or missing `'user'@'127.0.0.1'` | Recreate the user for both `localhost` and `127.0.0.1` |
| `ECONNREFUSED 127.0.0.1:3306` | MariaDB not running | `sudo systemctl status mariadb` |
| API logs `[db] could not connect` but starts | The app logs the error and still listens | Fix `.env`, restart pm2 |

### Email verification

| Symptom | Cause | Fix |
| --- | --- | --- |
| Registration succeeds but no email arrives | `RESEND_API_KEY` missing/invalid, or the key lacks sending access | Check `pm2 logs opennote-api` for `[mail]` lines, fix `.env`, restart with `--update-env` |
| Resend returns `403` / `domain is not verified` | `MAIL_FROM` uses a domain that is not verified in Resend | Verify the domain's DNS records, or use an address on the verified domain |
| Mail rejected / only the Resend account owner receives mail | `MAIL_FROM` uses the shared `onboarding@resend.dev` sandbox sender, or an unverified domain | Verify the domain in Resend and set `MAIL_FROM=CampusNotes <no-reply@campusnotes.app>`, then restart the API |
| Link opens `localhost:5173` | `APP_URL` was not set in production | Set `APP_URL` to the Amplify URL and restart pm2 |
| "This verification link is invalid or has expired" | Link is older than 24 hours, already used, or was replaced by a resend | Request a new link from the login or registration page |
| "Resend verification email" appears to do nothing | 60-second cooldown returns the same success response to prevent account enumeration | Wait a minute and try again |
| Login still returns 403 after verifying | Different account, or the verification request failed | Check `users.email_verified` for that email; reopen the newest link |
| Local development cannot send mail | No Resend key (expected) | Use the `devVerifyUrl` returned by the API or printed in the API log |

### Notifications

| Symptom | Cause | Fix |
| --- | --- | --- |
| **Connect Telegram** returns 503 | `TELEGRAM_BOT_TOKEN` / `TELEGRAM_BOT_USERNAME` missing | Add both to `.env`, restart with `--update-env` |
| Telegram says the link is invalid or expired | Link is older than 15 minutes, already used, or replaced | Generate a new link from Profile; wait out the 60-second cooldown |
| Pressing Start does nothing | Webhook not registered, or `PUBLIC_API_URL` is wrong | Check `getWebhookInfo`; confirm `PUBLIC_API_URL` is the HTTPS API base ending in `/api` |
| Telegram chat already connected | Chat ID is linked to another account | Disconnect it from the other account first |
| Telegram message never arrives | Telegram toggle off, chat disconnected, or bot blocked | Reconnect in Profile, enable the toggle, and send `/start` to the bot |
| Email notification never arrives | Email toggle off, or `MAIL_FROM` not using a verified domain | Enable email in Profile; verify a sending domain and update `MAIL_FROM` |
| `[notify]` log shows failures | Provider rejected the address/message | The publish still succeeds; fix Resend/Telegram configuration and retry with a new post |
| Note/announcement publish is slow | Delivery is backgrounded, but a slow provider can delay logs | Check `[notify]`/`[mail]`/`[telegram]` lines; publishing itself should return immediately |

### Analytics

Start with the [verification checklist](#verify-analytics-end-to-end). The rows below cover the remaining cases.

| Symptom | Cause | Fix |
| --- | --- | --- |
| Event missing from DebugView | Debug mode was off, the event was sent before DebugView opened, or the hit has no debug flag | Load with `?debug_mode=true`, hard-refresh, keep the tab open, then retry. In DevTools → Network → filter `collect`, confirm the body contains `ep.debug_mode=true` |
| `collect` requests have no `ep.debug_mode` | The browser is still running an older bundle, or the page was not loaded with the debug flag | Confirm the asset hash in DevTools → Network matches the latest deploy; close all site tabs, open a fresh `?debug_mode=true` URL, then retry |
| Console still shows an old `index-*.js` hash | Stale cache after a deploy | Close every tab for the site, use a new incognito/guest window, or hard-refresh with `Ctrl+Shift+R` |
| Event shows in Realtime but not DebugView | DebugView only includes hits carrying a debug flag | Load with `?debug_mode=true`; the app then adds `debug_mode: true` to every event |
| No `collect` requests at all | A browser extension, ad blocker, VPN, or network filter is blocking GA | Disable extensions/blockers for the site, try a clean profile, and check that `gtag/js` and `firebaseinstallations.googleapis.com` load |
| DebugView shows another device | The wrong debug device is selected | Pick the device matching the browser you are testing |
| Console says `[analytics] disabled: the Firebase config is missing` | The build has no `VITE_FIREBASE_*` values | Check `frontend/.env.production` or the Amplify environment variables, then rebuild |
| Console says `[analytics] not supported in this browser` | Cookies/storage are blocked, or the page is in a restricted iframe | Disable privacy mode/extensions, or use a normal browser tab |
| `[analytics] Firebase Analytics could not start` | Ad blocker, CSP, or Firebase misconfiguration | Allow `google-analytics.com`/`firebaseinstallations.googleapis.com`, check the console error |
| No events in DebugView or Realtime | Wrong Firebase property, Analytics not enabled, or an ad blocker | Confirm `G-FYBEFG4KBC` under GA4 **Admin → Data streams**, enable Google Analytics in Firebase, and disable blockers |
| Console shows `chrome-extension://…/executors/200.js` and `reading 'M_ID'` on every request | **Urban VPN Proxy** (extension ID `eppiocemhmnlbhjplcgkofciiegomcon`) wraps `fetch`/XHR and its tracker blocking can drop Analytics requests | Disable Urban VPN for the site (or pause its Advanced Protection), or retest in a clean profile/incognito window with extensions off |

> **Known extension conflict:** the `M_ID` error is thrown by Urban VPN Proxy's `executors/200.js`, not by CampusNotes. It does not break the app by itself, but the same extension can block `google-analytics.com` and `firebaseinstallations.googleapis.com`. If DebugView stays empty while that error appears, disable Urban VPN, hard-refresh with `?debug_mode=true`, and confirm the `collect` body contains `ep.debug_mode=true`.

### Uploads and proxying

| Symptom | Cause | Fix |
| --- | --- | --- |
| `413 Request Entity Too Large` | nginx limit | `client_max_body_size 200m;` + reload |
| `502 Bad Gateway` | API not running | `pm2 status` / `pm2 logs` |
| Images broken, API works | `VITE_API_URL` missing `/api` | Fix the env var and redeploy |
| Profile picture rejected with 400 | File is not JPG, PNG, WEBP, GIF or AVIF | Convert it to one of those formats first |
| Profile picture rejected as too large | Image exceeds 8 MB | Resize the picture before uploading |
| Uploads disappear after redeploy | Container/ephemeral disk | This deployment uses EC2 disk, which persists; S3/EFS for multi-instance |
| Slow first response | 1 GB instance + network path | Add swap, consider `t3.small`, or move region closer to users |

### SSH

| Symptom | Cause | Fix |
| --- | --- | --- |
| `Permission denied (publickey)` | Wrong username (`ubuntu` on Amazon Linux) | Use `ec2-user` |
| `Connection timed out` | Security group not allowing your current IP | Update the SSH rule to **My IP** |
| `UNPROTECTED PRIVATE KEY FILE` | Key is world-readable | `chmod 400 key.pem` |
| `Host key verification failed` | IP reused by a new instance | `ssh-keygen -R <ip>` and reconnect |

---

## Security checklist

- [x] `JWT_SECRET` is random (`openssl rand -hex 32`), stored only in `.env`
- [x] `.env` is `chmod 600` and gitignored
- [x] Database listens on `127.0.0.1` only; ports 3306/4000 never exposed
- [x] Security group allows SSH from a single IP, 80/443 from anywhere
- [x] HTTPS enforced with an auto-renewed certificate
- [x] CORS restricted to the Amplify origin
- [x] Passwords hashed with bcrypt
- [x] Email verification tokens are 32 random bytes, stored only as SHA-256 hashes, single-use, and expire after 24 hours
- [x] Login is blocked with **403** until the email address is verified
- [x] Resend responses do not reveal whether an account exists, and resends are rate-limited per account
- [x] `RESEND_API_KEY` lives only in `backend/.env` (never in the frontend bundle or git)
- [x] Telegram bot token and webhook secret live only in `backend/.env`; webhook calls must present the secret header
- [x] Telegram connection codes are single-use, expire after 15 minutes, and are stored only as SHA-256 hashes
- [x] Notifications go only to verified email addresses and to chats the user explicitly connected; both channels can be paused
- [x] New-registration alerts are restricted to verified `superadmin` accounts and respect their channel preferences
- [x] Demo accounts removed from production (superadmin 2026-12-04; remaining seeded accounts and their notes 2026-12-12); demo quick-fill UI removed from the login page
- [x] Matriculation numbers are private: returned only to the account owner and to admins; public note/announcement payloads omit them and `/api/auth/lookup` is admin-only
- [x] Telegram chat IDs are never returned by the API, and one chat can only link to one account
- [x] Uploads validated by MIME type, extension and size
- [x] Signed, time-limited form tokens on registration, login, note writes and announcement writes; tampered or stale tokens are rejected
- [x] Honeypot field on the same forms; filled traps are rejected
- [x] Per-account login lockout: 10 failures in 15 minutes locks the email for 15 minutes, independent of IP
- [x] Cloudflare Turnstile on registration, login, note writes and announcement writes (optional; dormant until both keys are configured)
- [x] Per-IP rate limits on login, registration, verification, profile and content writes; **429** responses include `Retry-After`
- [ ] Replace `launch-wizard-1` with a named security group
- [ ] Add automated backups + EBS snapshots
- [ ] Consider AWS WAF or CloudFront in front of the API

---

## Costs

Approximate, `eu-north-1`, on-demand (prices vary):

| Item | Monthly |
| --- | --- |
| EC2 `t3.micro` | ~$8 (free tier eligible in some accounts) |
| EBS 8 GB gp3 | ~$0.70 |
| Public IPv4 (Elastic IP) | ~$3.60 |
| Amplify Hosting | Free tier: 1000 build min + 15 GB served/month, then usage-based |
| DuckDNS + Let's Encrypt | Free |

A `t3.small` upgrade adds roughly $7/month.

---

## Known limitations and next steps

- **Single instance.** No redundancy; if the instance dies, the API and DB are down. EBS snapshots + a restore runbook are the current mitigation.
- **Uploads on local disk.** Fine for one instance, but not shared and not replicated. Move to S3 (or EFS) before scaling out.
- **No automated backups yet.** Add the cron script and EBS snapshots.
- **1 GB RAM / 8 GB disk.** Swap is enabled, but large PDF uploads and heavy builds will be slow. `t3.small` + 25 GB is the recommended baseline.
- **Email deliverability depends on Resend.** Production now sends from the verified `campusnotes.app` domain, but a new domain has no sending reputation yet, so early verification and notification mail can land in spam — users are told to check that folder.
- **Notifications are best-effort.** Delivery runs after the publish response with no retry queue or outbox; a provider outage or process restart can drop individual messages. Add a durable queue before relying on notifications for critical updates.
- **Telegram requires a bot.** The administrator must create a bot with @BotFather and keep the webhook reachable over public HTTPS. Users without Telegram still receive email.
- **Analytics is best-effort and needs a consent review.** Ad blockers, VPNs (Urban VPN is a known offender), privacy browsers, and network filters can drop GA hits. DebugView only shows hits carrying the per-event `debug_mode` flag, while ordinary traffic still reaches Realtime. A consent banner is not implemented yet.
- **Rate limits and login lockouts are in-memory.** They reset on restart and are not shared between instances; move them to Redis before running more than one API process.
- **The no-key layer is best-effort.** Form tokens, timing checks and honeypots stop naive spam bots, but a determined attacker can fetch a token, wait a second, and post. Turnstile is the stronger option when real abuse appears.
- **Turnstile needs Cloudflare.** If Cloudflare's verification endpoint is unreachable, protected forms fail closed with a 503. The widget also requires JavaScript and a modern browser.
- **No moderation queue.** Notes publish immediately; `notes.status` already supports `published`/`hidden`.
- **Latency.** The instance is in Stockholm; clients in West Africa see 0.2–1 s round trips (occasionally worse on mobile networks). A closer region would help.
- **Certificate/domain.** DuckDNS is a free stopgap; a real domain is recommended for production.

---

## Useful one-liners

```bash
# health
curl -s https://opennote-abdul.duckdns.org/api/health

# tail API logs
ssh opennote 'pm2 logs opennote-api --lines 50 --nostream'

# restart everything
ssh opennote 'pm2 restart opennote-api && sudo systemctl reload nginx'

# DB shell
ssh opennote 'mysql -h 127.0.0.1 -u opennote -p opennote'

# disk + memory
ssh opennote 'df -h /; free -h'

# certificate expiry
ssh opennote 'sudo certbot certificates | grep -E "Domains|Expiry"'
```
