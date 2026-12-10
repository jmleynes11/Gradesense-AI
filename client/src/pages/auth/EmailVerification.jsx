import { useEffect, useRef, useState } from "react";
import { LoaderCircle } from "lucide-react";
import { api } from "../../services/api";
import ResendVerification from "./ResendVerification";

export default function EmailVerification({ onLogin }) {
  const [token] = useState(() => new URLSearchParams(window.location.hash.split("?")[1] || "").get("token") || "");
  const [status, setStatus] = useState(/^[a-f0-9]{64}$/.test(token) ? "pending" : "invalid");
  const [message, setMessage] = useState("This verification link is invalid or has already been used. Request a new verification email.");
  const [attempt, setAttempt] = useState(0);
  const request = useRef(null);

  useEffect(() => {
    if (!/^[a-f0-9]{64}$/.test(token)) return;
    let active = true;
    // Reuse the request when React StrictMode repeats effect setup.
    if (!request.current) request.current = api.verifyEmail(token);
    request.current.then((data) => {
      if (!active) return;
      setStatus("success"); setMessage(data.message);
      window.history.replaceState(null, "", `${window.location.pathname}${window.location.search}#verify-email`);
    }).catch((err) => {
      if (!active) return;
      setStatus(err.code === "VERIFICATION_EXPIRED" ? "expired" : err.code === "INVALID_VERIFICATION_TOKEN" ? "invalid" : "error");
      setMessage(err.status || err.code ? err.message : "Unable to verify your email. Check your connection and try again.");
    });
    return () => { active = false; };
  }, [token, attempt]);

  function retry() {
    if (status !== "error") return;
    request.current = null; setStatus("pending"); setAttempt((value) => value + 1);
  }

  return (
    <div>
      <h2 className="text-lg font-bold text-slate-950">Verify your email</h2>
      {status === "pending" ? (
        <p className="mt-4 flex items-center gap-2 text-sm text-slate-600" role="status">
          <LoaderCircle className="animate-spin text-[#FF6B00] motion-reduce:animate-none" size={18} aria-hidden="true" />Verifying your email...
        </p>
      ) : (
        <p className={`mt-4 rounded-lg border p-3 text-sm ${status === "success" ? "border-[#FFE4CC] bg-[#FFF3E8] text-slate-700" : "border-red-200 bg-red-50 text-red-700"}`} role={status === "success" ? "status" : "alert"}>{message}</p>
      )}
      {status === "error" && <button className="btn-secondary mt-4 w-full px-3 py-2" type="button" onClick={retry}>Try verification again</button>}
      {["expired", "invalid", "error"].includes(status) && <ResendVerification />}
      <button className="btn-primary mt-5 w-full px-3 py-3" type="button" onClick={onLogin}>Return to Login</button>
    </div>
  );
}
