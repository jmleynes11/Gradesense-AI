const { test, afterEach, mock } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const compiled = new Map();
const h = (type, props, ...children) => ({ type, props: props || {}, children: children.flat(Infinity) });
async function component(file, name, dependencies) {
  if (!compiled.has(file)) {
    const { transformWithOxc } = await import("../../client/node_modules/vite/dist/node/index.js");
    const source = fs.readFileSync(path.join(__dirname, "../../client/src", file), "utf8")
      .replace(/^import .*;\r?\n/gm, "").replace(/export default function/g, "function").replace(/export function/g, "function");
    compiled.set(file, (await transformWithOxc(source, file, { jsx: { runtime: "classic", pragma: "h" } })).code);
  }
  return new Function(...Object.keys(dependencies), `${compiled.get(file)}; return ${name};`)(...Object.values(dependencies));
}

async function loginForm(login, { enterCredentials = true } = {}) {
  const state = [], calls = [];
  let index = 0, tree;
  const { signupValidationError, AGREEMENT_REQUIRED_MESSAGE } = await import("../../client/src/services/signupValidation.js");
  const dependencies = {
    h, React: { Fragment: "Fragment" }, useAuth: () => ({ login: (credentials) => { calls.push(credentials); return login(credentials); } }),
    useState(initial) {
      const id = index++;
      if (!(id in state)) state[id] = typeof initial === "function" ? initial() : initial;
      return [state[id], (next) => { state[id] = typeof next === "function" ? next(state[id]) : next; }];
    },
    useRef(initial) { const id = index++; return state[id] || (state[id] = { current: initial }); },
    window: { location: { hash: "" } }, signupValidationError, AGREEMENT_REQUIRED_MESSAGE,
  };
  for (const name of ["BrandLogo", "Bot", "Eye", "EyeOff", "GraduationCap", "LoaderCircle", "ShieldCheck", "EmailVerification", "ResendVerification", "RegistrationOtp"]) dependencies[name] = name;
  const Login = await component("pages/auth/Login.jsx", "Login", dependencies);
  const render = () => { index = 0; tree = Login(); };
  const nodes = (node = tree) => !node || typeof node !== "object" ? [] : [node, ...node.children.flatMap((child) => nodes(child))];
  const text = (node) => node && typeof node === "object" ? node.children.map(text).join("") : typeof node === "boolean" ? "" : String(node ?? "");
  const find = (predicate) => nodes().find(predicate);
  render();
  const emailInput = () => find((node) => node.props.placeholder === "Enter your email");
  const passwordInput = () => find((node) => node.props.placeholder === "Enter your password");
  assert.equal(emailInput().props.value, "");
  assert.equal(passwordInput().props.value, "");
  assert.equal(emailInput().props.autoComplete, "off");
  assert.equal(passwordInput().props.autoComplete, "off");
  const enter = (email, password) => {
    emailInput().props.onChange({ target: { value: email } }); render();
    passwordInput().props.onChange({ target: { value: password } }); render();
  };
  if (enterCredentials) enter("teacher@gradesense.test", "password123");
  return {
    render, find, text, calls, enter, emailInput, passwordInput,
    submit: () => find((node) => node.type === "form").props.onSubmit({ preventDefault() {} }),
    button: () => find((node) => node.props.type === "submit"),
    switchMode: () => find((node) => node.type === "button" && node.props.type === "button" && text(node).includes("account")),
  };
}

test("fresh login mounts stay empty after an earlier form was filled; visibility preserves manual input", async () => {
  const first = await loginForm(async () => {}, { enterCredentials: false });
  first.enter("manual@example.test", "manually-entered-password");
  assert.equal(first.emailInput().props.value, "manual@example.test");
  assert.equal(first.passwordInput().props.type, "password");
  first.find((node) => node.props["aria-label"] === "Show password").props.onClick(); first.render();
  assert.equal(first.passwordInput().props.type, "text");
  assert.equal(first.passwordInput().props.value, "manually-entered-password");
  first.find((node) => node.props["aria-label"] === "Hide password").props.onClick(); first.render();
  assert.equal(first.passwordInput().props.type, "password");
  assert.equal(first.calls.length, 0);
  for (let i = 0; i < 2; i++) {
    const reopened = await loginForm(async () => {}, { enterCredentials: false });
    assert.equal(reopened.emailInput().props.value, ""); assert.equal(reopened.passwordInput().props.value, "");
    assert.equal(reopened.find((node) => node.type === "form").props.autoComplete, "off");
    assert.equal(reopened.calls.length, 0);
  }
});

test("login becomes busy immediately, blocks rapid/repeated submits and stays busy through success", async () => {
  let resolve;
  const form = await loginForm(() => new Promise((done) => { resolve = done; }));
  assert.equal(form.text(form.button()), "Login");
  assert.equal(form.button().props.disabled, false);
  const staleSwitch = form.switchMode().props.onClick;
  const pending = form.submit();
  await form.submit(); // Same render: the ref must guard before React updates the button.
  staleSwitch();
  form.render();
  assert.equal(form.calls.length, 1);
  assert.deepEqual(form.calls[0], { email: "teacher@gradesense.test", password: "password123" });
  assert.equal(form.text(form.button()), "Logging in...");
  assert.equal(form.button().props.disabled, true);
  assert.equal(form.button().props["aria-busy"], true);
  assert.equal(form.switchMode().props.disabled, true);
  const spinner = form.find((node) => node.type === "LoaderCircle");
  assert.match(spinner.props.className, /animate-spin/);
  assert.match(spinner.props.className, /text-\[#FF6B00\]/);
  const wrapper = form.find((node) => node.props.className?.includes("transition-[opacity,transform]"));
  assert.match(wrapper.props.className, /scale-100 opacity-100/);
  await form.submit();
  assert.equal(form.calls.length, 1);
  resolve(); await pending; form.render();
  assert.equal(form.text(form.button()), "Logging in...");
  assert.equal(form.button().props.disabled, true);
  await form.submit(); assert.equal(form.calls.length, 1);
});

test("credential, disabled-account, network, server and timeout errors restore the form and allow retry", async () => {
  const cases = [
    [Object.assign(new Error("Invalid credentials"), { status: 401 }), "Invalid credentials"],
    [Object.assign(new Error("Account disabled"), { status: 403 }), "Account disabled"],
    [new TypeError("Failed to fetch"), "Unable to log in right now. Check your connection and try again."],
    [Object.assign(new Error("Request failed"), { status: 503 }), "Unable to log in right now. Check your connection and try again."],
    [new DOMException("Timed out", "TimeoutError"), "Login timed out. Please try again."],
    [new DOMException("Aborted", "AbortError"), "Login timed out. Please try again."],
  ];
  for (const [error, message] of cases) {
    let reject;
    const form = await loginForm(() => new Promise((_, fail) => { reject = fail; }));
    const pending = form.submit(); form.render();
    assert.equal(form.button().props.disabled, true);
    reject(error); await pending; form.render();
    assert.equal(form.text(form.button()), "Login");
    assert.equal(form.button().props.disabled, false);
    assert.equal(form.button().props["aria-busy"], false);
    assert.equal(form.switchMode().props.disabled, false);
    assert.doesNotMatch(form.find((node) => node.type === "LoaderCircle").props.className, /animate-spin/);
    assert.ok(form.find((node) => node.type === "p" && form.text(node) === message));
    const retry = form.submit(); form.render();
    assert.equal(form.calls.length, 2);
    assert.equal(form.find((node) => node.type === "p" && form.text(node) === message), undefined);
    reject(error); await retry;
  }
});

const originalStorage = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
afterEach(() => {
  mock.restoreAll();
  if (originalStorage) Object.defineProperty(globalThis, "localStorage", originalStorage);
  else delete globalThis.localStorage;
});

async function clientApi() {
  const source = fs.readFileSync(path.join(__dirname, "../../client/src/services/api.js"), "utf8")
    .replaceAll("import.meta.env", JSON.stringify({ VITE_API_URL: "https://example.invalid/api" }));
  return (await import(`data:text/javascript;base64,${Buffer.from(source).toString("base64")}`)).api;
}

test("browser logout sends the stored bearer token before clearing local auth state", async () => {
  const storage = new Map([["gradesense_token", "copied-test-token"], ["gradesense_user", JSON.stringify({ id: "synthetic-user", role: "teacher" })]]);
  const localStorage = {
    getItem: (key) => storage.get(key) ?? null,
    removeItem: (key) => storage.delete(key),
  };
  Object.defineProperty(globalThis, "localStorage", { configurable: true, value: localStorage });
  let finish, currentUser;
  const fetch = mock.method(globalThis, "fetch", (_, options) => {
    assert.equal(options.headers.Authorization, "Bearer copied-test-token");
    return new Promise((resolve) => { finish = resolve; });
  });
  const AuthProvider = await component("context/AuthContext.jsx", "AuthProvider", {
    h, api: await clientApi(), localStorage,
    createContext: () => ({ Provider: "Provider" }), useContext() {},
    useEffect() {}, useMemo: (callback) => callback(),
    useState: (initial) => [initial(), (next) => { currentUser = next; }],
  });
  const auth = AuthProvider({}).props.value;
  const logout = auth.logout();
  assert.equal(storage.get("gradesense_token"), "copied-test-token");
  assert.equal(fetch.mock.calls[0].arguments[0], "https://example.invalid/api/auth/logout");
  assert.equal(fetch.mock.calls[0].arguments[1].method, "POST");
  finish(new Response(JSON.stringify({ message: "Logged out" }), { headers: { "content-type": "application/json" } }));
  await logout;
  assert.equal(storage.size, 0);
  assert.equal(currentUser, null);
});

test("browser logout clears local state on failure and reports unsuccessful server revocation", async () => {
  for (const status of [401, 500]) {
    const storage = new Map([["gradesense_token", "synthetic-token"], ["gradesense_user", "{}"]]);
    const alerts = [];
    let currentUser;
    const AuthProvider = await component("context/AuthContext.jsx", "AuthProvider", {
      h, api: { logout: async () => { throw Object.assign(new Error("Request failed"), { status }); } },
      localStorage: { getItem: (key) => storage.get(key) ?? null, removeItem: (key) => storage.delete(key) },
      window: { alert: (message) => alerts.push(message) },
      createContext: () => ({ Provider: "Provider" }), useContext() {},
      useEffect() {}, useMemo: (callback) => callback(),
      useState: (initial) => [initial(), (next) => { currentUser = next; }],
    });
    await AuthProvider({}).props.value.logout();
    assert.equal(storage.size, 0);
    assert.equal(currentUser, null);
    assert.equal(alerts.length, status === 401 ? 0 : 1);
  }
});

test("login uses a 30-second timeout and restores the UI when the transport aborts", async () => {
  Object.defineProperty(globalThis, "localStorage", { configurable: true, value: { getItem: () => null } });
  const controller = new AbortController();
  const timeout = mock.method(AbortSignal, "timeout", () => controller.signal);
  let signal;
  mock.method(globalThis, "fetch", (_, options) => {
    signal = options.signal;
    return new Promise((_, reject) => signal.addEventListener("abort", () => reject(signal.reason), { once: true }));
  });
  const api = await clientApi();
  const form = await loginForm(api.login);
  const pending = form.submit(); form.render();
  assert.deepEqual(timeout.mock.calls[0].arguments, [30000]);
  assert.equal(form.button().props.disabled, true);
  controller.abort(new DOMException("Timed out", "TimeoutError"));
  await pending; form.render();
  assert.equal(signal.aborted, true);
  assert.equal(form.button().props.disabled, false);
  assert.ok(form.find((node) => node.type === "p" && form.text(node) === "Login timed out. Please try again."));
});

test("password login persists JWT and selects each role dashboard without OTP", async () => {
  for (const role of ["admin", "teacher", "student"]) {
    const storage = new Map();
    Object.defineProperty(globalThis, "localStorage", { configurable: true, value: {
      getItem: (key) => storage.get(key) ?? null,
      setItem: (key, value) => storage.set(key, value),
      removeItem: (key) => storage.delete(key),
    } });
    const user = { id: `${role}-one`, name: "Test User", role };
    const fetch = mock.method(globalThis, "fetch", async (url) => new Response(JSON.stringify(
      { token: `${role}-jwt`, user }
    ), { headers: { "content-type": "application/json" } }));
    let currentUser, auth;
    const AuthProvider = await component("context/AuthContext.jsx", "AuthProvider", {
      h, api: await clientApi(), localStorage: globalThis.localStorage,
      createContext: () => ({ Provider: "Provider" }), useContext: () => auth,
      useEffect() {}, useMemo: (callback) => callback(),
      useState: (initial) => [currentUser ?? initial(), (next) => { currentUser = next; }],
    });
    auth = AuthProvider({}).props.value;
    const form = await loginForm(auth.login);
    await form.submit(); form.render();
    assert.equal(fetch.mock.calls.length, 1);
    assert.equal(form.find((node) => node.type === "RegistrationOtp"), undefined);
    assert.deepEqual(currentUser, user);
    assert.equal(storage.get("gradesense_token"), `${role}-jwt`);
    assert.deepEqual(JSON.parse(storage.get("gradesense_user")), user);
    const [url, options] = fetch.mock.calls[0].arguments;
    assert.equal(url, "https://example.invalid/api/auth/login");
    assert.equal(options.method, "POST");
    assert.deepEqual(JSON.parse(options.body), form.calls[0]);

    const appSource = fs.readFileSync(path.join(__dirname, "../../client/src/App.jsx"), "utf8");
    const dependencies = { h, useAuth: () => ({ user: currentUser }), useEffect() {}, useState: (value) => [typeof value === "function" ? value() : value, () => {}], window: { location: { hash: "" } } };
    for (const [, name] of appSource.matchAll(/^import (\w+) from/gm)) dependencies[name] = name;
    const Dashboard = await component("App.jsx", "Dashboard", dependencies);
    const dashboard = Dashboard();
    assert.equal(dashboard.type, "DashboardLayout");
    assert.equal(dashboard.children.at(-1).type, `${role[0].toUpperCase()}${role.slice(1)}Dashboard`);
    fetch.mock.restore();
  }
});
