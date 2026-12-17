# Requirements traceability matrix

Paths are relative to `backend/` unless they start with `frontend/`.
"Test" refers to `backend/tests/test_acceptance.py` (run with `python manage.py test`).

## Functional requirements

| ID | Pri. | Implemented in | Verified by |
|---|---|---|---|
| FR-REG-01 | Must | `apps/accounts/views.py` RegisterView; `frontend/src/app/register` | RegistrationTests |
| FR-REG-02 | Must | `User.Status.PENDING`, `IsApprovedUser` | test_register_pending_cannot_borrow_until_approved |
| FR-REG-03 | Must | `UserViewSet.approve / reject / request_correction`; `frontend/.../admin/registrations` | same |
| FR-REG-04 | Must | `UserViewSet.create`; Admin → Users → Create account | manual |
| FR-REG-05 | Must | `UserViewSet.set_role / deactivate / reactivate` | test_librarian_cannot_assign_roles |
| FR-REG-06 | Must | JWT login/refresh/logout (blacklist), password reset by email, 30-min tokens | test_deactivated_user_cannot_log_in_or_use_token |
| FR-REG-07 | Must | unique `email`, `institutional_id` + serializer checks | test_duplicate_id_and_email_rejected |
| FR-REG-08 | Must | `log_action(...)` on approve/reject/role change | test_register_pending..., test_librarian_cannot_assign_roles |
| FR-USR-01 | Must | `MeView.patch` (phone, department) | manual |
| FR-USR-02 | Must | `MyCardView`; `frontend/.../me/card` | test_qr_scan_opens_member... |
| FR-USR-03 | Must | `LoanViewSet` (own loans); `frontend/.../me/loans` | test_member_sees_only_own_loans |
| FR-USR-04 | Must | `outstanding_fines()`, loan `current_fine` | test_overdue_fine_uses_settings |
| FR-USR-05 | Must | `UserViewSet` list/filter/search/edit/deactivate | RoleControlTests |
| FR-BK-01 | Must | `BookViewSet` create/edit/archive/search | test_create_title_with_copies... |
| FR-BK-02 | Must | `BookTitle.book_id` (BK-xxxxx) | same |
| FR-BK-03 | Must | `BookTitle` fields | same |
| FR-BK-04 | Must | `BookCopy.floor/almirah_no/row_no`, multiple copies | same |
| FR-BK-05 | Must | `BookCopy.copy_id`, `BookCopy.Status` | same |
| FR-BK-06 | Must | `CategoryViewSet` (create/edit/deactivate) | test_audit_has_actor... |
| FR-BK-07 | Must | `BookTitle.categories` (many-to-many) | same |
| FR-BK-08 | Must | `catalogue/services.search_books` | test_create_title_with_copies... |
| FR-BK-09 | Should | `import_books_csv` + template download | manual |
| FR-BK-10 | Must | `find_duplicates` → HTTP 409 with list | test_duplicate_warning |
| FR-CIR-01 | Must | `circulation/services.checkout`; Circulation desk | test_checkout_return_and_borrower_search |
| FR-CIR-02 | Must | `Loan` model fields | same |
| FR-CIR-03 | Must | `return_copy` | same |
| FR-CIR-04 | Must | `LoanViewSet` `q` search by member or book | same |
| FR-CIR-05 | Must | `status` filter incl. overdue | same |
| FR-CIR-06 | Must | `LoanPolicy` per member type | test_checkout_return... (due date) |
| FR-CIR-07 | Should | `renew`, `reserve`, `promote_reservation` | test_reservation_hold_on_return |
| FR-CIR-08 | Should | `send_due_reminders` + `run_daily_jobs` command | manual |
| FR-CIR-09 | Must | status checks in `checkout`; DB constraint one active loan per copy | test_damaged_copy_cannot_be_borrowed... |
| FR-CIR-10 | Should | `LibrarySettings` fine fields, `calculate_fine` | test_overdue_fine_uses_settings |
| FR-QR-01 | Must | `User.assign_library_id` on approval | test_register_pending... |
| FR-QR-02 | Must | `QRToken` (random 256-bit token) | test_qr_scan_opens_member... |
| FR-QR-03 | Must | Card page with print/PDF and PNG download | e2e walkthrough |
| FR-QR-04 | Must | `ScanMemberView` → member summary + eligibility | test_qr_scan_opens_member... |
| FR-QR-05 | Must | Separate checkout step with `confirm: true` | test_checkout_return... (confirm required) |
| FR-QR-06 | Must | `resolve_qr` errors: invalid / revoked / inactive | test_qr_scan_opens_member... |
| FR-QR-07 | Should | `frontend/src/components/ScanInput.tsx` (USB keyboard-wedge + camera via jsQR) | e2e walkthrough |
| FR-DL-01/02 | Must | `DigitalResourceViewSet`, `DigitalResource` | DigitalLibraryTests |
| FR-DL-03 | Must | search/type/category filters | manual |
| FR-DL-04 | Must | `DigitalResource.can_access` | test_access_levels |
| FR-DL-05 | Must | `can_access` flag; external URL hidden when not allowed | test_access_levels |
| FR-DL-06 | Must | files stored outside web root with random names; served only via `/file/` after a check | test_access_levels |
| FR-DL-07 | Must | `disable` / `enable` actions keep metadata | test_bad_upload_rejected_and_disable... |
| FR-DL-08 | Must | `core/files.validate_upload` (type, size, magic bytes, optional ClamAV) | same |
| FR-PUB-01..05 | Must | `PublicationViewSet` workflow | test_publication_hidden_until_approved... |
| FR-PUB-06 | Should | `citation` action (APA + BibTeX), `record_id` URL | same |
| FR-PUB-07 | Must | `submit` requires `rights_confirmed` | same |
| FR-BLOG-01..05 | Must | `BlogPostViewSet` workflow | test_blog_moderation |
| FR-BLOG-06 | Should | search, category, tags, comments (global + per-post switch) | manual |
| FR-AI-01 | Must | `frontend/src/app/assistant` | e2e walkthrough |
| FR-AI-02/03 | Must | `assistant/services.chat` → `retrieve` | AssistantTests |
| FR-AI-04 | Must | `book_card` built from DB | test_ai_cannot_invent_books |
| FR-AI-05 | Must | IDs not in the retrieved set are dropped; separate `general_suggestions` | test_ai_cannot_invent_books |
| FR-AI-06 | Must | each card links to `/catalogue/<id>` | same |
| FR-AI-07 | Must | `AIUnavailable` → fallback to search | test_ai_outage..., test_ai_error_is_graceful |
| FR-AI-08 | Must | `sanitize()`; no name/email/history sent | test_ai_cannot_invent_books (asserts prompt content) |
| FR-AI-09 | Should | `UserPreference` (user can switch off) | manual |
| FR-AI-10 | Should | `AIUsageLog` (no chat text) + Reports page | manual |
| FR-REP-01 | Must | `DashboardView` | e2e walkthrough |
| FR-REP-02 | Must | `ReportView` (circulation, overdue, inventory, categories) | manual |
| FR-REP-03 | Should | CSV export; PDF via browser print | manual |
| FR-REP-04/05 | Must | `AuditLog` + `log_action` everywhere | test_audit_has_actor_action_time_record |

## Non-functional requirements

| ID | How it is met |
|---|---|
| NFR-01 Usability | Responsive Tailwind layout (mobile menu, scrollable tables); 3-step checkout. |
| NFR-02 Performance | Indexed lookups; paginated lists (20/page); search ~10–20 ms on the demo data. |
| NFR-03 Security | Django PBKDF2 password hashing + password strength validators. |
| NFR-04 Authorization | Default `IsAuthenticated`; every view declares a capability; checked on the server. Test: RoleControlTests. |
| NFR-05 Privacy | Members see only their own loans/profile; staff see what their role allows. |
| NFR-06 Reliability | AI failures fall back to search; core features have no AI dependency. |
| NFR-07 Backup | `scripts/backup.sh` / `scripts/restore.sh`; see `docs/DEPLOYMENT.md`. |
| NFR-08 Maintainability | Modular Django apps; all secrets/settings via environment variables (`.env.example`). |
| NFR-09 Accessibility | Labelled inputs, keyboard focus outlines, skip link, `aria-live` updates, colour + text for status. |
| NFR-10 Auditability | `AuditLog` with actor, action, time, record, IP and change details. |
| NFR-11 Scalability | Stateless API (JWT), Docker services can be scaled; AI provider pluggable. |
| NFR-12 File safety | Type/size/content checks, random storage names, permission-checked streaming, `nosniff`. |

## Acceptance criteria (SRS §9)

| Area | Test |
|---|---|
| Registration | `RegistrationTests.test_register_pending_cannot_borrow_until_approved` |
| Role control | `RoleControlTests.test_member_cannot_reach_admin_endpoints_directly` |
| Catalogue | `CatalogueTests.test_create_title_with_copies_category_location_and_search` |
| Borrowing / Return / Borrower search | `CirculationTests.test_checkout_return_and_borrower_search` |
| QR card | `QRTests.test_qr_scan_opens_member_and_revoked_is_rejected` |
| Digital library | `DigitalLibraryTests.test_access_levels` |
| Publication/blog | `ContentModerationTests` |
| AI assistant | `AssistantTests.test_ai_cannot_invent_books` |
| AI outage | `AssistantTests.test_ai_outage_falls_back_to_search` |
| Audit | `AuditTests.test_audit_has_actor_action_time_record` |
