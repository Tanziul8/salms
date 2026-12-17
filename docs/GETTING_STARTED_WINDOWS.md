# Run SALMS on your Windows computer (beginner guide)

You do this setup once. After that, starting the app takes two commands (see part 4).

## Part 1. Install three programs

Download and install these, clicking **Next** with the normal options:

1. **Node.js (LTS version)**: https://nodejs.org. This runs the JavaScript backend and the website.
2. **PostgreSQL 16 or newer**: https://www.postgresql.org/download/windows/. This is the SQL database.
   - The installer asks for a password for the user `postgres`. **Write it down.**
   - Keep port **5432**.
   - Leave **pgAdmin** ticked. You'll use it in part 2.
3. **Git**: https://git-scm.com/download/win (skip this if you already cloned the project).

Check that Node.js works. Open **Command Prompt** (press the Windows key, type `cmd`, press Enter) and run:

```
node --version
```

It should print a version like `v22...` or newer.

> Use **Command Prompt**, not PowerShell. PowerShell sometimes blocks `npm` with
> "running scripts is disabled on this system".

## Part 2. Create the database (once)

1. Open **pgAdmin**. Click **Servers → PostgreSQL**, and enter the `postgres` password from part 1.
2. Right-click **PostgreSQL** → **Query Tool**.
3. Paste these lines and press **F5** (Run):

```sql
CREATE USER salms WITH PASSWORD 'salms' CREATEDB;
CREATE DATABASE salms OWNER salms;
```

You should see "Query returned successfully". You now have an empty database called `salms`.

## Part 3. Set up the project (once)

### 3a. Get the latest code

In Command Prompt, go to the folder where you cloned the project, for example:

```
cd C:\Users\YourName\salms
```

```
git pull
```

### 3b. Backend (the API)

```
cd backend
```

```
npm install
```

```
copy .env.example .env
```

`.env` holds the settings. The default settings already match the database from part 2, so you don't
need to change anything. (To use the AI assistant later, open it with `notepad .env` and add a Gemini key.)

Create the tables and fill them with demo data:

```
npm run migrate
```

```
npm run seed
```

The last command prints the demo accounts.

### 3c. Frontend (the website)

```
cd ..\frontend
```

```
npm install
```

## Part 4. Start the app (every time)

You need **two** Command Prompt windows, both left open while you use the app.

**Window 1: backend**

```
cd C:\Users\YourName\salms\backend
```

```
npm run dev
```

Wait until it says the server is listening on port 8000.

**Window 2: website**

```
cd C:\Users\YourName\salms\frontend
```

```
npm run dev
```

Then open **http://localhost:3000** in your browser.

Log in with any demo account. The password for all of them is **`Demo@12345`**:

| Email | What you can see |
|---|---|
| admin@demo.edu | everything (super administrator) |
| librarian@demo.edu | librarian panel: circulation desk, catalogue, approvals |
| student@demo.edu | member panel: my loans, my library card, AI assistant |

To stop the app, press **Ctrl + C** in both windows.

## Common problems

| Problem | Fix |
|---|---|
| `'npm' is not recognized` | Close Command Prompt and open a new one after installing Node.js. If it still fails, restart the computer. |
| `password authentication failed for user "salms"` | Part 2 was not run, or the password in `backend\.env` is wrong. |
| `ECONNREFUSED ... 5432` | PostgreSQL is not running: open **Services** in Windows, find *postgresql*, click **Start**. |
| The website shows errors or "Network error" | Window 1 (backend) is not running, or it shows an error. Read the last lines in that window. |
| `Port 3000 is already in use` | The website is already running in another window. Close that one. |
| Want fresh demo data | In `backend`, run `npm run seed -- --reset` (this **deletes everything** and re-creates the demo data). |

## Optional

- **Run the automated tests**: first, in pgAdmin's Query Tool run `CREATE DATABASE salms_test OWNER salms;`.
  Then, in `backend`, run `npm test`. All tests should pass.
- **Turn on the AI assistant**: get a free API key at Google AI Studio, put `GEMINI_API_KEY=your-key` in
  `backend\.env`, and restart window 1. Without a key, the assistant still works as a smart catalogue search.
