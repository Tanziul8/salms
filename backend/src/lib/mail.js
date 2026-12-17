// Email (password reset, approvals, reminders). EMAIL_MODE=console prints emails to the log.
const nodemailer = require("nodemailer");
const config = require("../config");

let transport = null;
function getTransport() {
  if (transport) return transport;
  transport = nodemailer.createTransport({
    host: config.EMAIL_HOST,
    port: config.EMAIL_PORT,
    secure: config.EMAIL_SECURE,
    auth: config.EMAIL_USER ? { user: config.EMAIL_USER, pass: config.EMAIL_PASSWORD } : undefined,
  });
  return transport;
}

/** Sends an email. Never throws: a mail problem must not break the library workflow. */
async function sendMail(to, subject, text) {
  try {
    if (config.EMAIL_MODE === "smtp") {
      await getTransport().sendMail({ from: config.DEFAULT_FROM_EMAIL, to, subject, text });
    } else if (config.EMAIL_MODE === "console") {
      console.log(`\n--- email ---\nTo: ${to}\nSubject: ${subject}\n\n${text}\n-------------`);
    }
    // EMAIL_MODE=off: do nothing (used by the tests)
  } catch (err) {
    console.error("Email failed:", err.message);
  }
}

module.exports = { sendMail };
