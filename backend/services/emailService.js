const nodemailer = require("nodemailer");
const { validEmail } = require("../utils/emailVerification");
const { otpEmail, escapeHtml } = require("../templates/otpEmail");

function brevoConfiguration() {
  const missing = ["BREVO_API_KEY", "BREVO_SENDER_EMAIL", "BREVO_SENDER_NAME"].filter((key) => !process.env[key]?.trim());
  if (missing.length) throw emailError("EMAIL_CONFIG_MISSING", missing);
  const key = process.env.BREVO_API_KEY.trim();
  const email = process.env.BREVO_SENDER_EMAIL.trim();
  const name = process.env.BREVO_SENDER_NAME.trim();
  const invalid = [];
  if (/\s/.test(key)) invalid.push("BREVO_API_KEY");
  if (!validEmail(email) || /[<>\r\n]/.test(email)) invalid.push("BREVO_SENDER_EMAIL");
  if (/[\r\n]/.test(process.env.BREVO_SENDER_NAME)) invalid.push("BREVO_SENDER_NAME");
  if (/[\r\n]/.test(process.env.APP_NAME || "")) invalid.push("APP_NAME");
  if (invalid.length) throw emailError("EMAIL_CONFIG_INVALID", invalid);
  return { apiKey: key, sender: { email, name } };
}

async function sendWithBrevo(to, content, config = brevoConfiguration()) {
  try {
    const response = await fetch("https://api.brevo.com/v3/smtp/email", {
      method: "POST",
      headers: { "api-key": config.apiKey, "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify({ sender: config.sender, to: [{ email: to }], subject: content.subject, htmlContent: content.html, textContent: content.text }),
      signal: AbortSignal.timeout(15000),
    });
    const data = await response.json().catch(() => null);
    if (!response.ok) throw brevoFailure(response.status, data?.code);
    if (typeof data?.messageId !== "string" || !data.messageId.trim()) throw emailError("EMAIL_DELIVERY_FAILED");
    return { messageId: data.messageId };
  } catch (error) {
    if (["TimeoutError", "AbortError"].includes(error?.name) || error instanceof TypeError) throw emailError("EMAIL_BREVO_CONNECTION_FAILED");
    throw classifyFailure(error);
  }
}

async function sendOtpEmail(to, code, purpose) {
  return sendWithBrevo(to, otpEmail(code, purpose));
}

const messages = {
  EMAIL_CONFIG_MISSING: "Email verification is not configured on this server. Please contact the administrator.",
  EMAIL_CONFIG_INVALID: "The server's email verification settings are invalid. Please contact the administrator.",
  EMAIL_SMTP_AUTH_FAILED: "The email provider could not authenticate this application. Please try again later or contact the administrator.",
  EMAIL_SMTP_CONNECTION_FAILED: "The server could not connect securely to the email provider. Please try again later.",
  EMAIL_DELIVERY_FAILED: "The email provider could not deliver the verification email. Check your email address and try again later.",
  EMAIL_BREVO_AUTH_FAILED: "The email provider rejected the server API key. Please contact the administrator.",
  EMAIL_BREVO_FORBIDDEN: "The email provider rejected the sender or API key permissions. Please contact the administrator.",
  EMAIL_BREVO_RATE_LIMITED: "The email provider rate or quota limit has been reached. Please try again later.",
  EMAIL_BREVO_CONNECTION_FAILED: "The server could not connect to the email provider. Please try again later.",
};
const configKeys = ["BREVO_API_KEY", "BREVO_SENDER_EMAIL", "BREVO_SENDER_NAME", "FRONTEND_URL", "APP_NAME", "SMTP_HOST", "SMTP_PORT", "SMTP_SECURE", "SMTP_USER", "SMTP_PASS", "SMTP_FROM"];
const providerErrors = new Set(["invalid_parameter", "missing_parameter", "out_of_range", "document_not_found", "duplicate_parameter", "method_not_allowed", "unauthorized", "permission_denied", "not_enough_credits", "account_under_validation", "rate_limit_exceeded", "bad_request"]);
const smtpCodes = new Set(["EAUTH", "ENOAUTH", "EOAUTH2", "ECONNECTION", "ESOCKET", "ETIMEDOUT", "EDNS", "ENOTFOUND", "EAI_AGAIN", "ECONNREFUSED", "ECONNRESET", "EHOSTUNREACH", "ETLS", "EREQUIRETLS", "EENVELOPE", "EMESSAGE", "EPROTOCOL"]);

function emailError(code, fields = []) {
  return Object.assign(new Error(messages[code]), { status: 503, code, fields: fields.filter((field) => configKeys.includes(field)) });
}

function brevoFailure(providerStatus, providerCode) {
  const providerError = providerErrors.has(providerCode) ? providerCode : undefined;
  const code = providerStatus === 401 ? "EMAIL_BREVO_AUTH_FAILED"
    : providerStatus === 429 || providerError === "not_enough_credits" ? "EMAIL_BREVO_RATE_LIMITED"
    : providerStatus === 403 || ["permission_denied", "account_under_validation"].includes(providerError) ? "EMAIL_BREVO_FORBIDDEN"
    : "EMAIL_DELIVERY_FAILED";
  return Object.assign(emailError(code), { providerStatus, providerError });
}

function validSender(from) {
  const address = /<([^<>]+)>$/.exec(from)?.[1] || from;
  return !/[\r\n]/.test(from) && !/[<>]/.test(address) && validEmail(address);
}

function frontendUrl() {
  let value = process.env.FRONTEND_URL?.trim();
  // Only local development and tests get a default. Deployment URLs are explicit.
  if (!value && [undefined, "development", "test"].includes(process.env.NODE_ENV)) value = "http://localhost:5173/";
  if (!value) throw emailError("EMAIL_CONFIG_MISSING", ["FRONTEND_URL"]);
  try {
    const url = new URL(value);
    const local = ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
    if (url.username || url.password || (url.protocol !== "https:" && !(local && url.protocol === "http:")) || (process.env.NODE_ENV === "production" && local)) throw new Error();
    url.search = ""; url.hash = "";
    return url;
  } catch { throw emailError("EMAIL_CONFIG_INVALID", ["FRONTEND_URL"]); }
}

function classifyFailure(error) {
  const smtpCode = smtpCodes.has(error?.smtpCode) ? error.smtpCode : smtpCodes.has(error?.code) ? error.code : undefined;
  const responseCode = Number.isInteger(error?.responseCode) && error.responseCode >= 100 && error.responseCode <= 599 ? error.responseCode : undefined;
  let code = Object.hasOwn(messages, error?.code) ? error.code : "EMAIL_DELIVERY_FAILED";
  if (["EAUTH", "ENOAUTH", "EOAUTH2"].includes(smtpCode) || [534, 535].includes(responseCode)) code = "EMAIL_SMTP_AUTH_FAILED";
  else if (["ECONNECTION", "ESOCKET", "ETIMEDOUT", "EDNS", "ENOTFOUND", "EAI_AGAIN", "ECONNREFUSED", "ECONNRESET", "EHOSTUNREACH", "ETLS", "EREQUIRETLS"].includes(smtpCode)) code = "EMAIL_SMTP_CONNECTION_FAILED";
  const command = /^(CONN|AUTH|MAIL|RCPT|DATA|STARTTLS|GREETING)(?:\s|$)/.exec(String(error?.command || ""))?.[1];
  const providerError = providerErrors.has(error?.providerError) ? error.providerError : undefined;
  const providerStatus = Number.isInteger(error?.providerStatus) && error.providerStatus >= 100 && error.providerStatus <= 599 ? error.providerStatus : undefined;
  return Object.assign(emailError(code, Array.isArray(error?.fields) ? error.fields : []), { smtpCode, responseCode, command, providerError, providerStatus });
}

function reportFailure(error, operation) {
  const safe = classifyFailure(error);
  console.error(JSON.stringify({
    event: "email_verification_failure",
    operation: ["configuration", "registration", "resend", "diagnostic"].includes(operation) ? operation : "email",
    code: safe.code, fields: safe.fields, smtpCode: safe.smtpCode,
    responseCode: safe.responseCode, command: safe.command,
    providerError: safe.providerError, providerStatus: safe.providerStatus,
    // Canonical message preserves the provider's meaning without copying addresses or secrets.
    providerMessage: safe.providerStatus ? safe.message : undefined,
  }));
  return safe;
}

function configuration() {
  if (["BREVO_API_KEY", "BREVO_SENDER_EMAIL", "BREVO_SENDER_NAME"].some((key) => process.env[key]?.trim())) {
    const config = brevoConfiguration();
    const frontend = frontendUrl();
    return { ...config, frontend, provider: "brevo" };
  }
  const read = (key) => String(process.env[key] || "").trim();
  const host = read("SMTP_HOST"), user = read("SMTP_USER"), pass = process.env.SMTP_PASS || "", from = read("SMTP_FROM");
  const missing = ["SMTP_HOST", "SMTP_FROM"].filter((key) => !read(key));
  if (Boolean(user) !== Boolean(pass.trim()) || host.toLowerCase() === "smtp.gmail.com") {
    if (!user) missing.push("SMTP_USER");
    if (!pass.trim()) missing.push("SMTP_PASS");
  }
  if (missing.length) throw emailError("EMAIL_CONFIG_MISSING", missing);
  const invalid = [];
  const port = Number(read("SMTP_PORT") || 587);
  const secureValue = read("SMTP_SECURE").toLowerCase();
  const secure = secureValue ? secureValue === "true" : port === 465;
  if (!Number.isInteger(port) || port < 1 || port > 65535) invalid.push("SMTP_PORT");
  if ((secureValue && !["true", "false"].includes(secureValue)) || (port === 465 && !secure) || (port === 587 && secure)) invalid.push("SMTP_SECURE");
  if (/[\s/:]/.test(host)) invalid.push("SMTP_HOST");
  if (!validSender(from)) invalid.push("SMTP_FROM");
  if (invalid.length) throw emailError("EMAIL_CONFIG_INVALID", invalid);
  const frontend = frontendUrl();
  return {
    frontend, from,
    transport: {
      host, port, secure,
      requireTLS: !secure,
      ...(user ? { auth: { user, pass } } : {}),
      connectionTimeout: 10000, greetingTimeout: 10000, socketTimeout: 15000,
    },
  };
}

function assertConfigured() {
  try { return configuration(); }
  catch (error) { throw reportFailure(error, "configuration"); }
}

async function verifyConnection() {
  const config = assertConfigured();
  if (config.provider === "brevo") return;
  const transporter = nodemailer.createTransport(config.transport);
  try { await transporter.verify(); }
  catch (error) { throw classifyFailure(error); }
  finally { transporter.close(); }
}

async function sendVerificationEmail(email, token, code) {
  const config = assertConfigured();
  config.frontend.hash = `verify-email?token=${token}`;
  const content = {
    subject: "Verify your GradeSense AI email address",
    text: `Welcome to GradeSense AI.\n\nVerify your email address to complete registration:\n${config.frontend.href}\n\nThis link expires in 30 minutes and can be used once. If you did not sign up, ignore this email.`,
    html: `<p>Welcome to GradeSense AI.</p><p><a href="${escapeHtml(config.frontend.href)}">Verify your email address</a> to complete registration.</p><p>This link expires in 30 minutes and can be used once. If you did not sign up, ignore this email.</p>`,
  };
  if (code) {
    const otp = otpEmail(code, "email_verification");
    content.text = `${otp.text}\n\nYou can also complete registration with this one-use link (expires in 30 minutes):\n${config.frontend.href}`;
    content.html = otp.html.replace("</body>", `<p style="text-align:center"><a href="${escapeHtml(config.frontend.href)}">Verify your email address</a> (link expires in 30 minutes).</p></body>`);
  }
  return sendContent(config, email, content);
}

async function sendContent(config, email, content) {
  if (config.provider === "brevo") return sendWithBrevo(email, content, config);
  const transporter = nodemailer.createTransport(config.transport);
  try {
    const result = await transporter.sendMail({
      from: config.from, to: email,
      ...content,
      disableFileAccess: true, disableUrlAccess: true,
    });
    if (!result.accepted?.length) throw emailError("EMAIL_DELIVERY_FAILED");
  } catch (error) {
    // Never expose SMTP credentials, server responses, or verification tokens.
    throw classifyFailure(error);
  } finally {
    transporter.close();
  }
}

module.exports = { assertConfigured, sendVerificationEmail, sendOtpEmail, verifyConnection, classifyFailure, reportFailure };
