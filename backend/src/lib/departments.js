// The university's academic departments, plus the offices staff accounts belong to.
// Users and publications pick one of these, so names stay consistent for
// searching and reports. To add a department, add it here; the website
// loads this list from GET /api/departments.

// Shown in this order: CSE first, then the rest as the university lists them.
const DEPARTMENTS = [
  "Computer Science & Engineering",
  "Biochemistry and Biotechnology",
  "Business Administration",
  "Information and Communication Technology (ICT)",
  "Electrical & Electronics Engineering",
  "English",
  "Islamic Studies",
  "Law",
  "Library and Information Science",
  "Mechatronics and Micromechatronics Engineering",
  "Medical Physics",
  "Microbiology",
  "Pharmacy",
];

/** Non-academic units, mainly for staff accounts. */
const OFFICES = ["Central Library", "Administration"];

const ALL = [...DEPARTMENTS, ...OFFICES];

// Common short forms people type, mapped to the full name (lower case keys).
const ALIASES = {
  bbt: "Biochemistry and Biotechnology", bge: "Biochemistry and Biotechnology", biochemistry: "Biochemistry and Biotechnology",
  bba: "Business Administration", ba: "Business Administration", business: "Business Administration",
  cse: "Computer Science & Engineering", cs: "Computer Science & Engineering", "computer science": "Computer Science & Engineering",
  ict: "Information and Communication Technology (ICT)",
  eee: "Electrical & Electronics Engineering", ee: "Electrical & Electronics Engineering",
  eng: "English",
  ins: "Islamic Studies", "islamic studies": "Islamic Studies",
  llb: "Law",
  lis: "Library and Information Science",
  mme: "Mechatronics and Micromechatronics Engineering", mechatronics: "Mechatronics and Micromechatronics Engineering",
  mp: "Medical Physics",
  mic: "Microbiology", mb: "Microbiology",
  pharm: "Pharmacy", phr: "Pharmacy", "b.pharm": "Pharmacy",
  library: "Central Library", "central library": "Central Library", admin: "Administration",
};

/** The official name for a typed value ("eee", "Law", ...), or null if it is not recognised. */
function officialDepartment(value) {
  const v = String(value || "").trim().replace(/\s+/g, " ");
  if (!v) return null;
  const lower = v.toLowerCase();
  return ALL.find((d) => d.toLowerCase() === lower) || ALIASES[lower] || null;
}

/**
 * Check a department field on a form (see lib/validate). A blank value is left
 * to the form's own `required` rule. `keep` is the value already stored: an old
 * name from before this list existed may stay until someone changes it.
 */
function checkDepartment(f, name = "department", { keep } = {}) {
  const v = f.out[name];
  if (!v || f.errors[name]) return f;
  if (keep && v === keep) return f;
  const official = officialDepartment(v);
  if (official) f.out[name] = official;
  else f.error(name, "Choose a department from the list.");
  return f;
}

module.exports = { DEPARTMENTS, OFFICES, ALL, officialDepartment, checkDepartment };
