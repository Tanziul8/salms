// Load demo data for presentations and testing:
//   npm run seed              (only if the catalogue is empty)
//   npm run seed -- --reset   (DANGER: deletes ALL data first; never use on real data)
const fs = require("fs");
const path = require("path");
const config = require("../src/config");
const { db, insert, toJson, truncateAll } = require("../src/db");
const { saveSettings } = require("../src/lib/settings");
const { saveFile } = require("../src/lib/files");
const { localDate, addDays } = require("../src/lib/time");
const U = require("../src/modules/accounts/users");
const S = require("../src/modules/catalogue/service");
const C = require("../src/modules/circulation/service");

// DEMO_PASSWORD lets a public demo site use a password that is not the one in the README.
const DEMO_PASSWORD = process.env.DEMO_PASSWORD || "Demo@12345";

const CATEGORIES = [
  ["Engineering", "Electrical, mechanical, civil and other engineering"],
  ["Electronics", "Circuits, devices and signals"],
  ["Computer Science", "Programming, algorithms, systems"],
  ["Mathematics", "Calculus, algebra, statistics"],
  ["Physics", "Classical and modern physics"],
  ["Business", "Management, marketing, finance"],
  ["Law", "Legal studies"],
  ["Literature", "Novels, poetry, drama"],
  ["Science", "General and natural sciences"],
  ["Economics", "Micro and macro economics"],
];

// title, authors, edition, publisher, year, isbn, categories, keywords, description, copies
const BOOKS = [
  ["Electronic Devices and Circuit Theory", "Robert L. Boylestad, Louis Nashelsky", "11th", "Pearson", 2013, "9780132622264", ["Electronics", "Engineering"], "diodes, transistors, BJT, FET, amplifiers, introductory electronics", "Widely used introductory text on semiconductor devices and basic electronic circuits.", 4],
  ["Microelectronic Circuits", "Adel S. Sedra, Kenneth C. Smith", "7th", "Oxford University Press", 2014, "9780199339136", ["Electronics", "Engineering"], "op-amps, MOSFET, amplifiers, analog circuits", "Comprehensive coverage of analog and digital microelectronic circuits.", 3],
  ["The Art of Electronics", "Paul Horowitz, Winfield Hill", "3rd", "Cambridge University Press", 2015, "9780521809269", ["Electronics"], "practical electronics, circuit design, analog, digital", "Practical guide to electronic circuit design.", 1],
  ["Fundamentals of Electric Circuits", "Charles K. Alexander, Matthew N. O. Sadiku", "6th", "McGraw-Hill", 2016, "9780078028229", ["Electronics", "Engineering"], "circuit analysis, AC, DC, network theorems, beginner", "First course in electric circuit analysis.", 3],
  ["Digital Design", "M. Morris Mano, Michael D. Ciletti", "5th", "Pearson", 2012, "9780132774208", ["Electronics", "Computer Science"], "logic gates, boolean algebra, flip-flops, verilog", "Introduction to digital logic design.", 2],
  ["Signals and Systems", "Alan V. Oppenheim, Alan S. Willsky", "2nd", "Prentice Hall", 1996, "9780138147570", ["Electronics", "Engineering"], "fourier, laplace, LTI systems, signal processing", "Classic text on continuous and discrete signals.", 2],
  ["Introduction to Algorithms", "Thomas H. Cormen, Charles E. Leiserson, Ronald L. Rivest, Clifford Stein", "4th", "MIT Press", 2022, "9780262046305", ["Computer Science"], "algorithms, data structures, sorting, graphs, dynamic programming", "Comprehensive reference on algorithms.", 3],
  ["Clean Code", "Robert C. Martin", "1st", "Prentice Hall", 2008, "9780132350884", ["Computer Science"], "software engineering, refactoring, best practices", "Principles of writing readable, maintainable code.", 2],
  ["Database System Concepts", "Abraham Silberschatz, Henry F. Korth, S. Sudarshan", "7th", "McGraw-Hill", 2019, "9780078022159", ["Computer Science"], "database, SQL, normalization, ER model, transactions", "Standard textbook on database systems.", 3],
  ["Operating System Concepts", "Abraham Silberschatz, Peter B. Galvin, Greg Gagne", "10th", "Wiley", 2018, "9781119320913", ["Computer Science"], "processes, threads, memory, scheduling, file systems", "The 'dinosaur book' on operating systems.", 2],
  ["Computer Networking: A Top-Down Approach", "James F. Kurose, Keith W. Ross", "8th", "Pearson", 2020, "9780135928615", ["Computer Science"], "networking, TCP/IP, internet, protocols", "Networking from the application layer down.", 2],
  ["Artificial Intelligence: A Modern Approach", "Stuart Russell, Peter Norvig", "4th", "Pearson", 2020, "9780134610993", ["Computer Science"], "artificial intelligence, machine learning, search, agents", "Leading textbook on artificial intelligence.", 2],
  ["Python Crash Course", "Eric Matthes", "3rd", "No Starch Press", 2023, "9781718502703", ["Computer Science"], "python, programming, beginner, introductory", "Hands-on introduction to programming with Python.", 3],
  ["Thomas' Calculus", "George B. Thomas, Maurice D. Weir, Joel Hass", "14th", "Pearson", 2017, "9780134438986", ["Mathematics"], "calculus, limits, derivatives, integrals", "Standard first-year calculus text.", 4],
  ["Linear Algebra and Its Applications", "David C. Lay, Steven R. Lay, Judi J. McDonald", "5th", "Pearson", 2015, "9780321982384", ["Mathematics"], "matrices, vectors, eigenvalues, linear algebra", "Introductory linear algebra with applications.", 2],
  ["Advanced Engineering Mathematics", "Erwin Kreyszig", "10th", "Wiley", 2011, "9780470458365", ["Mathematics", "Engineering"], "differential equations, fourier, complex analysis, engineering mathematics", "Engineering mathematics reference.", 3],
  ["Probability and Statistics for Engineers and Scientists", "Ronald E. Walpole, Raymond H. Myers", "9th", "Pearson", 2011, "9780321629111", ["Mathematics", "Engineering"], "probability, statistics, distributions, hypothesis testing", "Statistics for engineering students.", 2],
  ["Fundamentals of Physics", "David Halliday, Robert Resnick, Jearl Walker", "10th", "Wiley", 2013, "9781118230718", ["Physics", "Science"], "mechanics, waves, thermodynamics, electromagnetism, introductory physics", "Introductory university physics.", 4],
  ["Concepts of Modern Physics", "Arthur Beiser", "6th", "McGraw-Hill", 2003, "9780072448481", ["Physics", "Science"], "quantum, relativity, atomic physics, nuclear", "Introduction to modern physics.", 2],
  ["Principles of Marketing", "Philip Kotler, Gary Armstrong", "17th", "Pearson", 2017, "9780134492513", ["Business"], "marketing, consumer behaviour, branding", "Core marketing textbook.", 2],
  ["Management", "Stephen P. Robbins, Mary Coulter", "14th", "Pearson", 2017, "9780134527604", ["Business"], "management, leadership, organization, planning", "Introductory management textbook.", 2],
  ["Principles of Economics", "N. Gregory Mankiw", "8th", "Cengage", 2017, "9781305585126", ["Economics", "Business"], "microeconomics, macroeconomics, supply, demand", "Widely used introductory economics text.", 3],
  ["Introduction to the Law of Contract", "Andrew Burrows", "1st", "Oxford University Press", 2020, "9780198855958", ["Law"], "contract law, legal principles", "Concise introduction to contract law.", 1],
  ["Constitutional and Administrative Law", "Hilaire Barnett", "14th", "Routledge", 2021, "9780367638498", ["Law"], "constitution, administrative law, public law", "Public law textbook.", 1],
  ["Pride and Prejudice", "Jane Austen", "", "Penguin Classics", 2002, "9780141439518", ["Literature"], "novel, classic, romance", "Classic English novel.", 2],
  ["Gitanjali", "Rabindranath Tagore", "", "Macmillan", 1913, "", ["Literature"], "poetry, bengali literature, nobel", "Collection of poems by Rabindranath Tagore.", 2],
  ["A Brief History of Time", "Stephen Hawking", "", "Bantam", 1998, "9780553380163", ["Science", "Physics"], "cosmology, black holes, popular science", "Popular science book on cosmology.", 2],
  ["Engineering Mechanics: Statics", "J. L. Meriam, L. G. Kraige", "8th", "Wiley", 2015, "9781118807330", ["Engineering"], "statics, forces, equilibrium, mechanics", "Statics for engineering students.", 2],
  ["Power System Analysis", "Hadi Saadat", "3rd", "PSA Publishing", 2010, "9780984543809", ["Engineering", "Electronics"], "power systems, load flow, transmission, electrical engineering", "Power system analysis and design.", 1],
  ["Control Systems Engineering", "Norman S. Nise", "7th", "Wiley", 2015, "9781118170519", ["Engineering"], "control systems, feedback, transfer function, stability", "Introductory control engineering.", 2],
];

// Every table, children before parents (used by --reset).
const ALL_TABLES = [
  "ai_usage_logs", "blog_comments", "blog_posts", "review_comments", "publications", "digital_resource_categories", "digital_resources",
  "reservations", "loans", "book_copies", "book_title_categories", "book_titles", "categories", "notifications", "audit_logs",
  "refresh_tokens", "user_preferences", "qr_tokens", "users", "loan_policies", "library_settings",
];

// Small repeatable random generator, so every reset gives the same demo data.
function seededRandom(seed) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

async function seed({ reset = false, log = console.log } = {}) {
  const rand = seededRandom(42);
  const randint = (a, b) => a + Math.floor(rand() * (b - a + 1));
  if (reset) {
    await truncateAll(ALL_TABLES);
    if (!config.USE_BLOB) for (const dir of ["digital", "publications", "blog"]) fs.rmSync(path.join(config.PRIVATE_MEDIA_ROOT, dir), { recursive: true, force: true });
  }
  if (await db("book_titles").first()) {
    log("Catalogue already has data; use --reset to reload demo data.");
    return;
  }

  await saveSettings({ library_name: "Central Library", institution_name: "Demo University" });
  await C.ensurePolicies();

  async function mk(email, name, iid, { role = "MEMBER", status = "ACTIVE", mtype = "STUDENT", dept = "Electrical & Electronics Engineering" } = {}) {
    const u = await U.createUser({ email, password: DEMO_PASSWORD, full_name: name, institutional_id: iid, role, status, member_type: mtype, department: dept, approved_at: status === "ACTIVE" ? new Date() : null });
    if (status === "ACTIVE") {
      await U.assignLibraryId(u);
      await U.activeQrToken(u);
    }
    return u;
  }

  const admin = await mk("admin@demo.edu", "Ayesha Rahman", "STAFF-001", { role: "SUPER_ADMIN", mtype: "STAFF", dept: "Central Library" });
  const librarian = await mk("librarian@demo.edu", "Karim Hossain", "STAFF-002", { role: "LIBRARIAN", mtype: "STAFF", dept: "Central Library" });
  const student = await mk("student@demo.edu", "Nusrat Jahan", "2021-1-60-001", { dept: "Electrical & Electronics Engineering" });
  const student2 = await mk("rafi@demo.edu", "Rafiul Islam", "2021-1-60-002", { dept: "Computer Science & Engineering" });
  const faculty = await mk("faculty@demo.edu", "Dr. Tanvir Ahmed", "FAC-101", { mtype: "FACULTY", dept: "Computer Science & Engineering" });
  await mk("pending@demo.edu", "Sadia Akter", "2023-2-50-010", { status: "PENDING", dept: "Business Administration" });
  await mk("newstudent@demo.edu", "Imran Kabir", "2023-2-60-011", { status: "PENDING", dept: "Electrical & Electronics Engineering" });
  await db("user_preferences").insert({ user_id: student.id, preferred_subjects: "Electronics, Circuits", interests: "embedded systems", updated_at: new Date() });

  const cats = {};
  for (const [name, description] of CATEGORIES) cats[name] = await insert(db, "categories", { name, description, is_active: true, created_at: new Date() });

  const books = [];
  for (const [i, [title, authors, edition, publisher, year, isbn, cnames, keywords, description, ncopies]] of BOOKS.entries()) {
    const b = await S.createBook({ title, authors, edition, publisher, publication_year: year, isbn, keywords, description });
    await S.setCategories(b.id, cnames.map((c) => cats[c]));
    const floor = String(1 + Math.floor(i / 10));
    for (let k = 0; k < ncopies; k++) {
      await S.createCopy(b, { floor, almirah_no: `A${1 + (i % 10)}`, row_no: String(randint(1, 6)), acquisition_date: addDays(localDate(), -randint(100, 2000)), acquisition_source: "Purchase" });
    }
    books.push(b);
  }

  /** A loan that started `daysAgo` days ago; returned after `returnedAfter` days, or still out. */
  async function lend(user, book, daysAgo, returnedAfter = null) {
    const copy = await db("book_copies").where({ book_title_id: book.id, status: "AVAILABLE" }).orderBy("copy_number").first();
    if (!copy) return null;
    const policy = await C.policyFor(user.member_type);
    const out = new Date(Date.now() - daysAgo * 86400000);
    const row = {
      book_copy_id: copy.id, user_id: user.id, processed_by_id: librarian.id, checkout_date: out,
      due_date: addDays(localDate(out), policy.loan_days), status: "ACTIVE", active_copy_key: copy.id, fine_amount: 0,
    };
    if (returnedAfter !== null) {
      Object.assign(row, { status: "RETURNED", active_copy_key: null, return_date: new Date(out.getTime() + returnedAfter * 86400000), returned_to_id: librarian.id });
    } else {
      await db("book_copies").where({ id: copy.id }).update({ status: "BORROWED" });
    }
    return insert(db, "loans", row);
  }

  await lend(student, books[0], 5); // active
  await lend(student, books[13], 20); // overdue (14-day policy)
  await lend(student, books[6], 60, 10); // history
  await lend(student2, books[2], 3); // only copy -> title unavailable
  await lend(student2, books[6], 2);
  await lend(faculty, books[11], 10);
  await lend(faculty, books[0], 90, 25);
  const pool = [...books];
  for (let k = 0; k < 8; k++) {
    const b = pool.splice(Math.floor(rand() * pool.length), 1)[0];
    await lend(student2, b, randint(30, 200), randint(3, 13));
  }

  // A tiny valid PDF used for every demo digital resource.
  const pdf = Buffer.from("%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj 2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj 3 0 obj<</Type/Page/MediaBox[0 0 612 792]/Parent 2 0 R/Contents 4 0 R/Resources<</Font<</F1 5 0 R>>>>>>endobj 4 0 obj<</Length 60>>stream\nBT /F1 18 Tf 72 700 Td (SALMS demo document) Tj ET\nendstream endobj 5 0 obj<</Type/Font/Subtype/Type1/BaseFont/Helvetica>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF\n");
  for (const [title, authors, type, access, cat, allowed] of [
    ["Open Textbook: Introduction to Electronics", "Open Education Consortium", "EBOOK", "PUBLIC", "Electronics", []],
    ["Lab Manual: Basic Circuits (EEE 101)", "Department of EEE", "LEARNING", "INSTITUTION", "Electronics", []],
    ["Annual Research Report 2025", "Office of Research", "REPORT", "PUBLIC", "Science", []],
    ["Thesis: Low-power IoT Sensor Nodes", "M. Hasan", "THESIS", "RESTRICTED", "Engineering", ["FACULTY", "RESEARCHER"]],
    ["Lecture Notes: Data Structures", "Dr. Tanvir Ahmed", "LEARNING", "INSTITUTION", "Computer Science", []],
  ]) {
    const id = await insert(db, "digital_resources", {
      title, authors, resource_type: type, access_level: access, allowed_member_types: toJson(allowed), uploaded_by_id: librarian.id,
      description: `Demo ${type.toLowerCase()} resource.`, keywords: cat.toLowerCase(), original_filename: `${title.slice(0, 40)}.pdf`,
      file_type: "pdf", file_size: pdf.length, file_path: await saveFile("digital", pdf, "pdf"), uploaded_at: new Date(), updated_at: new Date(),
    });
    await db("digital_resource_categories").insert({ digital_resource_id: id, category_id: cats[cat] });
  }

  const now = new Date();
  const pubId = await insert(db, "publications", {
    submitter_id: faculty.id, title: "A Survey of Energy-Efficient Routing in Wireless Sensor Networks", authors: "Tanvir Ahmed, Rafiul Islam",
    abstract: "This survey reviews routing protocols that reduce energy use in wireless sensor networks and compares them on lifetime and latency.",
    keywords: "wireless sensor networks, routing, energy efficiency", kind: "ARTICLE", department: "Computer Science & Engineering", external_link: "https://example.org/paper",
    status: "PUBLISHED", rights_confirmed: true, rights_confirmed_at: now, submitted_at: now, decided_at: now, published_at: now, reviewer_id: librarian.id,
    created_at: now, updated_at: now,
  });
  await db("publications").where({ id: pubId }).update({ record_id: `PUB-${localDate().slice(0, 4)}-${String(pubId).padStart(4, "0")}` });
  await insert(db, "publications", {
    submitter_id: student.id, title: "Design of a Low-Cost Smart Irrigation Controller", authors: "Nusrat Jahan",
    abstract: "An undergraduate project report describing a microcontroller-based irrigation controller.", keywords: "IoT, irrigation, microcontroller",
    kind: "PROJECT", department: "Electrical & Electronics Engineering", external_link: "https://example.org/report", status: "SUBMITTED", rights_confirmed: true,
    rights_confirmed_at: now, submitted_at: now, created_at: now, updated_at: now,
  });

  const post = (author, title, extra) => insert(db, "blog_posts", { author_id: author.id, title, slug: title.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, ""), moderation_note: "", created_at: now, updated_at: now, ...extra });
  await post(librarian, "Welcome to the new library system", {
    summary: "Digital cards, online catalogue and an AI book finder.", category: "NEWS", tags: "announcement, library", status: "PUBLISHED", published_at: now, moderated_by_id: admin.id,
    body: "Our library now has a digital catalogue you can search from anywhere.\n\nShow the QR code on your digital library card at the desk to borrow books. You can also ask the AI assistant to suggest books for your course.",
  });
  await post(student, "Review: Electronic Devices and Circuit Theory", {
    summary: "Why this book saved my first electronics exam.", category: "BOOK_REVIEW", tags: "electronics, review", status: "PUBLISHED",
    published_at: new Date(now.getTime() - 2 * 86400000), moderated_by_id: librarian.id,
    body: "Boylestad's book explains diodes and transistors step by step with many solved examples.\n\nTip: do the end-of-chapter problems; they are close to exam questions.",
  });
  await post(student2, "How I prepare for exams in the library", { body: "Draft content waiting for moderation.", category: "EDUCATIONAL", tags: "study tips", status: "SUBMITTED", submitted_at: now });

  log(process.env.DEMO_PASSWORD ? "Demo data loaded. Demo accounts use the DEMO_PASSWORD setting." : `Demo data loaded. All demo accounts use password: ${DEMO_PASSWORD}`);
  for (const u of await db("users").orderBy("role").orderBy("email")) log(`  ${u.role.padEnd(12)} ${u.status.padEnd(10)} ${u.email}`);
}

module.exports = { seed, ALL_TABLES, DEMO_PASSWORD };

if (require.main === module) {
  seed({ reset: process.argv.includes("--reset") })
    .then(() => db.destroy())
    .catch((e) => { console.error(e); process.exit(1); });
}
