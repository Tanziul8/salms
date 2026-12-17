"""Acceptance tests mapped to SRS section 9. Run: python manage.py test"""
from datetime import timedelta
from unittest import mock

from django.core.cache import cache
from django.core.files.uploadedfile import SimpleUploadedFile
from django.test import TestCase, override_settings
from django.utils import timezone
from rest_framework.test import APIClient

from apps.accounts.models import QRToken, User
from apps.assistant.providers import AIUnavailable
from apps.catalogue.models import BookCopy, BookTitle, Category
from apps.circulation.models import Loan
from apps.core.models import AuditLog, LibrarySettings
from apps.digital.models import DigitalResource

PW = "Str0ng!Passw0rd"
PDF = b"%PDF-1.4\n%%EOF\n"


class Base(TestCase):
    def setUp(self):
        cache.clear()
        if not getattr(self, "keep_throttle", False):
            patcher = mock.patch("rest_framework.throttling.ScopedRateThrottle.allow_request", return_value=True)
            patcher.start()
            self.addCleanup(patcher.stop)
        self.c = APIClient()
        self.admin = self.make("admin@t.edu", "A-1", role="SUPER_ADMIN", member_type="STAFF")
        self.lib = self.make("lib@t.edu", "L-1", role="LIBRARIAN", member_type="STAFF")
        self.member = self.make("m@t.edu", "S-1")
        self.cat = Category.objects.create(name="Electronics")

    def make(self, email, iid, role="MEMBER", status="ACTIVE", member_type="STUDENT"):
        u = User.objects.create_user(email, PW, full_name=email.split("@")[0].title(), institutional_id=iid, role=role, status=status, member_type=member_type, department="EEE")
        if status == "ACTIVE":
            u.assign_library_id()
        return u

    def login(self, user):
        r = self.c.post("/api/auth/login/", {"email": user.email, "password": PW}, format="json")
        self.assertEqual(r.status_code, 200, r.content)
        self.c.credentials(HTTP_AUTHORIZATION="Bearer " + r.data["access"])
        return r

    def logout(self):
        self.c.credentials()

    def book(self, title="Electronic Devices", copies=2, **kw):
        b = BookTitle.objects.create(title=title, authors=kw.pop("authors", "Boylestad"), keywords=kw.pop("keywords", "diodes transistors electronics"), **kw)
        b.categories.add(self.cat)
        for _ in range(copies):
            BookCopy.objects.create(book=b, floor="1", almirah_no="A3", row_no="2")
        return b


class RegistrationTests(Base):
    def test_register_pending_cannot_borrow_until_approved(self):
        r = self.c.post("/api/auth/register/", {"email": "new@t.edu", "full_name": "New", "institutional_id": "s-99", "department": "EEE", "password": PW}, format="json")
        self.assertEqual(r.status_code, 201, r.content)
        new = User.objects.get(email="new@t.edu")
        self.assertEqual(new.status, "PENDING")
        self.assertIsNone(new.library_id)
        b = self.book()
        self.login(self.lib)
        r = self.c.post("/api/circulation/checkout/", {"member_id": new.pk, "copy_id": b.copies.first().copy_id, "confirm": True}, format="json")
        self.assertEqual(r.status_code, 400)
        self.assertIn("Pending", str(r.data))
        # Approve -> library ID + audit entry
        r = self.c.post(f"/api/users/{new.pk}/approve/")
        self.assertEqual(r.status_code, 200)
        new.refresh_from_db()
        self.assertTrue(new.library_id.startswith("LIB-"))
        self.assertTrue(AuditLog.objects.filter(action="user.approved", entity_id=str(new.pk), actor=self.lib).exists())
        r = self.c.post("/api/circulation/checkout/", {"member_id": new.pk, "copy_id": b.copies.first().copy_id, "confirm": True}, format="json")
        self.assertEqual(r.status_code, 201, r.content)

    def test_duplicate_id_and_email_rejected(self):
        r = self.c.post("/api/auth/register/", {"email": "M@t.edu", "full_name": "X", "institutional_id": "s-1", "department": "EEE", "password": PW}, format="json")
        self.assertEqual(r.status_code, 400)
        self.assertIn("email", r.data)
        self.assertIn("institutional_id", r.data)

    def test_deactivated_user_cannot_log_in_or_use_token(self):
        self.login(self.member)
        self.member.status = "DEACTIVATED"
        self.member.save()
        self.assertEqual(self.c.get("/api/me/").status_code, 401)
        self.logout()
        r = self.c.post("/api/auth/login/", {"email": self.member.email, "password": PW}, format="json")
        self.assertEqual(r.status_code, 400)


class RoleControlTests(Base):
    def test_member_cannot_reach_admin_endpoints_directly(self):
        self.login(self.member)
        for url in ["/api/users/", "/api/dashboard/", "/api/audit-logs/", "/api/reports/inventory/", "/api/copies/", "/api/loan-policies/"]:
            self.assertEqual(self.c.get(url).status_code, 403, url)
        self.assertEqual(self.c.post("/api/books/", {"title": "x", "authors": "y"}, format="json").status_code, 403)
        self.assertEqual(self.c.post(f"/api/users/{self.member.pk}/approve/").status_code, 403)

    def test_guest_gets_401_on_protected(self):
        self.assertEqual(self.c.get("/api/users/").status_code, 401)
        self.assertEqual(self.c.get("/api/books/").status_code, 200)  # public catalogue

    def test_librarian_cannot_assign_roles(self):
        self.login(self.lib)
        r = self.c.post(f"/api/users/{self.member.pk}/set-role/", {"role": "SUPER_ADMIN"}, format="json")
        self.assertEqual(r.status_code, 403)
        self.login(self.admin)
        r = self.c.post(f"/api/users/{self.member.pk}/set-role/", {"role": "LIBRARIAN"}, format="json")
        self.assertEqual(r.status_code, 200)
        self.assertTrue(AuditLog.objects.filter(action="user.role_changed").exists())


class CatalogueTests(Base):
    def test_create_title_with_copies_category_location_and_search(self):
        self.login(self.lib)
        r = self.c.post("/api/books/", {
            "title": "Signals and Systems", "authors": "Oppenheim", "edition": "2nd", "isbn": "978-0-13-814757-0",
            "category_ids": [self.cat.pk],
            "initial_copies": [{"floor": "2", "almirah_no": "B1", "row_no": "4"}, {"floor": "2", "almirah_no": "B1", "row_no": "5"}],
        }, format="json")
        self.assertEqual(r.status_code, 201, r.content)
        self.assertEqual(r.data["book_id"][:3], "BK-")
        self.assertEqual(len(r.data["copies"]), 2)
        self.assertNotEqual(r.data["copies"][0]["copy_id"], r.data["copies"][1]["copy_id"])
        self.logout()
        r = self.c.get("/api/books/", {"q": "signals", "category": self.cat.pk, "availability": "available"})
        self.assertEqual(r.data["count"], 1)
        self.assertEqual(r.data["results"][0]["available_copies"], 2)
        self.assertEqual(self.c.get("/api/books/", {"isbn": "9780138147570"}).data["count"], 1)

    def test_duplicate_warning(self):
        self.book(isbn="9780132622264")
        self.login(self.lib)
        r = self.c.post("/api/books/", {"title": "Other", "authors": "Someone", "isbn": "978-0132622264"}, format="json")
        self.assertEqual(r.status_code, 409)
        r = self.c.post("/api/books/", {"title": "Other", "authors": "Someone", "isbn": "978-0132622264", "confirm_duplicate": True}, format="json")
        self.assertEqual(r.status_code, 201)


class CirculationTests(Base):
    def test_checkout_return_and_borrower_search(self):
        b = self.book(copies=1)
        copy = b.copies.first()
        self.login(self.lib)
        r = self.c.post("/api/circulation/checkout/", {"member_id": self.member.pk, "copy_id": copy.copy_id}, format="json")
        self.assertEqual(r.status_code, 400)  # confirmation step required
        r = self.c.post("/api/circulation/checkout/", {"member_id": self.member.pk, "copy_id": copy.copy_id, "confirm": True}, format="json")
        self.assertEqual(r.status_code, 201, r.content)
        self.assertEqual(r.data["due_date"], str(timezone.localdate() + timedelta(days=14)))
        copy.refresh_from_db()
        self.assertEqual(copy.status, "BORROWED")
        # second checkout of same copy is refused
        other = self.make("o@t.edu", "S-2")
        r = self.c.post("/api/circulation/checkout/", {"member_id": other.pk, "copy_id": copy.copy_id, "confirm": True}, format="json")
        self.assertEqual(r.status_code, 400)
        # borrower search by member and by title
        self.assertEqual(self.c.get("/api/loans/", {"q": self.member.library_id}).data["count"], 1)
        self.assertEqual(self.c.get("/api/loans/", {"q": "Electronic"}).data["count"], 1)
        # return
        r = self.c.post("/api/circulation/return/", {"copy_id": copy.copy_id}, format="json")
        self.assertEqual(r.status_code, 200)
        self.assertEqual(r.data["status"], "RETURNED")
        copy.refresh_from_db()
        self.assertEqual(copy.status, "AVAILABLE")
        self.assertTrue(AuditLog.objects.filter(action="loan.checkout").exists())
        self.assertTrue(AuditLog.objects.filter(action="loan.return").exists())
        self.assertEqual(self.c.get("/api/loans/", {"status": "RETURNED"}).data["count"], 1)

    def test_damaged_copy_cannot_be_borrowed_and_limit_enforced(self):
        b = self.book(copies=5)
        damaged = b.copies.first()
        damaged.status = "DAMAGED"
        damaged.save()
        self.login(self.lib)
        r = self.c.post("/api/circulation/checkout/", {"member_id": self.member.pk, "copy_id": damaged.copy_id, "confirm": True}, format="json")
        self.assertEqual(r.status_code, 400)
        for cp in b.copies.filter(status="AVAILABLE")[:3]:
            self.assertEqual(self.c.post("/api/circulation/checkout/", {"member_id": self.member.pk, "copy_id": cp.copy_id, "confirm": True}, format="json").status_code, 201)
        last = b.copies.filter(status="AVAILABLE").first()
        r = self.c.post("/api/circulation/checkout/", {"member_id": self.member.pk, "copy_id": last.copy_id, "confirm": True}, format="json")
        self.assertEqual(r.status_code, 400)
        self.assertIn("limit", str(r.data))

    def test_overdue_fine_uses_settings(self):
        b = self.book(copies=1)
        copy = b.copies.first()
        Loan.objects.create(copy=copy, user=self.member, processed_by=self.lib, due_date=timezone.localdate() - timedelta(days=4))
        copy.status = "BORROWED"
        copy.save()
        s = LibrarySettings.load()
        s.fine_per_day = 7
        s.save()
        self.login(self.lib)
        r = self.c.post("/api/circulation/return/", {"copy_id": copy.copy_id}, format="json")
        self.assertEqual(r.data["fine_amount"], "28.00")

    def test_reservation_hold_on_return(self):
        b = self.book(copies=1)
        copy = b.copies.first()
        other = self.make("o@t.edu", "S-2")
        self.login(self.lib)
        self.c.post("/api/circulation/checkout/", {"member_id": self.member.pk, "copy_id": copy.copy_id, "confirm": True}, format="json")
        self.login(other)
        self.assertEqual(self.c.post("/api/reservations/", {"book": b.pk}, format="json").status_code, 201)
        self.login(self.lib)
        r = self.c.post("/api/circulation/return/", {"copy_id": copy.copy_id}, format="json")
        self.assertIn("O", r.data["held_for"])
        # the hold blocks other members but not the reserver
        r = self.c.post("/api/circulation/checkout/", {"member_id": self.member.pk, "copy_id": copy.copy_id, "confirm": True}, format="json")
        self.assertEqual(r.status_code, 400)
        r = self.c.post("/api/circulation/checkout/", {"member_id": other.pk, "copy_id": copy.copy_id, "confirm": True}, format="json")
        self.assertEqual(r.status_code, 201)

    def test_member_sees_only_own_loans(self):
        b = self.book(copies=2)
        other = self.make("o@t.edu", "S-2")
        self.login(self.lib)
        for u, cp in zip([self.member, other], b.copies.all()):
            self.c.post("/api/circulation/checkout/", {"member_id": u.pk, "copy_id": cp.copy_id, "confirm": True}, format="json")
        self.login(self.member)
        r = self.c.get("/api/loans/")
        self.assertEqual(r.data["count"], 1)
        other_loan = Loan.objects.get(user=other)
        self.assertEqual(self.c.get(f"/api/loans/{other_loan.pk}/").status_code, 404)


class QRTests(Base):
    def test_qr_scan_opens_member_and_revoked_is_rejected(self):
        self.login(self.member)
        card = self.c.get("/api/me/card/")
        self.assertEqual(card.status_code, 200)
        self.assertTrue(card.data["qr_image"].startswith("data:image/png;base64,"))
        token = QRToken.objects.get(user=self.member, revoked_at__isnull=True)
        self.assertNotIn(self.member.library_id, token.token)  # random, not the ID
        self.login(self.lib)
        r = self.c.post("/api/circulation/scan-member/", {"code": token.qr_payload}, format="json")
        self.assertEqual(r.status_code, 200)
        self.assertEqual(r.data["member"]["library_id"], self.member.library_id)
        self.assertFalse(Loan.objects.exists())  # scanning alone creates no loan
        self.c.post(f"/api/users/{self.member.pk}/reissue-card/", {"reason": "Lost"}, format="json")
        r = self.c.post("/api/circulation/scan-member/", {"code": token.qr_payload}, format="json")
        self.assertEqual(r.status_code, 400)
        self.assertEqual(r.data["code"], "qr_revoked")
        r = self.c.post("/api/circulation/scan-member/", {"code": "SALMS:garbage-token-value-that-is-long-enough"}, format="json")
        self.assertEqual(r.data["code"], "qr_invalid")

    def test_pending_member_has_no_card(self):
        p = self.make("p@t.edu", "S-9", status="PENDING")
        self.login(p)
        self.assertEqual(self.c.get("/api/me/card/").status_code, 403)


class DigitalLibraryTests(Base):
    def make_res(self, access, allowed=None):
        self.login(self.lib)
        r = self.c.post("/api/digital/", {
            "title": f"{access} doc", "authors": "X", "resource_type": "EBOOK", "access_level": access,
            "allowed_member_types": '["FACULTY"]' if allowed else "[]", "file": SimpleUploadedFile("a.pdf", PDF, "application/pdf"),
        }, format="multipart")
        self.assertEqual(r.status_code, 201, r.content)
        self.assertNotIn("private_media", str(r.data))
        return r.data["id"]

    def test_access_levels(self):
        public, inst, restricted = self.make_res("PUBLIC"), self.make_res("INSTITUTION"), self.make_res("RESTRICTED", True)
        self.logout()
        self.assertEqual(self.c.get(f"/api/digital/{public}/file/").status_code, 200)
        self.assertEqual(self.c.get(f"/api/digital/{inst}/file/").status_code, 401)
        self.login(self.member)
        self.assertEqual(self.c.get(f"/api/digital/{inst}/file/").status_code, 200)
        self.assertEqual(self.c.get(f"/api/digital/{restricted}/file/").status_code, 403)
        fac = self.make("f@t.edu", "F-1", member_type="FACULTY")
        self.login(fac)
        self.assertEqual(self.c.get(f"/api/digital/{restricted}/file/").status_code, 200)

    def test_bad_upload_rejected_and_disable_keeps_metadata(self):
        self.login(self.lib)
        r = self.c.post("/api/digital/", {"title": "x", "authors": "y", "file": SimpleUploadedFile("evil.pdf", b"MZ\x90\x00", "application/pdf")}, format="multipart")
        self.assertEqual(r.status_code, 400)
        r = self.c.post("/api/digital/", {"title": "x", "authors": "y", "file": SimpleUploadedFile("run.exe", b"MZ", "application/octet-stream")}, format="multipart")
        self.assertEqual(r.status_code, 400)
        rid = self.make_res("PUBLIC")
        self.c.post(f"/api/digital/{rid}/disable/", {"reason": "copyright"}, format="json")
        self.assertTrue(DigitalResource.objects.filter(pk=rid).exists())
        self.logout()
        self.assertEqual(self.c.get(f"/api/digital/{rid}/file/").status_code, 401)


class ContentModerationTests(Base):
    def test_publication_hidden_until_approved_and_published(self):
        self.login(self.member)
        r = self.c.post("/api/publications/", {"title": "My Paper", "authors": "M", "abstract": "abc", "keywords": "k", "external_link": "https://example.org/x"}, format="json")
        pid = r.data["id"]
        self.assertEqual(self.c.post(f"/api/publications/{pid}/submit/", {}, format="json").status_code, 400)  # rights not confirmed
        self.assertEqual(self.c.post(f"/api/publications/{pid}/submit/", {"rights_confirmed": True}, format="json").data["status"], "SUBMITTED")
        self.assertEqual(self.c.post(f"/api/publications/{pid}/approve/").status_code, 403)  # member can't review
        self.logout()
        self.assertEqual(self.c.get("/api/publications/").data["count"], 0)
        self.login(self.lib)
        self.c.post(f"/api/publications/{pid}/approve/", {"message": "Good"}, format="json")
        self.logout()
        self.assertEqual(self.c.get("/api/publications/").data["count"], 0)  # approved but not yet published
        self.login(self.lib)
        r = self.c.post(f"/api/publications/{pid}/publish/")
        self.assertTrue(r.data["record_id"].startswith("PUB-"))
        self.logout()
        self.assertEqual(self.c.get("/api/publications/").data["count"], 1)
        self.assertIn("bibtex", self.c.get(f"/api/publications/{r.data['record_id']}/citation/").data)

    def test_blog_moderation(self):
        self.login(self.member)
        pid = self.c.post("/api/blog/", {"title": "Hello", "body": "Text", "category": "STORY"}, format="json").data["id"]
        self.c.post(f"/api/blog/{pid}/submit/")
        other = self.make("o@t.edu", "S-2")
        self.login(other)
        self.assertEqual(self.c.patch(f"/api/blog/{pid}/", {"title": "Hacked"}, format="json").status_code, 404)
        self.logout()
        self.assertEqual(self.c.get("/api/blog/").data["count"], 0)
        self.login(self.lib)
        self.c.post(f"/api/blog/{pid}/publish/")
        self.logout()
        r = self.c.get("/api/blog/")
        self.assertEqual(r.data["count"], 1)
        self.assertEqual(r.data["results"][0]["author_name"], "M")
        self.assertIsNotNone(r.data["results"][0]["published_at"])


class AssistantTests(Base):
    def setUp(self):
        super().setUp()
        self.e = self.book("Electronic Devices and Circuit Theory", keywords="diodes transistors introductory electronics")
        self.book("Pride and Prejudice", authors="Jane Austen", keywords="novel classic")

    @override_settings(GEMINI_API_KEY="")
    def test_ai_outage_falls_back_to_search(self):
        self.login(self.member)
        r = self.c.post("/api/assistant/chat/", {"message": "I have an electronics exam tomorrow, suggest introductory books"}, format="json")
        self.assertEqual(r.status_code, 200)
        self.assertFalse(r.data["ai_used"])
        self.assertEqual(r.data["recommendations"][0]["book_id"], self.e.book_id)
        self.assertIn("Floor 1", r.data["recommendations"][0]["location"])
        # core features still work
        self.assertEqual(self.c.get("/api/books/", {"q": "diodes"}).data["count"], 1)

    @override_settings(GEMINI_API_KEY="test-key")
    def test_ai_cannot_invent_books(self):
        calls = []

        def fake(self_, system, prompt):
            calls.append(prompt)
            if system.startswith("You turn"):
                return {"intent": "book_search", "keywords": ["electronic", "circuit"]}
            return {"answer": "Try these.", "recommended": [{"book_id": self.e.book_id, "reason": "intro"}, {"book_id": "BK-99999", "reason": "made up"}], "general_suggestions": ["Practise problems"]}

        with mock.patch("apps.assistant.providers.GeminiProvider.generate_json", fake):
            self.login(self.member)
            r = self.c.post("/api/assistant/chat/", {"message": "electronics exam, my email is me@x.com"}, format="json")
        self.assertTrue(r.data["ai_used"])
        self.assertEqual([x["book_id"] for x in r.data["recommendations"]], [self.e.book_id])
        self.assertEqual(r.data["recommendations"][0]["available_copies"], 2)
        self.assertTrue(all("me@x.com" not in p for p in calls))
        self.assertTrue(all(self.member.email not in p and self.member.full_name not in p for p in calls))

    @override_settings(GEMINI_API_KEY="test-key")
    def test_ai_error_is_graceful(self):
        with mock.patch("apps.assistant.providers.GeminiProvider.generate_json", side_effect=AIUnavailable("rate_limited")):
            self.login(self.member)
            r = self.c.post("/api/assistant/chat/", {"message": "electronic devices"}, format="json")
        self.assertEqual(r.status_code, 200)
        self.assertFalse(r.data["ai_used"])
        self.assertTrue(r.data["recommendations"])

    def test_pending_user_cannot_use_assistant(self):
        p = self.make("p@t.edu", "S-9", status="PENDING")
        self.login(p)
        self.assertEqual(self.c.post("/api/assistant/chat/", {"message": "hi"}, format="json").status_code, 403)


class AuditTests(Base):
    def test_audit_has_actor_action_time_record(self):
        self.login(self.lib)
        self.c.post("/api/categories/", {"name": "Law"}, format="json")
        log = AuditLog.objects.get(action="category.created")
        self.assertEqual(log.actor, self.lib)
        self.assertEqual(log.entity_type, "Category")
        self.assertTrue(log.entity_id)
        self.assertIsNotNone(log.timestamp)
        self.assertEqual(self.c.get("/api/audit-logs/").status_code, 403)  # librarians can't read audit
        self.login(self.admin)
        self.assertGreaterEqual(self.c.get("/api/audit-logs/").data["count"], 1)


class ThrottleTests(Base):
    keep_throttle = True

    def test_login_is_rate_limited(self):
        codes = [self.c.post("/api/auth/login/", {"email": "x@t.edu", "password": "wrong"}, format="json").status_code for _ in range(12)]
        self.assertIn(429, codes)
