const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const compiled = new Map();
async function mount(file, { hash = "", api = {}, auth = {}, props = {}, entry } = {}) {
  if (!compiled.has(file)) {
    const { transformWithOxc } = await import("../../client/node_modules/vite/dist/node/index.js");
    const source = fs.readFileSync(path.join(__dirname, "../../client/src", file), "utf8")
      .replace(/^import .*;\r?\n/gm, "").replace(/export default function/g, "function").replace(/export function/g, "function");
    compiled.set(file, (await transformWithOxc(source, file, { jsx: { runtime: "classic", pragma: "h" } })).code);
  }
  const state = [], effects = [], history = [], calls = [], listeners = new Map();
  let index = 0, dirty = false, pendingEffects = [], tree;
  const validation = await import("../../client/src/services/signupValidation.js");
  const dependencies = {
    h: (type, props, ...children) => ({ type, props: props || {}, children: children.flat(Infinity) }),
    React: { Fragment: "Fragment" }, ...validation,
    api: {
      verifyEmail: async (token) => { calls.push(["verify", token]); return { message: "Email verified successfully. You can now log in." }; },
      resendVerification: async (email) => { calls.push(["resend", email]); return { message: "Check your inbox and spam folder." }; },
      register: async (body) => { calls.push(["register", body]); return { verificationRequired: true, email: body.email, message: "Check your inbox." }; },
      ...api,
    },
    useAuth: () => auth,
    useState(initial) {
      const id = index++;
      if (!(id in state)) state[id] = typeof initial === "function" ? initial() : initial;
      return [state[id], (next) => { state[id] = typeof next === "function" ? next(state[id]) : next; dirty = true; }];
    },
    useRef(initial) { const id = index++; return state[id] || (state[id] = { current: initial }); },
    useEffect(callback, deps) {
      const id = index++, previous = effects[id];
      if (!previous || deps.some((value, key) => !Object.is(value, previous.deps[key]))) pendingEffects.push(() => {
        previous?.cleanup?.(); effects[id] = { deps, callback, cleanup: callback() };
      });
    },
    useMemo: (callback) => callback(), createContext: () => ({ Provider: "Provider" }),
    localStorage: { getItem: () => null, setItem: (...args) => calls.push(["store", ...args]), removeItem() {} },
    sessionStorage: { getItem: () => "true" },
    window: { location: { hash, pathname: "/app/", search: "" }, history: { replaceState: (...args) => history.push(args[2]) }, addEventListener: (name, callback) => listeners.set(name, callback), removeEventListener: (name) => listeners.delete(name) },
  };
  for (const name of ["BrandLogo", "Bot", "Eye", "EyeOff", "GraduationCap", "LoaderCircle", "ShieldCheck", "EmailVerification", "ResendVerification", "RegistrationOtp"]) dependencies[name] = name;
  if (file === "App.jsx") {
    const source = fs.readFileSync(path.join(__dirname, "../../client/src/App.jsx"), "utf8");
    for (const [, name] of source.matchAll(/^import (\w+) from/gm)) dependencies[name] = name;
  }
  const name = entry || (file.includes("AuthContext") ? "AuthProvider" : path.basename(file, ".jsx"));
  const Component = new Function(...Object.keys(dependencies), `${compiled.get(file)}; return ${name};`)(...Object.values(dependencies));
  function render() {
    dirty = false; index = 0; pendingEffects = []; tree = Component(props);
    for (const effect of pendingEffects) effect();
  }
  async function flush() { for (let i = 0; i < 12; i++) { await Promise.resolve(); if (dirty) render(); } }
  const nodes = (node = tree) => !node || typeof node !== "object" ? [] : [node, ...node.children.flatMap((child) => nodes(child))];
  const text = (node) => node && typeof node === "object" ? node.children.map(text).join("") : typeof node === "boolean" ? "" : String(node ?? "");
  const find = (predicate) => nodes().find(predicate);
  const button = (label) => find((node) => node.type === "button" && text(node) === label);
  const replayEffects = () => { for (const effect of effects) if (effect) { effect.cleanup?.(); effect.cleanup = effect.callback(); } };
  render();
  if (file === "pages/auth/Login.jsx" && !hash.startsWith("#verify-email")) {
    find((node) => node.type === "input" && (node.props.type === "email" || node.props.placeholder === "Enter your email")).props.onChange({ target: { value: "teacher@gradesense.test" } }); render();
    find((node) => node.type === "input" && node.props.type === "password" && !node.props.name).props.onChange({ target: { value: "password123" } }); render();
  }
  const navigate = (hash) => { dependencies.window.location.hash = hash; listeners.get("hashchange")?.(); render(); };
  return { render, flush, find, button, text, calls, history, replayEffects, navigate, get tree() { return tree; } };
}

test("public signup shows the check-inbox notice and resend control without starting a session", async () => {
  const provider = await mount("context/AuthContext.jsx");
  const data = await provider.tree.props.value.register({ email: "ana@example.test" });
  assert.equal(data.verificationRequired, true);
  assert.equal(provider.calls.some(([name]) => name === "store"), false);
  assert.equal(provider.tree.props.value.user, null);
  let resolve;
  const registrations = [];
  const view = await mount("pages/auth/Login.jsx", { hash: "#signup", auth: {
    register: (body) => { registrations.push(body); return new Promise((done) => { resolve = done; }); },
  } });
  for (const [name, value] of [["firstName", "Ana"], ["lastName", "Santos"], ["confirmPassword", "password123"]]) {
    view.find((node) => node.props.name === name).props.onChange({ target: { value } }); view.render();
  }
  view.find((node) => node.props.name === "agreementAccepted").props.onChange({ currentTarget: { setCustomValidity() {} }, target: { checked: true } }); view.render();
  const submit = view.find((node) => node.type === "form").props.onSubmit;
  const pending = submit({ preventDefault() {} }); await submit({ preventDefault() {} }); view.render();
  assert.equal(registrations.length, 1); assert.equal(view.button("Registering...").props.disabled, true);
  resolve({ verificationRequired: true, email: "teacher@gradesense.test", message: "Check your inbox." });
  await pending; view.render();
  assert.equal(view.button("Login").props.disabled, false);
  assert.ok(view.find((node) => node.type === "p" && view.text(node) === "Check your inbox."));
  assert.equal(view.find((node) => node.type === "ResendVerification").props.email, "teacher@gradesense.test");
  assert.equal(view.find((node) => node.type === "input" && node.props.type === "password").props.value, "");
});

test("unverified login shows the resend control and restores the existing Login button", async () => {
  const view = await mount("pages/auth/Login.jsx", { auth: { login: async () => { throw Object.assign(new Error("Please verify your email."), { status: 403, code: "EMAIL_VERIFICATION_REQUIRED" }); } } });
  await view.find((node) => node.type === "form").props.onSubmit({ preventDefault() {} }); view.render();
  assert.equal(view.button("Login").props.disabled, false);
  assert.equal(view.find((node) => node.type === "ResendVerification").props.email, "teacher@gradesense.test");
  assert.ok(view.find((node) => node.type === "p" && view.text(node) === "Please verify your email."));
});

test("new registration opens OTP verification and returns to password login after verification without storing a session", async () => {
  const challenge = { verificationRequired: true, pendingToken: "registration-only", email: "teacher@gradesense.test", emailSent: true, expiresInMinutes: 5, pendingExpiresInMinutes: 15, retryAfter: 60 };
  const provider = await mount("context/AuthContext.jsx", { api: { register: async () => challenge } });
  const view = await mount("pages/auth/Login.jsx", { hash: "#signup", auth: provider.tree.props.value });
  for (const [name, value] of [["firstName", "Ana"], ["lastName", "Santos"], ["confirmPassword", "password123"]]) {
    view.find((node) => node.props.name === name).props.onChange({ target: { value } }); view.render();
  }
  view.find((node) => node.props.name === "agreementAccepted").props.onChange({ currentTarget: { setCustomValidity() {} }, target: { checked: true } }); view.render();
  await view.find((node) => node.type === "form").props.onSubmit({ preventDefault() {} }); view.render();
  const otp = view.find((node) => node.type === "RegistrationOtp");
  assert.equal(otp.props.pending.pendingToken, "registration-only");
  assert.equal(provider.calls.some(([name]) => name === "store"), false);
  assert.equal(provider.tree.props.value.user, null);
  otp.props.onVerified(); view.render();
  assert.ok(view.button("Login"));
  assert.equal(view.find((node) => node.props.placeholder === "Enter your password").props.value, "");
  assert.match(view.text(view.tree), /Registration is complete/);
  assert.equal(provider.calls.some(([name]) => name === "store"), false);
});

test("duplicate pending signup and lost registration responses expose recovery controls", async () => {
  for (const failure of [Object.assign(new Error("An account with this email is awaiting verification."), { status: 409, code: "REGISTRATION_PENDING_VERIFICATION" }), new TypeError("Failed to fetch")]) {
    const view = await mount("pages/auth/Login.jsx", { hash: "#signup", auth: { register: async () => { throw failure; } } });
    for (const [name, value] of [["firstName", "Ana"], ["lastName", "Santos"], ["confirmPassword", "password123"]]) {
      view.find((node) => node.props.name === name).props.onChange({ target: { value } }); view.render();
    }
    view.find((node) => node.props.name === "agreementAccepted").props.onChange({ currentTarget: { setCustomValidity() {} }, target: { checked: true } }); view.render();
    await view.find((node) => node.type === "form").props.onSubmit({ preventDefault() {} }); view.render();
    assert.equal(view.find((node) => node.type === "ResendVerification").props.email, "teacher@gradesense.test");
    assert.equal(view.find((node) => node.props.type === "submit").props.disabled, false);
    if (failure.status) assert.match(view.text(view.tree), /awaiting verification/);
    else assert.match(view.text(view.tree), /Unable to reach the registration server/);
  }
});

test("verification links use the existing auth layout and can return to Login", async () => {
  const view = await mount("pages/auth/Login.jsx", { hash: `#verify-email?token=${"a".repeat(64)}` });
  const panel = view.find((node) => node.type === "EmailVerification"); assert.ok(panel);
  assert.equal(view.find((node) => node.type === "input"), undefined);
  panel.props.onLogin(); view.render();
  assert.ok(view.button("Login")); assert.deepEqual(view.history, ["/app/"]);
});

test("verification links remain accessible during an existing session and return to its role dashboard", async () => {
  const user = { id: "teacher-one", role: "teacher" };
  const view = await mount("App.jsx", { entry: "Dashboard", hash: `#verify-email?token=${"a".repeat(64)}`, auth: { user } });
  assert.equal(view.tree.type, "Login");
  view.tree.props.onVerificationReturn(); view.render();
  assert.equal(view.tree.type, "DashboardLayout");
  assert.equal(view.tree.children.at(-1).type, "TeacherDashboard");
  assert.equal(view.calls.some(([name]) => name === "store"), false);
});

test("opening a verification fragment in an existing tab remounts the auth screen for each new link", async () => {
  const view = await mount("App.jsx", { entry: "Dashboard", auth: { user: null } });
  assert.equal(view.tree.props.key, "auth");
  for (const token of ["a".repeat(64), "b".repeat(64)]) {
    const hash = `#verify-email?token=${token}`;
    view.navigate(hash);
    assert.equal(view.tree.type, "Login"); assert.equal(view.tree.props.key, hash);
  }
});

test("verification effects make one request under StrictMode and show success with the token removed from history", async () => {
  let resolve;
  const requests = [];
  const token = "a".repeat(64);
  const view = await mount("pages/auth/EmailVerification.jsx", { hash: `#verify-email?token=${token}`, api: {
    verifyEmail: (value) => { requests.push(value); return new Promise((done) => { resolve = done; }); },
  } });
  assert.ok(view.find((node) => node.type === "LoaderCircle"));
  view.replayEffects(); assert.deepEqual(requests, [token]);
  resolve({ message: "Email verified successfully. You can now log in." }); await view.flush();
  assert.equal(view.find((node) => node.type === "LoaderCircle"), undefined);
  assert.match(view.text(view.tree), /Email verified successfully/);
  assert.deepEqual(view.history, ["/app/#verify-email"]);
  assert.equal(view.find((node) => node.type === "ResendVerification"), undefined);
});

test("expired, invalid and failed verification show feedback and resend; transient errors permit retry", async () => {
  for (const [code, status, message] of [["VERIFICATION_EXPIRED", 410, "This verification link has expired."], ["INVALID_VERIFICATION_TOKEN", 400, "Invalid verification link."], [undefined, undefined, "Network failed"]]) {
    let attempts = 0;
    const view = await mount("pages/auth/EmailVerification.jsx", { hash: `#verify-email?token=${"a".repeat(64)}`, api: {
      verifyEmail: async () => { if (++attempts === 1) throw Object.assign(new Error(message), { code, status }); return { message: "Verified after retry." }; },
    } });
    await view.flush();
    assert.ok(view.find((node) => node.props.role === "alert"));
    assert.ok(view.find((node) => node.type === "ResendVerification"));
    if (code) assert.match(view.text(view.tree), new RegExp(message.replaceAll(".", "\\.")));
    else {
      view.button("Try verification again").props.onClick(); view.render(); await view.flush();
      assert.equal(attempts, 2); assert.match(view.text(view.tree), /Verified after retry/);
    }
  }
  const invalid = await mount("pages/auth/EmailVerification.jsx", { hash: "#verify-email?token=bad" });
  assert.equal(invalid.calls.length, 0); assert.ok(invalid.find((node) => node.type === "ResendVerification"));
});

test("resend validates addresses, prevents duplicate requests and recovers from network and rate-limit errors", async () => {
  let resolve, reject;
  const requests = [];
  const view = await mount("pages/auth/ResendVerification.jsx", { props: { email: "invalid" }, api: {
    resendVerification: (email) => { requests.push(email); return new Promise((done, fail) => { resolve = done; reject = fail; }); },
  } });
  await view.button("Resend verification email").props.onClick(); view.render();
  assert.equal(requests.length, 0); assert.match(view.text(view.tree), /Enter a valid email/);
  view.find((node) => node.type === "input").props.onChange({ target: { value: " ANA@EXAMPLE.TEST " } }); view.render();
  for (const error of [new TypeError("Failed to fetch"), Object.assign(new Error("Too many requests."), { status: 429 })]) {
    const send = view.button("Resend verification email").props.onClick;
    const pending = send(); await send(); view.render();
    assert.equal(view.button("Sending...").props.disabled, true);
    reject(error); await pending; view.render();
    assert.equal(view.button("Resend verification email").props.disabled, false);
    assert.ok(view.find((node) => node.props.role === "alert"));
  }
  const pending = view.button("Resend verification email").props.onClick();
  resolve({ message: "Check your inbox." }); await pending; view.render();
  assert.equal(requests.length, 3); assert.ok(requests.every((email) => email === "ana@example.test"));
  assert.ok(view.find((node) => node.props.role === "status" && view.text(node) === "Check your inbox."));
});
