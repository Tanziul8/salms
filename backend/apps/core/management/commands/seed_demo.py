"""Load demo data for presentations and testing:  python manage.py seed_demo"""
import random
from datetime import timedelta

from django.core.files.base import ContentFile
from django.core.management.base import BaseCommand
from django.db import transaction
from django.utils import timezone

from apps.accounts.models import User, UserPreference
from apps.catalogue.models import BookCopy, BookTitle, Category
from apps.circulation.models import Loan, LoanPolicy
from apps.content.models import BlogPost, Publication
from apps.core.models import LibrarySettings
from apps.digital.models import DigitalResource

DEMO_PASSWORD = "Demo@12345"

CATEGORIES = [
    ("Engineering", "Electrical, mechanical, civil and other engineering"),
    ("Electronics", "Circuits, devices and signals"),
    ("Computer Science", "Programming, algorithms, systems"),
    ("Mathematics", "Calculus, algebra, statistics"),
    ("Physics", "Classical and modern physics"),
    ("Business", "Management, marketing, finance"),
    ("Law", "Legal studies"),
    ("Literature", "Novels, poetry, drama"),
    ("Science", "General and natural sciences"),
    ("Economics", "Micro and macro economics"),
]

# title, authors, edition, publisher, year, isbn, categories, keywords, description, copies
BOOKS = [
    ("Electronic Devices and Circuit Theory", "Robert L. Boylestad, Louis Nashelsky", "11th", "Pearson", 2013, "9780132622264", ["Electronics", "Engineering"], "diodes, transistors, BJT, FET, amplifiers, introductory electronics", "Widely used introductory text on semiconductor devices and basic electronic circuits.", 4),
    ("Microelectronic Circuits", "Adel S. Sedra, Kenneth C. Smith", "7th", "Oxford University Press", 2014, "9780199339136", ["Electronics", "Engineering"], "op-amps, MOSFET, amplifiers, analog circuits", "Comprehensive coverage of analog and digital microelectronic circuits.", 3),
    ("The Art of Electronics", "Paul Horowitz, Winfield Hill", "3rd", "Cambridge University Press", 2015, "9780521809269", ["Electronics"], "practical electronics, circuit design, analog, digital", "Practical guide to electronic circuit design.", 1),
    ("Fundamentals of Electric Circuits", "Charles K. Alexander, Matthew N. O. Sadiku", "6th", "McGraw-Hill", 2016, "9780078028229", ["Electronics", "Engineering"], "circuit analysis, AC, DC, network theorems, beginner", "First course in electric circuit analysis.", 3),
    ("Digital Design", "M. Morris Mano, Michael D. Ciletti", "5th", "Pearson", 2012, "9780132774208", ["Electronics", "Computer Science"], "logic gates, boolean algebra, flip-flops, verilog", "Introduction to digital logic design.", 2),
    ("Signals and Systems", "Alan V. Oppenheim, Alan S. Willsky", "2nd", "Prentice Hall", 1996, "9780138147570", ["Electronics", "Engineering"], "fourier, laplace, LTI systems, signal processing", "Classic text on continuous and discrete signals.", 2),
    ("Introduction to Algorithms", "Thomas H. Cormen, Charles E. Leiserson, Ronald L. Rivest, Clifford Stein", "4th", "MIT Press", 2022, "9780262046305", ["Computer Science"], "algorithms, data structures, sorting, graphs, dynamic programming", "Comprehensive reference on algorithms.", 3),
    ("Clean Code", "Robert C. Martin", "1st", "Prentice Hall", 2008, "9780132350884", ["Computer Science"], "software engineering, refactoring, best practices", "Principles of writing readable, maintainable code.", 2),
    ("Database System Concepts", "Abraham Silberschatz, Henry F. Korth, S. Sudarshan", "7th", "McGraw-Hill", 2019, "9780078022159", ["Computer Science"], "database, SQL, normalization, ER model, transactions", "Standard textbook on database systems.", 3),
    ("Operating System Concepts", "Abraham Silberschatz, Peter B. Galvin, Greg Gagne", "10th", "Wiley", 2018, "9781119320913", ["Computer Science"], "processes, threads, memory, scheduling, file systems", "The 'dinosaur book' on operating systems.", 2),
    ("Computer Networking: A Top-Down Approach", "James F. Kurose, Keith W. Ross", "8th", "Pearson", 2020, "9780135928615", ["Computer Science"], "networking, TCP/IP, internet, protocols", "Networking from the application layer down.", 2),
    ("Artificial Intelligence: A Modern Approach", "Stuart Russell, Peter Norvig", "4th", "Pearson", 2020, "9780134610993", ["Computer Science"], "artificial intelligence, machine learning, search, agents", "Leading textbook on artificial intelligence.", 2),
    ("Python Crash Course", "Eric Matthes", "3rd", "No Starch Press", 2023, "9781718502703", ["Computer Science"], "python, programming, beginner, introductory", "Hands-on introduction to programming with Python.", 3),
    ("Thomas' Calculus", "George B. Thomas, Maurice D. Weir, Joel Hass", "14th", "Pearson", 2017, "9780134438986", ["Mathematics"], "calculus, limits, derivatives, integrals", "Standard first-year calculus text.", 4),
    ("Linear Algebra and Its Applications", "David C. Lay, Steven R. Lay, Judi J. McDonald", "5th", "Pearson", 2015, "9780321982384", ["Mathematics"], "matrices, vectors, eigenvalues, linear algebra", "Introductory linear algebra with applications.", 2),
    ("Advanced Engineering Mathematics", "Erwin Kreyszig", "10th", "Wiley", 2011, "9780470458365", ["Mathematics", "Engineering"], "differential equations, fourier, complex analysis, engineering mathematics", "Engineering mathematics reference.", 3),
    ("Probability and Statistics for Engineers and Scientists", "Ronald E. Walpole, Raymond H. Myers", "9th", "Pearson", 2011, "9780321629111", ["Mathematics", "Engineering"], "probability, statistics, distributions, hypothesis testing", "Statistics for engineering students.", 2),
    ("Fundamentals of Physics", "David Halliday, Robert Resnick, Jearl Walker", "10th", "Wiley", 2013, "9781118230718", ["Physics", "Science"], "mechanics, waves, thermodynamics, electromagnetism, introductory physics", "Introductory university physics.", 4),
    ("Concepts of Modern Physics", "Arthur Beiser", "6th", "McGraw-Hill", 2003, "9780072448481", ["Physics", "Science"], "quantum, relativity, atomic physics, nuclear", "Introduction to modern physics.", 2),
    ("Principles of Marketing", "Philip Kotler, Gary Armstrong", "17th", "Pearson", 2017, "9780134492513", ["Business"], "marketing, consumer behaviour, branding", "Core marketing textbook.", 2),
    ("Management", "Stephen P. Robbins, Mary Coulter", "14th", "Pearson", 2017, "9780134527604", ["Business"], "management, leadership, organization, planning", "Introductory management textbook.", 2),
    ("Principles of Economics", "N. Gregory Mankiw", "8th", "Cengage", 2017, "9781305585126", ["Economics", "Business"], "microeconomics, macroeconomics, supply, demand", "Widely used introductory economics text.", 3),
    ("Introduction to the Law of Contract", "Andrew Burrows", "1st", "Oxford University Press", 2020, "9780198855958", ["Law"], "contract law, legal principles", "Concise introduction to contract law.", 1),
    ("Constitutional and Administrative Law", "Hilaire Barnett", "14th", "Routledge", 2021, "9780367638498", ["Law"], "constitution, administrative law, public law", "Public law textbook.", 1),
    ("Pride and Prejudice", "Jane Austen", "", "Penguin Classics", 2002, "9780141439518", ["Literature"], "novel, classic, romance", "Classic English novel.", 2),
    ("Gitanjali", "Rabindranath Tagore", "", "Macmillan", 1913, "", ["Literature"], "poetry, bengali literature, nobel", "Collection of poems by Rabindranath Tagore.", 2),
    ("A Brief History of Time", "Stephen Hawking", "", "Bantam", 1998, "9780553380163", ["Science", "Physics"], "cosmology, black holes, popular science", "Popular science book on cosmology.", 2),
    ("Engineering Mechanics: Statics", "J. L. Meriam, L. G. Kraige", "8th", "Wiley", 2015, "9781118807330", ["Engineering"], "statics, forces, equilibrium, mechanics", "Statics for engineering students.", 2),
    ("Power System Analysis", "Hadi Saadat", "3rd", "PSA Publishing", 2010, "9780984543809", ["Engineering", "Electronics"], "power systems, load flow, transmission, electrical engineering", "Power system analysis and design.", 1),
    ("Control Systems Engineering", "Norman S. Nise", "7th", "Wiley", 2015, "9781118170519", ["Engineering"], "control systems, feedback, transfer function, stability", "Introductory control engineering.", 2),
]


class Command(BaseCommand):
    help = "Create demo users, catalogue, loans, digital resources, publications and blog posts."

    def add_arguments(self, parser):
        parser.add_argument("--reset", action="store_true", help="DANGER: deletes ALL users, books, loans and content first. Never use on real data.")

    @transaction.atomic
    def handle(self, *args, **opts):
        random.seed(42)
        if opts["reset"]:
            from apps.assistant.models import AIUsageLog
            from apps.circulation.models import Reservation
            from apps.core.models import AuditLog

            for m in (Reservation, Loan, BlogPost, Publication, DigitalResource, BookCopy, BookTitle, Category, AIUsageLog, AuditLog, User):
                m.objects.all().delete()
        if BookTitle.objects.exists():
            self.stdout.write(self.style.WARNING("Catalogue already has data; use --reset to reload demo data."))
            return

        lib = LibrarySettings.load()
        lib.library_name, lib.institution_name = "Central Library", "Demo University"
        lib.save()
        for mt in User.MemberType.values:
            LoanPolicy.for_member_type(mt)

        def mk(email, name, iid, role=User.Role.MEMBER, status=User.Status.ACTIVE, mtype=User.MemberType.STUDENT, dept="EEE"):
            u = User.objects.create_user(email, DEMO_PASSWORD, full_name=name, institutional_id=iid, role=role, status=status, member_type=mtype, department=dept)
            if status == User.Status.ACTIVE:
                u.approved_at = timezone.now()
                u.save(update_fields=["approved_at"])
                u.assign_library_id()
                u.active_qr_token()
            return u

        admin = mk("admin@demo.edu", "Ayesha Rahman", "STAFF-001", User.Role.SUPER_ADMIN, mtype=User.MemberType.STAFF, dept="Library")
        admin.is_staff = admin.is_superuser = True
        admin.save()
        librarian = mk("librarian@demo.edu", "Karim Hossain", "STAFF-002", User.Role.LIBRARIAN, mtype=User.MemberType.STAFF, dept="Library")
        student = mk("student@demo.edu", "Nusrat Jahan", "2021-1-60-001", dept="EEE")
        student2 = mk("rafi@demo.edu", "Rafiul Islam", "2021-1-60-002", dept="CSE")
        faculty = mk("faculty@demo.edu", "Dr. Tanvir Ahmed", "FAC-101", mtype=User.MemberType.FACULTY, dept="CSE")
        mk("pending@demo.edu", "Sadia Akter", "2023-2-50-010", status=User.Status.PENDING, dept="BBA")
        mk("newstudent@demo.edu", "Imran Kabir", "2023-2-60-011", status=User.Status.PENDING, dept="EEE")
        UserPreference.objects.create(user=student, preferred_subjects="Electronics, Circuits", interests="embedded systems")

        cats = {n: Category.objects.create(name=n, description=d) for n, d in CATEGORIES}
        books = []
        for i, (title, authors, ed, pub, year, isbn, cnames, kw, desc, ncopies) in enumerate(BOOKS):
            b = BookTitle.objects.create(title=title, authors=authors, edition=ed, publisher=pub, publication_year=year, isbn=isbn, keywords=kw, description=desc)
            b.categories.set([cats[c] for c in cnames])
            floor = str(1 + i // 10)
            for _ in range(ncopies):
                BookCopy.objects.create(book=b, floor=floor, almirah_no=f"A{1 + i % 10}", row_no=str(random.randint(1, 6)), acquisition_date=timezone.localdate() - timedelta(days=random.randint(100, 2000)), acquisition_source="Purchase")
            books.append(b)

        def lend(user, book, days_ago, returned_after=None):
            copy = book.copies.filter(status=BookCopy.Status.AVAILABLE).first()
            if copy is None:
                return None
            policy = LoanPolicy.for_member_type(user.member_type)
            out = timezone.now() - timedelta(days=days_ago)
            loan = Loan.objects.create(copy=copy, user=user, processed_by=librarian, checkout_date=out, due_date=(out + timedelta(days=policy.loan_days)).date())
            if returned_after is not None:
                loan.return_date = out + timedelta(days=returned_after)
                loan.returned_to = librarian
                loan.status = Loan.Status.RETURNED
                loan.save()
            else:
                copy.status = BookCopy.Status.BORROWED
                copy.save()
            return loan

        lend(student, books[0], 5)            # active
        lend(student, books[13], 20)          # overdue (14-day policy)
        lend(student, books[6], 60, 10)       # history
        lend(student2, books[2], 3)           # only copy -> unavailable title
        lend(student2, books[6], 2)
        lend(faculty, books[11], 10)
        lend(faculty, books[0], 90, 25)
        for b in random.sample(books, 8):
            lend(student2, b, random.randint(30, 200), random.randint(3, 13))

        pdf = b"%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj 2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj 3 0 obj<</Type/Page/MediaBox[0 0 612 792]/Parent 2 0 R/Contents 4 0 R/Resources<</Font<</F1 5 0 R>>>>>>endobj 4 0 obj<</Length 60>>stream\nBT /F1 18 Tf 72 700 Td (SALMS demo document) Tj ET\nendstream endobj 5 0 obj<</Type/Font/Subtype/Type1/BaseFont/Helvetica>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF\n"
        for title, authors, rtype, access, cat, allowed in [
            ("Open Textbook: Introduction to Electronics", "Open Education Consortium", "EBOOK", "PUBLIC", "Electronics", []),
            ("Lab Manual: Basic Circuits (EEE 101)", "Department of EEE", "LEARNING", "INSTITUTION", "Electronics", []),
            ("Annual Research Report 2025", "Office of Research", "REPORT", "PUBLIC", "Science", []),
            ("Thesis: Low-power IoT Sensor Nodes", "M. Hasan", "THESIS", "RESTRICTED", "Engineering", ["FACULTY", "RESEARCHER"]),
            ("Lecture Notes: Data Structures", "Dr. Tanvir Ahmed", "LEARNING", "INSTITUTION", "Computer Science", []),
        ]:
            r = DigitalResource(title=title, authors=authors, resource_type=rtype, access_level=access, allowed_member_types=allowed, uploaded_by=librarian, description=f"Demo {rtype.lower()} resource.", keywords=cat.lower(), original_filename=f"{title[:40]}.pdf", file_type="pdf", file_size=len(pdf))
            r.file.save("demo.pdf", ContentFile(pdf), save=False)
            r.save()
            r.categories.set([cats[cat]])

        now = timezone.now()
        p = Publication.objects.create(
            submitter=faculty, title="A Survey of Energy-Efficient Routing in Wireless Sensor Networks", authors="Tanvir Ahmed, Rafiul Islam",
            abstract="This survey reviews routing protocols that reduce energy use in wireless sensor networks and compares them on lifetime and latency.",
            keywords="wireless sensor networks, routing, energy efficiency", kind="ARTICLE", department="CSE", external_link="https://example.org/paper",
            status=Publication.Status.PUBLISHED, rights_confirmed=True, rights_confirmed_at=now, submitted_at=now, decided_at=now, published_at=now, reviewer=librarian,
        )
        p.assign_record_id()
        p.save()
        Publication.objects.create(
            submitter=student, title="Design of a Low-Cost Smart Irrigation Controller", authors="Nusrat Jahan",
            abstract="An undergraduate project report describing a microcontroller-based irrigation controller.", keywords="IoT, irrigation, microcontroller",
            kind="PROJECT", department="EEE", external_link="https://example.org/report", status=Publication.Status.SUBMITTED, rights_confirmed=True,
            rights_confirmed_at=now, submitted_at=now,
        )
        BlogPost.objects.create(author=librarian, title="Welcome to the new library system", summary="Digital cards, online catalogue and an AI book finder.", body="Our library now has a digital catalogue you can search from anywhere.\n\nShow the QR code on your digital library card at the desk to borrow books. You can also ask the AI assistant to suggest books for your course.", category="NEWS", tags="announcement, library", status=BlogPost.Status.PUBLISHED, published_at=now, moderated_by=admin)
        BlogPost.objects.create(author=student, title="Review: Electronic Devices and Circuit Theory", summary="Why this book saved my first electronics exam.", body="Boylestad's book explains diodes and transistors step by step with many solved examples.\n\nTip: do the end-of-chapter problems; they are close to exam questions.", category="BOOK_REVIEW", tags="electronics, review", status=BlogPost.Status.PUBLISHED, published_at=now - timedelta(days=2), moderated_by=librarian)
        BlogPost.objects.create(author=student2, title="How I prepare for exams in the library", body="Draft content waiting for moderation.", category="EDUCATIONAL", tags="study tips", status=BlogPost.Status.SUBMITTED, submitted_at=now)

        self.stdout.write(self.style.SUCCESS(f"Demo data loaded. All demo accounts use password: {DEMO_PASSWORD}"))
        for u in User.objects.order_by("role", "email"):
            self.stdout.write(f"  {u.get_role_display():22} {u.get_status_display():18} {u.email}")
