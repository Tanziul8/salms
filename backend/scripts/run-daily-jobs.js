// Send due/overdue reminders and expire uncollected holds (FR-CIR-08).
// Run once a day:  npm run daily-jobs   (the Docker "scheduler" service does this for you)
const { db } = require("../src/db");
const { expireReservations, sendDueReminders } = require("../src/modules/circulation/service");

(async () => {
  const expired = await expireReservations();
  const sent = await sendDueReminders();
  console.log(`Reminders sent: ${sent}; holds expired: ${expired}`);
})()
  .catch((e) => { console.error(e); process.exitCode = 1; })
  .finally(() => db.destroy());
