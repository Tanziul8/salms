// Create the first Super Administrator on a fresh installation:
//   npm run create-admin -- admin@university.edu "Full Name"
// The password is asked for interactively (or taken from ADMIN_PASSWORD).
const readline = require("readline");
const { db } = require("../src/db");
const { passwordProblems } = require("../src/lib/passwords");
const U = require("../src/modules/accounts/users");

function ask(question, hidden = false) {
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout, terminal: true });
  if (hidden) rl._writeToOutput = (s) => rl.output.write(s.includes(question) ? s : "");
  return new Promise((resolve) => rl.question(question, (a) => { rl.close(); if (hidden) process.stdout.write("\n"); resolve(a.trim()); }));
}

async function main() {
  const email = (process.argv[2] || (await ask("Email: "))).toLowerCase();
  const fullName = process.argv[3] || (await ask("Full name: ")) || "Super Administrator";
  if (await U.emailTaken(email)) throw new Error("An account with this email already exists.");
  const password = process.env.ADMIN_PASSWORD || (await ask("Password: ", true));
  const problems = passwordProblems(password, { email, fullName });
  if (problems.length) throw new Error(problems.join(" "));
  const user = await U.createUser({
    email, password, full_name: fullName, institutional_id: `ADMIN-${Date.now().toString(36).toUpperCase()}`,
    role: "SUPER_ADMIN", status: "ACTIVE", member_type: "STAFF", department: "Central Library", approved_at: new Date(),
  });
  await U.assignLibraryId(user);
  console.log(`Super administrator created: ${user.email}`);
}

main()
  .catch((e) => { console.error("Error:", e.message); process.exitCode = 1; })
  .finally(() => db.destroy());
