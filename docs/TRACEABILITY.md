# Requirements traceability matrix

Paths are relative to `backend/` unless they start with `frontend/`.
"Test" refers to a test in `backend/test/acceptance.test.js` (run with `npm test` in `backend/`),
named as *Group › test*.

## Functional requirements

| ID | Pri. | Implemented in | Verified by |
|---|---|---|---|
| FR-REG-01 | Must | `src/modules/accounts/routes.js` `POST /auth/register`; `frontend/src/app/register` | Registration › register -> pending cannot borrow -> approved can borrow |
| FR-REG-02 | Must | user status `PENDING`; `requireApproved` guard (`src/lib/auth.js`) | same |
| FR-REG-03 | Must | `POST /users/:id/approve`, `/reject`, `/request-correction`; `frontend/.../admin/registrations` | same |
| FR-REG-04 | Must | `POST /users` (staff create an account); Admin → Users → Create account | manual |
| FR-REG-05 | Must | `/users/:id/set-role`, `/deactivate`, `/reactivate` | Role control › librarian cannot assign roles; super admin can |
| FR-REG-06 | Must | JWT login / refresh (rotated) / logout (revoked, `refresh_tokens` table), password reset by email, 30-min tokens | Registration › deactivated user cannot log in or keep using a token |
| FR-REG-07 | Must | unique `email`, `institutional_id` in the schema + checks in `users.js` | Registration › duplicate student ID and email are rejected |
| FR-REG-08 | Must | `logAction(...)` (`src/lib/audit.js`) on approve / reject / role change | Registration tests; Audit log test |
| FR-USR-01 | Must | `PATCH /me` (phone, department) | manual |
| FR-USR-02 | Must | `GET /me/card`; `frontend/.../me/card` | QR library card › scan opens the member… |
| FR-USR-03 | Must | `GET /loans` (members get their own only); `frontend/.../me/loans` | Circulation › members see only their own loans |
| FR-USR-04 | Must | outstanding fines + loan `current_fine` (`circulation/service.js`) | Circulation › overdue fine uses the library settings |
| FR-USR-05 | Must | `GET /users` list / filter / search; edit; deactivate | Role control tests |
| FR-BK-01 | Must | `catalogue/routes.js` books create / edit / archive / search | Catalogue › create a title with copies, category and location, then search |
| FR-BK-02 | Must | `createBook` assigns `BK-00001` … | same |
| FR-BK-03 | Must | `book_titles` table | same |
| FR-BK-04 | Must | `book_copies.floor / almirah_no / row_no`, many copies per title | same |
| FR-BK-05 | Must | `book_copies.copy_id` (`CP-00001-01`), copy status | same |
| FR-BK-06 | Must | categories create / edit / deactivate | Audit log test |
| FR-BK-07 | Must | `book_title_categories` (many-to-many) | Catalogue › create a title… |
| FR-BK-08 | Must | `searchBooks` (`catalogue/service.js`) | same |
| FR-BK-09 | Should | `importBooksCsv` (dry run + import) and template download | manual |
| FR-BK-10 | Must | `findDuplicates` → HTTP 409 with the list | Catalogue › duplicate warning, then create after confirming |
| FR-CIR-01 | Must | `checkout` (`circulation/service.js`); Circulation desk page | Circulation › checkout needs confirmation; return; borrower search |
| FR-CIR-02 | Must | `loans` table | same |
| FR-CIR-03 | Must | `returnCopy` | same |
| FR-CIR-04 | Must | `GET /loans?q=` by member or book | same |
| FR-CIR-05 | Must | `status` filter incl. overdue | same |
| FR-CIR-06 | Must | `loan_policies` per member type, `policyFor` | same (due date) |
| FR-CIR-07 | Should | `renew`, `reserve`, `promoteReservation` | Circulation › a returned copy is held for the member who reserved it |
| FR-CIR-08 | Should | `sendDueReminders`, `scripts/run-daily-jobs.js` | manual |
| FR-CIR-09 | Must | status checks in `checkout`; unique `loans.active_copy_key` = one active loan per copy | Circulation › damaged copy cannot be borrowed and the loan limit is enforced |
| FR-CIR-10 | Should | fine fields in `library_settings`, `fineCents` | Circulation › overdue fine uses the library settings |
| FR-QR-01 | Must | `assignLibraryId` on approval | Registration test |
| FR-QR-02 | Must | `qr_tokens` (random 256-bit token), `issueQrToken` | QR library card › scan opens the member; a revoked card is rejected |
| FR-QR-03 | Must | Card page with print/PDF and PNG download | e2e walkthrough |
| FR-QR-04 | Must | `POST /circulation/scan-member` → member summary + eligibility | QR test |
| FR-QR-05 | Must | separate checkout step with `confirm: true` | Circulation › checkout needs confirmation… |
| FR-QR-06 | Must | `resolveQr` errors: invalid / revoked / inactive | QR tests |
| FR-QR-07 | Should | `frontend/src/components/ScanInput.tsx` (USB keyboard-wedge + camera via jsQR) | e2e walkthrough |
| FR-DL-01/02 | Must | `src/modules/digital/routes.js`, `digital_resources` table | Digital library tests |
| FR-DL-03 | Must | search / type / category filters | manual |
| FR-DL-04 | Must | `canAccess` | Digital library › access levels: public, institution, restricted |
| FR-DL-05 | Must | `can_access` flag; external URL hidden when not allowed | same |
| FR-DL-06 | Must | files stored outside the web root with random names; served only via `/file` after a check (`src/lib/files.js`) | same |
| FR-DL-07 | Must | `disable` / `enable` keep the record | Digital library › bad uploads are rejected; disabling keeps the record |
| FR-DL-08 | Must | `validateUpload` (type, size, magic bytes, optional ClamAV) | same |
| FR-PUB-01..05 | Must | `src/modules/content/routes.js` publication workflow | Publications and blog moderation › a publication is hidden until approved AND published |
| FR-PUB-06 | Should | `citation` (APA + BibTeX), `record_id` URL | same |
| FR-PUB-07 | Must | submit requires `rights_confirmed` | same |
| FR-BLOG-01..05 | Must | blog workflow in `content/routes.js` | Publications and blog moderation › blog posts need moderation… |
| FR-BLOG-06 | Should | search, category, tags, comments (global + per-post switch) | manual |
| FR-AI-01 | Must | `frontend/src/app/assistant` | e2e walkthrough |
| FR-AI-02/03 | Must | `assistant/service.js` `chat` → `retrieve` | AI assistant tests |
| FR-AI-04 | Must | `bookCard` built from the database | AI assistant › the AI cannot invent books… |
| FR-AI-05 | Must | IDs not in the retrieved set are dropped; separate `general_suggestions` | same |
| FR-AI-06 | Must | each card links to `/catalogue/<id>` | same |
| FR-AI-07 | Must | `AIUnavailable` → fallback to search | AI assistant › AI outage falls back…; an AI error is handled gracefully |
| FR-AI-08 | Must | `sanitize()`; no name / email / history sent | the AI cannot invent books… (checks the prompt) |
| FR-AI-09 | Should | `user_preferences` (user can switch it off) | manual |
| FR-AI-10 | Should | `ai_usage_logs` (no chat text) + Reports page | manual |
| FR-REP-01 | Must | `GET /dashboard` (`core/routes.js`) | e2e walkthrough |
| FR-REP-02 | Must | `GET /reports/:kind` (circulation, overdue, inventory, categories) | manual |
| FR-REP-03 | Should | CSV export (`?export=csv`); PDF via browser print | manual |
| FR-REP-04/05 | Must | `audit_logs` + `logAction` everywhere | Audit log › entries record actor, action, time and record… |

## Non-functional requirements

| ID | How it is met |
|---|---|
| NFR-01 Usability | Responsive Tailwind layout (mobile menu, scrollable tables); 3-step checkout. |
| NFR-02 Performance | Indexed lookups; paginated lists (20/page); search ~10–20 ms on the demo data. |
| NFR-03 Security | bcrypt password hashing + strength rules (`src/lib/passwords.js`); helmet security headers; rate limits on login and AI (test: `test/throttle.test.js`). |
| NFR-04 Authorization | Every route declares `requireAuth` / `requireApproved` / `requireCap(...)`, checked on the server. Test: Role control tests. |
| NFR-05 Privacy | Members see only their own loans/profile; staff see what their role allows. |
| NFR-06 Reliability | AI failures fall back to search; core features have no AI dependency. |
| NFR-07 Backup | `scripts/backup.sh` / `scripts/restore.sh`; see `docs/DEPLOYMENT.md`. |
| NFR-08 Maintainability | One module per feature area (`src/modules/*`); SQL schema in versioned migrations (`db/migrations`); all secrets/settings via environment variables (`.env.example`). |
| NFR-09 Accessibility | Labelled inputs, keyboard focus outlines, skip link, `aria-live` updates, colour + text for status. |
| NFR-10 Auditability | `audit_logs` with actor, action, time, record, IP and change details. |
| NFR-11 Scalability | Stateless API (JWT), Docker services can be scaled; AI provider pluggable; runs on PostgreSQL or MySQL. |
| NFR-12 File safety | Type/size/content checks, random storage names, permission-checked streaming, `nosniff`. |

## Acceptance criteria (SRS §9)

| Area | Test (group › test) |
|---|---|
| Registration | Registration › register -> pending cannot borrow -> approved can borrow |
| Role control | Role control › member cannot reach admin endpoints directly |
| Catalogue | Catalogue › create a title with copies, category and location, then search |
| Borrowing / Return / Borrower search | Circulation › checkout needs confirmation; return; borrower search |
| QR card | QR library card › scan opens the member; a revoked card is rejected |
| Digital library | Digital library › access levels: public, institution, restricted |
| Publication/blog | Publications and blog moderation (2 tests) |
| AI assistant | AI assistant › the AI cannot invent books, and personal data is not sent |
| AI outage | AI assistant › AI outage falls back to plain search; core features still work |
| Audit | Audit log › entries record actor, action, time and record; only super admins can read them |
