const { test, mock } = require("node:test");
const assert = require("node:assert/strict");
const tls = require("node:tls");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { execFileSync, execFile } = require("node:child_process");
const { promisify } = require("node:util");
const nodemailer = require("nodemailer");
const emailService = require("../services/emailService");
const { createVerification } = require("../utils/emailVerification");

test("the real Nodemailer transport authenticates and delivers over trusted TLS; preflight sends no email", async (context) => {
  const openssl = process.platform === "win32" ? "C:/Program Files/Git/usr/bin/openssl.exe" : "openssl";
  try { execFileSync(openssl, ["version"], { stdio: "ignore" }); }
  catch { context.skip("OpenSSL is required to create the temporary localhost test certificate."); return; }
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "gradesense-smtp-test-"));
  const certPath = path.join(directory, "cert.pem"), keyPath = path.join(directory, "key.pem");
  const keys = ["FRONTEND_URL", "SMTP_HOST", "SMTP_PORT", "SMTP_SECURE", "SMTP_USER", "SMTP_PASS", "SMTP_FROM", "NODE_ENV", "BREVO_API_KEY", "BREVO_SENDER_EMAIL", "BREVO_SENDER_NAME"];
  const previous = Object.fromEntries(keys.map((key) => [key, process.env[key]]));
  const sockets = new Set(), messages = [];
  let server, authFails = false, recipientFails = false;
  try {
    execFileSync(openssl, ["req", "-x509", "-newkey", "rsa:2048", "-nodes", "-days", "1", "-subj", "/CN=localhost", "-addext", "subjectAltName=DNS:localhost,IP:127.0.0.1", "-keyout", keyPath, "-out", certPath], { stdio: "ignore" });
    const certificate = fs.readFileSync(certPath);
    server = tls.createServer({ key: fs.readFileSync(keyPath), cert: certificate }, (socket) => {
      sockets.add(socket); socket.on("close", () => sockets.delete(socket)); socket.on("error", () => {});
      socket.setEncoding("utf8"); socket.write("220 localhost SMTP test\r\n");
      let buffer = "", data = null;
      socket.on("data", (chunk) => {
        buffer += chunk;
        let end;
        while ((end = buffer.indexOf("\r\n")) !== -1) {
          const line = buffer.slice(0, end); buffer = buffer.slice(end + 2);
          if (data !== null) {
            if (line === ".") { messages.push(data.join("\r\n")); data = null; socket.write("250 Queued\r\n"); }
            else data.push(line);
          } else if (/^EHLO /.test(line)) socket.write("250-localhost\r\n250-AUTH PLAIN\r\n250 8BITMIME\r\n");
          else if (/^AUTH PLAIN /.test(line)) {
            const credentials = Buffer.from(line.slice(11), "base64").toString("utf8").split("\0");
            socket.write(authFails || credentials.at(-2) !== "local-test-user" || credentials.at(-1) !== "local-test-pass" ? "535 5.7.8 Authentication rejected\r\n" : "235 Authenticated\r\n");
          } else if (/^MAIL FROM:/.test(line)) socket.write("250 Sender accepted\r\n");
          else if (/^RCPT TO:/.test(line)) socket.write(recipientFails ? "550 Recipient rejected\r\n" : "250 Recipient accepted\r\n");
          else if (line === "DATA") { data = []; socket.write("354 End with dot\r\n"); }
          else if (line === "QUIT") socket.end("221 Bye\r\n");
          else socket.write("250 OK\r\n");
        }
      });
    });
    server.listen(0, "127.0.0.1");
    await new Promise((resolve, reject) => { server.once("listening", resolve); server.once("error", reject); });
    Object.assign(process.env, {
      BREVO_API_KEY: "", BREVO_SENDER_EMAIL: "", BREVO_SENDER_NAME: "",
      NODE_ENV: "test", FRONTEND_URL: "http://localhost:5173/", SMTP_HOST: "127.0.0.1", SMTP_PORT: String(server.address().port),
      SMTP_SECURE: "true", SMTP_USER: "local-test-user", SMTP_PASS: "local-test-pass", SMTP_FROM: "GradeSense AI <no-reply@example.test>",
    });
    const createTransport = nodemailer.createTransport.bind(nodemailer);
    // Trust only this generated certificate; certificate validation stays enabled.
    mock.method(nodemailer, "createTransport", (options) => createTransport({ ...options, tls: { ca: certificate } }));
    await emailService.verifyConnection(); assert.equal(messages.length, 0);
    const diagnostic = await promisify(execFile)(process.execPath, [path.join(__dirname, "../utils/diagnoseEmail.js")], {
      cwd: path.join(__dirname, "../.."), env: { ...process.env, NODE_EXTRA_CA_CERTS: certPath }, timeout: 15000,
    });
    assert.match(diagnostic.stdout, /"smtp_connection_and_authentication","status":"ok"/);
    assert.equal(diagnostic.stdout.includes("local-test-pass"), false); assert.equal(messages.length, 0);
    const verification = createVerification();
    await emailService.sendVerificationEmail("controlled@example.test", verification.token);
    assert.equal(messages.length, 1);
    const delivered = messages[0].replace(/=\r\n/g, "").replace(/=3D/g, "=");
    assert.ok(delivered.includes(`http://localhost:5173/#verify-email?token=${verification.token}`));
    assert.ok(delivered.includes("To: controlled@example.test"));
    assert.ok(delivered.includes("Subject: Verify your GradeSense AI email address"));
    authFails = true;
    await assert.rejects(emailService.verifyConnection(), (error) => error.code === "EMAIL_SMTP_AUTH_FAILED" && error.responseCode === 535);
    authFails = false; recipientFails = true;
    await assert.rejects(emailService.sendVerificationEmail("rejected@example.test", verification.token), (error) => error.code === "EMAIL_DELIVERY_FAILED");
    assert.equal(messages.length, 1);
  } finally {
    mock.restoreAll();
    for (const key of keys) { if (previous[key] === undefined) delete process.env[key]; else process.env[key] = previous[key]; }
    for (const socket of sockets) socket.destroy();
    if (server?.listening) await new Promise((resolve) => server.close(resolve));
    for (const file of [certPath, keyPath]) if (fs.existsSync(file)) fs.unlinkSync(file);
    fs.rmdirSync(directory);
  }
});
