# Design decisions (answers to the SRS §12 supervisor checklist)

The supervisor was not available, so these decisions were made by the development team.
Each one is **configurable** or isolated in one place, so it can be changed if the
supervisor or the library decides differently. Where to change it is listed for each.

| # | Checklist question (SRS §12) | Decision | Where to change |
|---|---|---|---|
| 1 | Are the librarian and administrator separate roles? | **Yes.** Three roles: *Super Administrator*, *Librarian*, *Member*. Guests (not logged in) can browse the public catalogue, public digital resources, publications and blog. | `backend/src/lib/permissions.js` → `ROLE_CAPABILITIES` |
| 2 | Do students, faculty and external members have different borrowing rules? | **Yes.** Member types: Student, Faculty, Researcher, Staff, each with its own rules (table below). External members are not in scope for release 1. | Admin → *Settings & loan rules* |
| 3 | Can one title have several copies, and how are copy IDs formed? | **Yes.** Catalogue record `BK-00045` and copies `CP-00045-01`, `CP-00045-02`, … Each copy has its own floor / almirah / row and status. The copy ID is also the barcode. | `backend/src/modules/catalogue/service.js` |
| 4 | Loan duration, renewals, reservations and fine policy | See the tables below. All values are stored in the database, not in the code. | Admin → *Settings & loan rules* |
| 5 | Copyright / access rules for digital files | Three access levels: **Public** (anyone), **Institution** (any approved member), **Restricted** (only the member types chosen per resource). Staff can disable a resource; its metadata and history are kept. Staff are reminded to upload only material the library has the right to share. | Per resource, in Admin → *Digital library* |
| 6 | Who moderates publications and blog posts, and on what criteria? | **Librarians and Super Administrators** moderate both. Nobody may review their own publication. Suggested criteria: relevance to the institution, originality/plagiarism checked by the reviewer, correct metadata, respectful language. | `content.moderate` capability |
| 7 | Which AI provider? | **Google Gemini** (`gemini-2.5-flash`) through a provider wrapper. Without an API key the assistant falls back to catalogue search, so the system works at zero cost. Any other provider can be added in one class. | `.env` → `AI_PROVIDER`, `GEMINI_API_KEY`; `backend/src/modules/assistant/providers.js` |
| 8 | Research question and evaluation dataset for the AI | **Research question:** *Does catalogue-grounded retrieval (optionally with LLM query expansion) find relevant library books for natural-language study requests better than the standard keyword catalogue search, without inventing books?* **Dataset:** 20 labelled queries in `docs/evaluation/queries.json` (extend to 50+ for the thesis with librarian-judged relevance). **Metrics:** Precision@5, Recall@5, MRR, zero-result rate, and "invented books blocked". | `npm run evaluate-search` (backend) |

## Loan rules (defaults)

| Member type | Max books | Loan period | Renewals | Days per renewal | Max reservations |
|---|---|---|---|---|---|
| Student | 3 | 14 days | 2 | 14 | 3 |
| Faculty | 10 | 30 days | 3 | 30 | 5 |
| Researcher | 5 | 21 days | 2 | 21 | 3 |
| Staff | 5 | 21 days | 2 | 21 | 3 |

## Technology stack

The supervisor asked for **an SQL database** and **JavaScript for the backend**; the frontend was left open.

| Part | Choice | Why |
|---|---|---|
| Backend | Node.js 20+ with Express 5, plain JavaScript (CommonJS) | JavaScript as required; Express is the most widely taught Node framework. |
| Database | PostgreSQL 16 by default; MySQL 8 / MariaDB also supported | Both are SQL. The schema is written once as Knex migrations, so the same code runs on either; the test suite passes on both. |
| Database access | Knex query builder (parameterised SQL, no ORM) | The queries stay close to SQL, which is easy to explain, and parameters prevent SQL injection. |
| Auth | JWT (access + refresh tokens), bcrypt password hashing | Stateless API; refresh tokens are stored so logout can revoke them. |
| Frontend | Next.js 15 (React, TypeScript, Tailwind) | Not specified by the supervisor; it talks to the backend only through the `/api` JSON interface. |
| Tests | Node's built-in test runner + supertest | No extra test framework to learn. |

## Other policies

| Policy | Default |
|---|---|
| Fines | Enabled: **5 BDT per day**, capped at **500 BDT** per loan, no grace days. Fines are paid at the desk; staff mark them *paid* or *waived* (no payment gateway, SRS §8.4). |
| Overdue members | Cannot borrow more books until overdue books are returned (can be switched off). |
| Renewals | Allowed online if the loan is not overdue, the renewal limit is not reached, and nobody else is waiting for the title. |
| Reservations | Only for titles with no copy on the shelf. When a copy is returned it is held for the first person in the queue for **3 days**, then offered to the next. |
| Reminders | In-app + email, **2 days** before the due date and daily while overdue (`npm run daily-jobs`). |
| Registration | Pending users can log in to see their status and correct their details, but cannot borrow, get a card, use the AI assistant, or submit content. |
| Login sessions | Access token 30 minutes, refresh token 24 hours (logout revokes it). |
| Audit log | Visible to Super Administrators only. |
| Uploads | Max 25 MB; PDF, EPUB, DOCX, PPTX, TXT for documents; JPG/PNG/WebP (5 MB) for blog covers. File contents are checked, not just the extension. ClamAV scanning can be switched on. |
| AI privacy | Only the question (with emails, phone numbers and card codes removed), the member's declared subjects (if they allow it) and catalogue records are sent. Chat text is **not stored**; only usage counts and timings are. |
