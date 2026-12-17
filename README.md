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
| Backend API | Python 3.12+, Django 5.1, Django REST Framework, JWT auth |
| Database | PostgreSQL 16 |
| Frontend | Next.js 15 (React, TypeScript, Tailwind CSS) |
| AI | Google Gemini API (optional) |
| Deployment | Docker Compose |

Project documents: [design decisions](docs/DECISIONS.md) · [requirements traceability](docs/TRACEABILITY.md) ·
[deployment & backup](docs/DEPLOYMENT.md) · [user manual](docs/USER_MANUAL.md) · [AI evaluation](docs/evaluation/sample-report.md) ·
[screenshots](docs/screenshots)

## Folder layout

```
backend/                 Django project
  config/                settings, URLs
  apps/core/             roles & permissions, audit log, notifications, settings, dashboard, reports, file safety
  apps/accounts/         users, registration/approval, login, QR card
  apps/catalogue/        categories, book titles, copies, search, CSV import
  apps/circulation/      loan rules, checkout/return, renewals, reservations, fines, reminders
  apps/digital/          digital library
  apps/content/          publications and blog
  apps/assistant/        AI book assistant + evaluation command
  tests/                 acceptance tests (SRS §9)
frontend/                Next.js app (src/app = pages, src/components, src/lib)
docs/                    decisions, traceability, deployment, manual, evaluation, screenshots
scripts/                 backup / restore
docker-compose.yml
```

## Run it on your computer (development)

You need **Python 3.12+**, **Node.js 20+** and **PostgreSQL 16**.

### 1. Database

Create a database user and database (once):

```bash
sudo -u postgres psql -c "CREATE USER salms WITH PASSWORD 'salms' CREATEDB;"
```

```bash
sudo -u postgres psql -c "CREATE DATABASE salms OWNER salms;"
```

(On Windows, run the same two SQL commands in pgAdmin or `psql`.)

### 2. Backend

```bash
cd backend
```

```bash
python -m venv .venv
```

```bash
source .venv/bin/activate        # Windows: .venv\Scripts\activate
```

```bash
pip install -r requirements.txt
```

Create `backend/.env`:

```
DJANGO_DEBUG=1
DATABASE_URL=postgres://salms:salms@localhost:5432/salms
# Optional, for the AI assistant:
# GEMINI_API_KEY=your-key
```

```bash
python manage.py migrate
```

```bash
python manage.py seed_demo       # demo users, 30 books, loans, digital files, posts
```

```bash
python manage.py runserver 8000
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

`python manage.py seed_demo --reset` **deletes all data** and re-creates the demo data.

For a real installation without demo data, create the first administrator with:

```bash
python manage.py createsuperuser
```

### Useful commands

| Command | What it does |
|---|---|
| `python manage.py test tests` | runs the 26 acceptance tests (needs the database) |
| `python manage.py run_daily_jobs` | sends due/overdue reminders and expires reservation holds (run daily) |
| `python manage.py evaluate_search --out report.md` | AI assistant evaluation (add `--with-ai` when a Gemini key is set) |
| `npm run build` (frontend) | production build + type check |

## Run with Docker (production-like)

```bash
cp .env.example .env             # then edit every value marked CHANGE
```

```bash
docker compose up -d --build
```

```bash
docker compose exec backend python manage.py createsuperuser
```

Open http://localhost:3000. See [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md) for HTTPS, email, backups and updates.

## AI assistant

Set `GEMINI_API_KEY` (free key from Google AI Studio) to turn on the AI. Without it, or if the AI service is
down, the assistant still works as a smart catalogue search, and the page says so.
How it stays grounded: the backend searches the catalogue first, gives the AI only those records,
and removes any book the AI mentions that was not in that list. Book cards (title, availability, shelf)
always come from the database, never from the AI.
