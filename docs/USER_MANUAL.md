# SALMS user manual

## For members (students, faculty, researchers, staff)

**Register.** Click *Register*, fill in your name, institutional ID, department, member type, email and
password. Your account is *pending* until a librarian approves it. You can log in to see the status.
If the librarian asks for a correction, a form appears on your *My account* page. Fix the details and resubmit.

**Find a book.** Use *Catalogue*. Search by title, author, ISBN, keyword or category. Each book shows
how many copies are available and where they are (floor, almirah, row).

**Borrow.** Take the book to the desk and show your **library card** (*My account → Library card*).
The librarian scans the QR code and the book's copy ID. You can print the card or download it as an image.

**My loans.** *My account → Loans* shows current loans, due dates, overdue books, fines and your history.
You can **renew** a loan online if it is not overdue and nobody else has reserved the book.
If no copy is available you can **reserve** the book from its catalogue page. You will be notified
when a copy is held for you (the hold lasts 3 days by default).

**Digital library.** Open e-books, notes and papers. Some are open to everyone, some only to members,
and some only to certain member types.

**Publications and blog.** *My account → Publications / Blog posts*: write a draft, upload the file,
confirm you have the right to share it, and submit. A librarian reviews it and may ask for changes.
It becomes public only after approval and publishing.

**AI assistant.** Ask in normal language, e.g. *"easy book to start learning data structures"*.
It only recommends books that the library has, shows whether they are available and where, and links to the
catalogue page. You can turn off the use of your department/interests in *My account → Profile*.

**Notifications.** The bell at the top shows approvals, due-date reminders, holds and review results.

## For librarians

| Task | Where |
|---|---|
| Approve, reject or ask for corrections on registrations | Admin → Registrations |
| Issue a book | Admin → Circulation → *Issue*: scan the member QR → scan or type the copy ID → check the summary → **Confirm checkout** |
| Return a book | Admin → Circulation → *Return*: scan the copy ID, choose its condition (good / damaged / lost). Any fine is shown. |
| Search who has a book / overdue list | Admin → Loans (filter *Overdue*, search by member or book) |
| Mark a fine paid or waived | Admin → Loans (filter *Fines*) → *Mark paid* or *Waive* |
| Add a book and its copies | Admin → Books → *Add book* (duplicate ISBN/title warnings appear). Edit copies and shelf locations on the book's page. |
| Import many books | Admin → Books → *Import CSV* (download the template; try *dry run* first) |
| Categories | Admin → Categories |
| Upload or disable digital resources | Admin → Digital library |
| Review publications and blog posts | Admin → Publications / Blog |
| Reports and CSV export | Admin → Reports |

The desk scanner works like a keyboard. Click the scan box and scan. A laptop or phone camera also works
(the *Camera* button).

If a scan fails, the screen says why: invalid card, revoked card (a new card was issued), or account not
active. A member who has overdue books or has reached their limit is blocked, and the reason is shown.

## For the super administrator

Everything a librarian can do, plus:

- **Users**: create staff accounts, change roles, deactivate/reactivate accounts, reissue a library card (the old QR stops working)
- **Settings & loan rules**: loan limits and periods per member type, renewals, reservations, fines, reminder days, blog comments
- **Audit log**: who did what and when, for approvals, role changes, checkouts, returns, edits, moderation and deletions
