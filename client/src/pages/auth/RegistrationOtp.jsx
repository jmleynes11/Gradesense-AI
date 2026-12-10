import { useEffect, useRef, useState } from "react";
import { api } from "../../services/api";
import BrandLogo from "../../components/BrandLogo";

export default function RegistrationOtp({ pending, onBack, onVerified }) {
  const [code, setCode] = useState("");
  const [error, setError] = useState(pending.sendError || "");
  const [notice, setNotice] = useState(pending.sendError ? "" : "A code was sent to your account email. Check your inbox and spam folder.");
  const [busy, setBusy] = useState(false);
  const [retryAt, setRetryAt] = useState(() => Date.now() + (pending.retryAfter || 0) * 1000);
  const [now, setNow] = useState(Date.now);
  const [verifyRetryAt, setVerifyRetryAt] = useState(0);
  const inFlight = useRef(false);
  const remaining = Math.max(0, Math.ceil((retryAt - now) / 1000));
  const verifyRemaining = Math.max(0, Math.ceil((verifyRetryAt - now) / 1000));

  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 250);
    return () => clearInterval(timer);
  }, []);

  function showFailure(err, operation) {
    if (err.status === 429) {
      if (operation === "send") setRetryAt(Date.now() + err.retryAfter * 1000);
      else setVerifyRetryAt(Date.now() + err.retryAfter * 1000);
      setNow(Date.now());
      setError(`Too many requests. Try again in ${err.retryAfter} seconds.`);
    } else if (err.status === 401) setError("Your registration verification expired or is complete. Use the link in your verification email or return to login to request a new email.");
    else if (err.status === 400 && operation === "verify") setError("Invalid or expired code");
    else if ((err.status >= 500 && !err.code) || err instanceof TypeError || ["TimeoutError", "AbortError"].includes(err.name)) setError("Unable to complete the request. Please try again later.");
    else setError(err.message);
  }

  async function submit(event) {
    event.preventDefault();
    if (inFlight.current || verifyRemaining || !/^\d{6}$/.test(code)) return;
    inFlight.current = true; setBusy(true); setError(""); setNotice("");
    try { await api.verifyRegistrationOtp(pending.pendingToken, code); onVerified(); }
    catch (err) { showFailure(err, "verify"); }
    finally { inFlight.current = false; setBusy(false); }
  }

  async function resend() {
    if (inFlight.current || remaining) return;
    inFlight.current = true; setBusy(true); setError(""); setNotice("");
    try {
      const data = await api.sendRegistrationOtp(pending.pendingToken);
      setRetryAt(Date.now() + data.retryAfter * 1000); setNow(Date.now()); setCode("");
      setNotice("A new code was sent. Use the most recent email.");
    } catch (err) { showFailure(err, "send"); }
    finally { inFlight.current = false; setBusy(false); }
  }

  return (
    <main className="grid min-h-screen place-items-center bg-[#F8F9FB] p-4">
      <form className="premium-card-elevated w-full max-w-md p-7" onSubmit={submit}>
        <BrandLogo variant="compact" className="mb-5 h-auto w-full max-w-[260px]" />
        <h1 className="text-2xl font-black text-slate-950">Check your email</h1>
        <p className="mt-3 text-sm text-slate-600">Enter your registration code or use the link in your verification email. The code expires in {pending.expiresInMinutes} minutes. This verification step expires after {pending.pendingExpiresInMinutes} minutes.</p>
        {notice && <p role="status" className="mt-3 text-sm text-slate-700">{notice}</p>}
        {error && <p role="alert" className="mt-3 rounded-lg bg-red-50 p-3 text-sm text-red-700">{error}</p>}
        <label className="label mt-5">Verification code
          <input className="field text-center font-mono text-2xl tracking-widest" name="code" type="text" inputMode="numeric" autoComplete="one-time-code" maxLength={6} pattern="[0-9]{6}" value={code} onChange={(event) => setCode(event.target.value.replace(/\D/g, "").slice(0, 6))} disabled={busy} autoFocus required />
        </label>
        <button className="btn-primary mt-5 w-full" type="submit" disabled={busy || code.length !== 6 || verifyRemaining > 0} aria-busy={busy}>{busy ? "Please wait..." : verifyRemaining > 0 ? `Try verification in ${verifyRemaining}s` : "Complete registration"}</button>
        <button className="mt-4 w-full text-sm font-bold text-brand-700 disabled:text-slate-500" type="button" disabled={busy || remaining > 0} onClick={resend}>{remaining > 0 ? `Resend code in ${remaining}s` : "Resend code"}</button>
        <button className="mt-4 w-full text-sm text-slate-600" type="button" disabled={busy} onClick={onBack}>Return to login</button>
      </form>
    </main>
  );
}
