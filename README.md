# SALMS — Smart Academic Library Management System

A web application for an academic library, built from the SRS v1.0. It has a public site, a
**member panel** and an **admin/librarian panel**:

- Registration with librarian approval, roles and permissions, profile corrections
- Book catalogue: titles with several physical copies, each with floor / almirah / row
- Borrowing and returns, loan rules per member type, overdue tracking, fines, renewals, reservations
- Digital library card with a QR code, and scan-to-checkout at the desk (USB scanner or camera)
- Digital library (PDF/EPUB/…) with Public / Institution / Restricted access and protected downloads
- Publications repository and blog, both with a moderation workflow
- AI book assistant that only recommends books that exist in the catalogue (Gemini, with search-only fallback)
- Admin dashboard, reports with CSV export, and a full audit log

| Part | Technology |
|---|---|
| Backend API | **JavaScript** (Node.js 20+, Express 5), JWT auth |
| Database | **SQL**: PostgreSQL 16 (default) or MySQL 8 / MariaDB, through the Knex query builder and migrations |
| Frontend | Next.js 15 (React, TypeScript, Tailwind CSS) |
| AI | Google Gemini API (optional) |
| Deployment | Docker Compose |

Project documents: [design decisions](docs/DECISIONS.md) · [requirements traceability](docs/TRACEABILITY.md) ·
[deployment & backup](docs/DEPLOYMENT.md) · [user manual](docs/USER_MANUAL.md) · [AI evaluation](docs/evaluation/sample-report.md) ·
[screenshots](docs/screenshots)

## Folder layout

```
backend/                 Node.js + Express API (plain JavaScript)
  db/migrations/         SQL schema (Knex migrations: every table, key and index)
  src/app.js             Express app: security headers, auth, rate limits, routers, error handler
  src/lib/               config helpers: permissions, audit log, validation, files, mail, time, pagination
  src/modules/accounts/  users, registration/approval, login, QR card
  src/modules/catalogue/ categories, book titles, copies, search, CSV import
  src/modules/circulation/ loan rules, checkout/return, renewals, reservations, fines, reminders
  src/modules/digital/   digital library
  src/modules/content/   publications and blog
  src/modules/assistant/ AI book assistant
  src/modules/core/      notifications, settings, dashboard, reports, audit log
  scripts/               seed demo data, create admin, daily jobs, AI evaluation
  test/                  acceptance tests (SRS §9)
frontend/                Next.js app (src/app = pages, src/components, src/lib)
docs/                    decisions, traceability, deployment, manual, evaluation, screenshots
scripts/                 backup / restore
docker-compose.yml
```

## Run it on your computer (development)

**New to this? On Windows, follow the step-by-step [beginner guide](docs/GETTING_STARTED_WINDOWS.md).**

You need **Node.js 20+** and an SQL database: **PostgreSQL 16** (recommended) or **MySQL 8 / MariaDB**.

### 1. Database

Create a database user and database (once). PostgreSQL:

```bash
sudo -u postgres psql -c "CREATE USER salms WITH PASSWORD 'salms' CREATEDB;"
```

```bash
sudo -u postgres psql -c "CREATE DATABASE salms OWNER salms;"
```

Or MySQL / MariaDB (for example in XAMPP or MySQL Workbench):

```sql
CREATE DATABASE salms CHARACTER SET utf8mb4;
CREATE USER 'salms'@'localhost' IDENTIFIED BY 'salms';
GRANT ALL ON salms.* TO 'salms'@'localhost';
```

### 2. Backend

```bash
cd backend
```

```bash
npm install
```

Create `backend/.env` (copy `backend/.env.example`):

```
DEBUG=1
DATABASE_URL=postgres://salms:salms@localhost:5432/salms
# MySQL instead:  DATABASE_URL=mysql://salms:salms@localhost:3306/salms
# Optional, for the AI assistant:
# GEMINI_API_KEY=your-key
```

```bash
npm run migrate                  # creates all tables
```

```bash
npm run seed                     # demo users, 30 books, loans, digital files, posts
```

```bash
npm run dev                      # API on http://localhost:8000 (restarts when you edit code)
```

### 3. Frontend (in a second terminal)

```bash
cd frontend
```

```bash
npm install
```

```bash
npm run dev
```

Open http://localhost:3000. The frontend forwards every `/api/...` request to the backend at
`http://127.0.0.1:8000` (change it with the `BACKEND_URL` environment variable).

### Demo accounts

All use the password **`Demo@12345`**.

| Email | Role | Notes |
|---|---|---|
| admin@demo.edu | Super Administrator | everything, incl. roles, settings, audit log |
| librarian@demo.edu | Librarian | circulation, catalogue, approvals, moderation |
| student@demo.edu | Member (Student) | has an overdue book and a fine |
| rafi@demo.edu | Member (Student) | |
| faculty@demo.edu | Member (Faculty) | |
| pending@demo.edu | Pending registration | waiting for approval |
| newstudent@demo.edu | Pending registration | waiting for approval |

`npm run seed -- --reset` (in `backend/`) **deletes all data** and re-creates the demo data.

For a real installation without demo data, create the first administrator with:

```bash
npm run create-admin -- admin@your-college.edu "Your Name"
```

It asks for the password (or reads it from the `ADMIN_PASSWORD` environment variable).

### Useful commands

| Command | What it does |
|---|---|
| `npm test` (backend) | runs the 25 acceptance tests in a separate `salms_test` database (set `TEST_DATABASE_URL` to change it; works with PostgreSQL or MySQL) |
| `npm run daily-jobs` (backend) | sends due/overdue reminders and expires reservation holds (run daily) |
| `npm run evaluate-search -- ../docs/evaluation/queries.json --out report.md` (backend) | AI assistant evaluation (add `--with-ai` when a Gemini key is set) |
| `npm run build` (frontend) | production build + type check |

## Run with Docker (production-like)

```bash
cp .env.example .env             # then edit every value marked CHANGE
```

```bash
docker compose up -d --build
```

```bash
docker compose exec backend node scripts/create-admin.js admin@your-college.edu "Your Name"
```

Open http://localhost:3000. See [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md) for HTTPS, email, backups and updates.

## AI assistant

Set `GEMINI_API_KEY` (free key from Google AI Studio) to turn on the AI. Without it, or if the AI service is
down, the assistant still works as a smart catalogue search, and the page says so.
How it stays grounded: the backend searches the catalogue first, gives the AI only those records,
and removes any book the AI mentions that was not in that list. Book cards (title, availability, shelf)
always come from the database, never from the AI.
