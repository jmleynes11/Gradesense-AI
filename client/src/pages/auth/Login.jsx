import { useRef, useState } from "react";
import { useAuth } from "../../context/AuthContext";
import { Bot, Eye, EyeOff, GraduationCap, LoaderCircle, ShieldCheck } from "lucide-react";
import BrandLogo from "../../components/BrandLogo";
import { AGREEMENT_REQUIRED_MESSAGE, signupValidationError } from "../../services/signupValidation";
import EmailVerification from "./EmailVerification";
import ResendVerification from "./ResendVerification";
import RegistrationOtp from "./RegistrationOtp";

export default function Login({ onVerificationReturn } = {}) {
  const { login, register } = useAuth();
  const [mode, setMode] = useState(() => window.location.hash.startsWith("#verify-email") ? "verify" : window.location.hash === "#signup" ? "register" : "login");
  const [form, setForm] = useState({ firstName: "", lastName: "", email: "", password: "", confirmPassword: "", role: "teacher", studentNumber: "", agreementAccepted: false });
  const [error, setError] = useState("");
  const [isLoggingIn, setIsLoggingIn] = useState(false);
  const [isRegistering, setIsRegistering] = useState(false);
  const [verificationNotice, setVerificationNotice] = useState(null);
  const submissionPending = useRef(false);
  const [passwordVisible, setPasswordVisible] = useState(false);
  const [confirmPasswordVisible, setConfirmPasswordVisible] = useState(false);
  const [pending, setPending] = useState(null);

  async function submit(event) {
    event.preventDefault();
    if (submissionPending.current || mode === "verify") return;
    setError("");
    setVerificationNotice(null);
    if (mode === "register") {
      const validationError = signupValidationError(form);
      if (validationError) {
        setError(validationError);
        return;
      }
    }
    const isLogin = mode === "login";
    let loginSucceeded = false;
    submissionPending.current = true;
    if (isLogin) {
      setIsLoggingIn(true);
    } else setIsRegistering(true);
    try {
      if (isLogin) {
        await login({ email: form.email, password: form.password });
        loginSucceeded = true;
      }
      else {
        const data = await register({ ...form, firstName: form.firstName.trim(), lastName: form.lastName.trim(), email: form.email.trim().toLowerCase() });
        setVerificationNotice({ email: data.email, message: data.message });
        setForm((current) => ({ ...current, email: data.email, password: "", confirmPassword: "" }));
        setMode("login");
        if (data.pendingToken) setPending({ ...data, sendError: data.emailSent === false ? data.message : "" });
      }
    } catch (err) {
      if (!isLogin && err.code === "REGISTRATION_PENDING_VERIFICATION") {
        setVerificationNotice({ email: form.email.trim().toLowerCase(), message: err.message });
        setMode("login");
      }
      else if (!isLogin && (["API_UNAVAILABLE", "API_CORS_BLOCKED"].includes(err.code) || ["TimeoutError", "AbortError"].includes(err.name) || err instanceof TypeError)) {
        setError(err.code ? err.message : "Unable to reach the registration server. Check your connection and try again.");
        setVerificationNotice({ email: form.email.trim().toLowerCase(), message: "If your account was created before the connection failed, request another verification email below. Retrying registration will not replace your account." });
      }
      else if (isLogin && err.code === "EMAIL_VERIFICATION_REQUIRED") setVerificationNotice({ email: form.email, message: err.message });
      else if (isLogin && ["TimeoutError", "AbortError"].includes(err.name)) setError("Login timed out. Please try again.");
      else if (isLogin && (err instanceof TypeError || (err.status >= 500 && !err.code))) setError("Unable to log in right now. Check your connection and try again.");
      else setError(err.message);
    } finally {
      // AuthProvider switches to the role dashboard on success; stay busy until then.
      if (isLogin && !loginSucceeded) {
        submissionPending.current = false;
        setIsLoggingIn(false);
      } else if (!isLogin) {
        submissionPending.current = false;
        setIsRegistering(false);
      }
    }
  }

  if (pending) return <RegistrationOtp pending={pending} onBack={() => setPending(null)} onVerified={() => {
    setPending(null);
    setVerificationNotice({ email: pending.email, message: "Registration is complete. Log in with your email and password." });
  }} />;

  return (
    <main className="auth-layout grid min-h-screen gap-4 p-4 lg:h-dvh lg:min-h-0 lg:grid-cols-[minmax(0,1fr)_minmax(420px,0.8fr)] lg:grid-rows-[minmax(0,1fr)] lg:overflow-hidden lg:p-6">
      <section className="auth-intro hidden flex-col gap-8 overflow-hidden rounded-3xl border border-orange-100 p-8 lg:flex lg:min-h-0 lg:overflow-y-auto xl:p-12">
        <BrandLogo variant="compact" className="h-auto w-full max-w-[640px] shrink-0 mix-blend-multiply" />
        <div className="max-w-2xl pb-1">
          <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-brand-700">AI-powered academic assessment platform</p>
          <h2 className="mt-4 text-4xl font-semibold leading-tight tracking-tight text-slate-900 xl:text-5xl">Assess faster. Feedback smarter. Improve learning outcomes.</h2>
          <p className="mt-5 max-w-xl text-base leading-7 text-slate-600">A modern grading and feedback workspace for teachers, students, and academic administrators.</p>
          <div className="mt-8 grid gap-3 md:grid-cols-3">
            {[[Bot, "AI quiz generation"], [GraduationCap, "Student progress"], [ShieldCheck, "Teacher authority"]].map(([Icon, text]) => (
              <div className="auth-feature rounded-xl border border-orange-100 p-4" key={text}>
                <Icon className="text-[#FF6B00]" size={22} />
                <p className="mt-3 text-xs font-semibold leading-5 text-slate-700">{text}</p>
              </div>
            ))}
          </div>
        </div>
      </section>
      <section className="flex min-h-[calc(100dvh-2rem)] min-w-0 flex-col items-center py-4 lg:min-h-0 lg:overflow-y-auto lg:px-4">
        <form className="premium-card-elevated auth-card my-auto w-full max-w-md shrink-0 p-6 sm:p-8" autoComplete={mode === "login" ? "off" : undefined} onSubmit={submit}>
        <div className="mb-7">
          <BrandLogo variant="compact" className="mb-6 h-auto w-full lg:hidden" />
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">Welcome to GradeSense <span className="text-brand-700">AI</span></h1>
          <p className="mt-2 text-sm leading-6 text-slate-600">{mode === "verify" ? "Complete your email verification." : "Sign in to your assessment workspace."}</p>
        </div>
        {mode === "verify" ? <EmailVerification onLogin={() => { window.history.replaceState(null, "", `${window.location.pathname}${window.location.search}`); setMode("login"); onVerificationReturn?.(); }} /> : (
        <>
        {verificationNotice && (
          <div className="mt-4" role="status">
            <p className="rounded-lg border border-[#FFE4CC] bg-[#FFF3E8] p-3 text-sm text-slate-700">{verificationNotice.message}</p>
            <ResendVerification key={verificationNotice.email} email={verificationNotice.email} />
          </div>
        )}
        {error && <p role="alert" className="mt-4 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700">{error}</p>}
        {mode === "register" && (
          <>
            <label className="label mt-4">First Name<input className="field" name="firstName" autoComplete="given-name" value={form.firstName} onChange={(e) => setForm({ ...form, firstName: e.target.value })} required /></label>
            <label className="label mt-4">Last Name<input className="field" name="lastName" autoComplete="family-name" value={form.lastName} onChange={(e) => setForm({ ...form, lastName: e.target.value })} required /></label>
          </>
        )}
        <label className="label mt-4">Email<input className="field" type={mode === "register" ? "email" : "text"} autoComplete={mode === "login" ? "off" : undefined} placeholder={mode === "login" ? "Enter your email" : undefined} value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} required={mode === "register"} /></label>
        <label className="label mt-4">Password
          <span className="relative block">
            <input className="field pr-10" type={passwordVisible ? "text" : "password"} autoComplete={mode === "login" ? "off" : undefined} placeholder={mode === "login" ? "Enter your password" : undefined} value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} required={mode === "register"} minLength={mode === "register" ? 8 : undefined} />
            <button aria-label={passwordVisible ? "Hide password" : "Show password"} className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-500 hover:text-slate-800" onClick={() => setPasswordVisible((visible) => !visible)} type="button">
              {passwordVisible ? <EyeOff size={18} /> : <Eye size={18} />}
            </button>
          </span>
        </label>
        {mode === "register" && (
          <label className="label mt-4">Confirm Password
            <span className="relative block">
              <input className="field pr-10" name="confirmPassword" autoComplete="new-password" type={confirmPasswordVisible ? "text" : "password"} value={form.confirmPassword} onChange={(e) => setForm({ ...form, confirmPassword: e.target.value })} required />
              <button aria-label={confirmPasswordVisible ? "Hide confirm password" : "Show confirm password"} className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-500 hover:text-slate-800" onClick={() => setConfirmPasswordVisible((visible) => !visible)} type="button">
                {confirmPasswordVisible ? <EyeOff size={18} /> : <Eye size={18} />}
              </button>
            </span>
          </label>
        )}
        {mode === "register" && (
          <label className="label mt-4">Role<select className="field" value={form.role} onChange={(e) => setForm({ ...form, role: e.target.value })} required>
            <option value="teacher">Teacher</option>
            <option value="student">Student</option>
          </select></label>
        )}
        {mode === "register" && form.role === "student" && (
          <label className="label mt-4">Student Number<input className="field" value={form.studentNumber} onChange={(e) => setForm({ ...form, studentNumber: e.target.value })} required /></label>
        )}
        {mode === "register" && (
          <div className="mt-4 flex items-start gap-2 text-sm text-slate-600">
            <input id="signup-agreement" className="mt-1 accent-[#FF6B00]" type="checkbox" name="agreementAccepted" checked={form.agreementAccepted} onInvalid={(event) => event.currentTarget.setCustomValidity(AGREEMENT_REQUIRED_MESSAGE)} onChange={(event) => {
              event.currentTarget.setCustomValidity("");
              setForm({ ...form, agreementAccepted: event.target.checked });
            }} required />
            <label htmlFor="signup-agreement">I have read and agree to the <a className="font-bold text-brand-700 underline" href="/legal/terms-and-conditions.html" target="_blank" rel="noopener noreferrer">Terms and Conditions</a> and <a className="font-bold text-brand-700 underline" href="/legal/privacy-policy.html" target="_blank" rel="noopener noreferrer">Privacy Policy</a>.</label>
          </div>
        )}
        <button className="btn-primary mt-5 w-full px-3 py-3 disabled:cursor-wait" type="submit" disabled={isLoggingIn || isRegistering} aria-busy={isLoggingIn || isRegistering}>
          {mode === "login" ? (
            <span className="relative inline-flex items-center">
              <span aria-hidden="true" className={`absolute right-full mr-2 grid h-5 w-5 place-items-center rounded-full bg-white transition-[opacity,transform] duration-200 motion-reduce:transition-none ${isLoggingIn ? "scale-100 opacity-100" : "scale-75 opacity-0"}`}>
                <LoaderCircle className={`text-[#FF6B00] motion-reduce:animate-none ${isLoggingIn ? "animate-spin" : ""}`} size={16} />
              </span>
              <span aria-live="polite">{isLoggingIn ? "Logging in..." : "Login"}</span>
            </span>
          ) : isRegistering ? "Registering..." : "Register"}
        </button>
        <button className="mt-3 w-full text-sm font-bold text-brand-700" disabled={isLoggingIn || isRegistering} onClick={() => { if (!submissionPending.current) { setMode(mode === "login" ? "register" : "login"); setError(""); setVerificationNotice(null); } }} type="button">
          {mode === "login" ? "Create teacher or student account" : "Use existing account"}
        </button>
        </>
        )}
      </form>
      </section>
    </main>
  );
}
