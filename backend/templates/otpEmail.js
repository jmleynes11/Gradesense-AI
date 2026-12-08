const { OTP_TTL_MINUTES } = require("../config/otp");

const purposes = {
  login: { subject: "sign-in code", explanation: "Use this code to finish signing in to your account." },
  email_verification: { subject: "verification code", explanation: "Use this code to verify your email address and complete your GradeSense AI registration." },
  password_reset: { subject: "password reset code", explanation: "Use this code to reset your password." },
};

function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, (character) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[character]);
}

function otpEmail(code, purpose, appName = process.env.APP_NAME || "GradeSense AI") {
  const content = purposes[purpose];
  if (!content) throw new Error("Unsupported OTP purpose");
  const app = escapeHtml(appName), safeCode = escapeHtml(code), explanation = escapeHtml(content.explanation);
  const expiry = `This code expires in ${OTP_TTL_MINUTES} minutes.`;
  const security = "Never share this code with anyone. Our staff will never ask for it. If you did not request this email, ignore it.";
  return {
    subject: `Your ${appName} ${content.subject}`,
    text: `${appName}\n\nHello,\n${content.explanation}\n\n${code}\n\n${expiry}\n\n${security}\n\n${appName}\nThis is an automated message, do not reply.`,
    html: `<!doctype html>
<html lang="en"><head><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="color-scheme" content="light"><title>${app}</title></head>
<body style="margin:0;padding:0;background-color:#f1f3f5;color:#17212f;font-family:Arial,sans-serif;">
<div style="display:none;max-height:0;overflow:hidden;opacity:0;">Your ${escapeHtml(content.subject)} expires in ${OTP_TTL_MINUTES} minutes.</div>
<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background-color:#f1f3f5;"><tr><td align="center" style="padding:24px 12px;">
<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:600px;background-color:#ffffff;border:1px solid #dbe1e8;border-radius:12px;color:#17212f;">
<tr><td style="padding:28px 24px 16px;font-size:22px;font-weight:bold;">${app}</td></tr>
<tr><td style="padding:0 24px;font-size:16px;line-height:1.6;">Hello,<br>${explanation}</td></tr>
<tr><td style="padding:24px;"><table role="presentation" width="100%" cellspacing="0" cellpadding="0"><tr><td align="center" style="padding:20px 8px;background-color:#edf2ff;color:#172554;border:1px solid #ccd6f6;border-radius:8px;font-size:32px;font-weight:bold;font-family:Consolas,'Courier New',monospace;letter-spacing:6px;">${safeCode}</td></tr></table></td></tr>
<tr><td style="padding:0 24px 16px;font-size:16px;line-height:1.6;">${expiry}</td></tr>
<tr><td style="padding:0 24px 24px;font-size:14px;line-height:1.6;">${security}</td></tr>
<tr><td style="padding:20px 24px;border-top:1px solid #dbe1e8;color:#526071;font-size:12px;line-height:1.6;">${app}<br>This is an automated message, do not reply.</td></tr>
</table></td></tr></table></body></html>`,
  };
}

module.exports = { otpEmail, escapeHtml };
