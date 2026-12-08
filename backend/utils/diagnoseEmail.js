// No database access, account writes, verification tokens, or test emails.
const path = require("node:path");
require("dotenv").config({ path: path.join(__dirname, "../.env"), quiet: true });
const emailService = require("../services/emailService");

async function main() {
  try {
    const config = emailService.assertConfigured();
    if (config.provider === "brevo") {
      console.log(JSON.stringify({ check: "email_configuration", status: "ok", provider: "brevo", production: process.env.NODE_ENV === "production", frontendSource: process.env.FRONTEND_URL?.trim() ? "environment" : "local_default", message: "Local Brevo settings and frontend URL passed validation. API authorization, sender verification, and inbox delivery require a registration email; this command does not test them." }));
      return;
    }
    console.log(JSON.stringify({
      check: "email_configuration", status: "ok", port: config.transport.port,
      secure: config.transport.secure, authenticated: Boolean(config.transport.auth),
      production: process.env.NODE_ENV === "production",
    }));
    await emailService.verifyConnection();
    console.log(JSON.stringify({ check: "smtp_connection_and_authentication", status: "ok", message: "SMTP preflight passed. Sender acceptance and inbox receipt still require a real public signup with a mailbox you control." }));
  } catch (error) {
    const safe = emailService.reportFailure(error, "diagnostic");
    console.error(JSON.stringify({ check: "email_preflight", status: "failed", code: safe.code, fields: safe.fields, message: safe.message }));
    process.exitCode = 1;
  }
}

main();
