// Departments became a fixed list (src/lib/departments.js). This turns names
// typed before that, such as "EEE" or "cse", into the official names.
// Values it does not recognise are left as they are; staff can fix them later.
// The list is copied here on purpose, so this migration never changes meaning.

const OFFICIAL = [
  "Biochemistry and Biotechnology", "Business Administration", "Computer Science & Engineering",
  "Information and Communication Technology (ICT)", "Electrical & Electronics Engineering", "English",
  "Islamic Studies", "Law", "Library and Information Science", "Mechatronics and Micromechatronics Engineering",
  "Medical Physics", "Microbiology", "Pharmacy", "Central Library", "Administration",
];
const ALIASES = {
  bbt: "Biochemistry and Biotechnology", bge: "Biochemistry and Biotechnology", biochemistry: "Biochemistry and Biotechnology",
  bba: "Business Administration", ba: "Business Administration", business: "Business Administration",
  cse: "Computer Science & Engineering", cs: "Computer Science & Engineering", "computer science": "Computer Science & Engineering",
  ict: "Information and Communication Technology (ICT)",
  eee: "Electrical & Electronics Engineering", ee: "Electrical & Electronics Engineering",
  eng: "English",
  ins: "Islamic Studies",
  llb: "Law",
  lis: "Library and Information Science",
  mme: "Mechatronics and Micromechatronics Engineering", mechatronics: "Mechatronics and Micromechatronics Engineering",
  mp: "Medical Physics",
  mic: "Microbiology", mb: "Microbiology",
  pharm: "Pharmacy", phr: "Pharmacy", "b.pharm": "Pharmacy",
  library: "Central Library", admin: "Administration",
};

function official(value) {
  const lower = String(value || "").trim().replace(/\s+/g, " ").toLowerCase();
  if (!lower) return null;
  return OFFICIAL.find((d) => d.toLowerCase() === lower) || ALIASES[lower] || null;
}

exports.up = async function (knex) {
  for (const table of ["users", "publications"]) {
    const rows = await knex(table).distinct("department").whereNot("department", "");
    for (const { department } of rows) {
      const name = official(department);
      if (name && name !== department) await knex(table).where({ department }).update({ department: name });
    }
  }
};

// The old spellings are not kept, so there is nothing to undo.
exports.down = async function () {};
