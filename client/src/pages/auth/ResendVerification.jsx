import { useRef, useState } from "react";
import { api } from "../../services/api";
import { validEmail } from "../../services/signupValidation";

export default function ResendVerification({ email = "" }) {
  const [address, setAddress] = useState(email);
  const [sending, setSending] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const pending = useRef(false);

  async function resend() {
    if (pending.current) return;
    setError(""); setMessage("");
    if (!validEmail(address.trim())) {
      setError("Enter a valid email address.");
      return;
    }
    pending.current = true; setSending(true);
    try {
      const data = await api.resendVerification(address.trim().toLowerCase());
      setMessage(data.message);
    } catch (err) {
      setError(err.status || err.code ? err.message : "Unable to request a verification email. Check your connection and try again.");
    } finally {
      pending.current = false; setSending(false);
    }
  }

  return (
    <div className="mt-4 rounded-lg border border-[#FFE4CC] bg-[#FFF3E8] p-4">
      <label className="label">Verification email address
        <input className="field" type="email" autoComplete="email" value={address} onChange={(event) => setAddress(event.target.value)} disabled={sending} />
      </label>
      <button className="btn-secondary mt-3 w-full px-3 py-2 disabled:cursor-wait" type="button" onClick={resend} disabled={sending} aria-busy={sending}>
        {sending ? "Sending..." : "Resend verification email"}
      </button>
      {message && <p className="mt-3 text-sm text-slate-700" role="status">{message}</p>}
      {error && <p className="mt-3 text-sm text-red-700" role="alert">{error}</p>}
    </div>
  );
}
