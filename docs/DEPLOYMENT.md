# Deployment and backup guide

## 1. Server requirements

- Linux server (Ubuntu 22.04/24.04 recommended), 2 CPU, 4 GB RAM, 20 GB disk
- Docker Engine and the Docker Compose plugin
- A domain name pointing at the server (for HTTPS)

## 2. First installation

```bash
git clone <your-repo-url> salms
```

```bash
cd salms && cp .env.example .env
```

Edit `.env`:

| Setting | What to put |
|---|---|
| `SECRET_KEY` | a long random string: `node -e "console.log(require('crypto').randomBytes(48).toString('base64url'))"` |
| `POSTGRES_PASSWORD` | a strong password |
| `FRONTEND_URL` | `https://library.example.edu` (used in email links) |
| `EMAIL_MODE=smtp` + `EMAIL_*` | your SMTP server, so password-reset and approval emails are delivered |
| `GEMINI_API_KEY` | optional, turns on the AI assistant |

Start everything and create the first administrator:

```bash
docker compose up -d --build
```

```bash
docker compose exec backend node scripts/create-admin.js admin@your-college.edu "Your Name"
```

Then log in, open **Admin → Settings & loan rules**, and check the fines, loan periods and other policies.

The stack has four services:

| Service | Purpose |
|---|---|
| `db` | PostgreSQL 16, data in the `pgdata` volume |
| `backend` | Node.js / Express API; runs the SQL migrations (`knex migrate:latest`) on every start |
| `scheduler` | runs `scripts/run-daily-jobs.js` once a day (reminders, reservation expiry) |
| `frontend` | Next.js; the only service exposed (port 3000), and it forwards `/api` to the backend |

### Using MySQL instead of PostgreSQL

The backend works with either SQL database; it picks the driver from `DATABASE_URL`
(`postgres://…` or `mysql://…`). To use MySQL 8 / MariaDB, replace the `db` service in
`docker-compose.yml` with a `mysql:8` image and set
`DATABASE_URL: mysql://USER:PASSWORD@db:3306/salms` for `backend` and `scheduler`.
The backup scripts use `pg_dump`; with MySQL use `mysqldump --single-transaction salms` instead.

## 3. HTTPS

Put a reverse proxy in front of port 3000. Example with Caddy (gets certificates automatically):

```
library.example.edu {
    reverse_proxy localhost:3000
}
```

The backend trusts one proxy hop (`TRUST_PROXY=1`, the default), so client IPs in the audit log and rate limits are correct.

## 4. Backups (NFR-07)

`scripts/backup.sh` saves the database **and** the uploaded files into `backups/salms-YYYYmmdd-HHMM.tar.gz`
and keeps the latest 14. Run it every night with cron:

```
30 2 * * * cd /opt/salms && ./scripts/backup.sh >> backups/backup.log 2>&1
```

Copy the `backups/` folder to another machine or cloud storage as well. A backup on the same disk does
not protect against disk failure.

**Restore** (this replaces the current data):

```bash
./scripts/restore.sh backups/salms-20260101-0230.tar.gz
```

Test a restore at least once per semester on a spare machine.

## 5. Updating to a new version

```bash
./scripts/backup.sh
```

```bash
git pull && docker compose up -d --build
```

Migrations run automatically when the backend starts.

## 6. Logs and health

- `docker compose logs -f backend` shows API errors (and emails, if the console email backend is used)
- `GET /api/health/` returns `{"status": "ok"}` when the API and database are working

## 7. Security checklist

- [ ] `DEBUG=0` and a unique `SECRET_KEY` (the backend refuses to start without one)
- [ ] Strong database password; port 5432 is not exposed (it isn't in `docker-compose.yml`)
- [ ] HTTPS in front of the site
- [ ] `.env` is not in Git (it is in `.gitignore`)
- [ ] Demo data is **not** loaded on the real server (`npm run seed` is for demos only)
- [ ] Optional: run a ClamAV container and set `CLAMAV_HOST` to scan uploads
- [ ] Nightly backups copied off the server
