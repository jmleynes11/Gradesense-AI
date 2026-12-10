const { test, afterEach, mock } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
let sequence = 0;
const originalStorage = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
const originalLocation = Object.getOwnPropertyDescriptor(globalThis, "location");
const production = { PROD: true, VITE_API_URL: "https://example.invalid/api" };

async function clientApi(getToken = () => "test-token", env = production) {
  Object.defineProperty(globalThis, "localStorage", { configurable: true, value: { getItem: getToken } });
  const source = fs.readFileSync(path.join(__dirname, "../../client/src/services/api.js"), "utf8")
    .replaceAll("import.meta.env", JSON.stringify(env));
  return (await import(`data:text/javascript;base64,${Buffer.from(source + `\n// test ${++sequence}`).toString("base64")}`)).api;
}
afterEach(() => {
  mock.restoreAll();
  if (originalStorage) Object.defineProperty(globalThis, "localStorage", originalStorage);
  else delete globalThis.localStorage;
  if (originalLocation) Object.defineProperty(globalThis, "location", originalLocation);
  else delete globalThis.location;
});

test("identical active GET requests share transport and a later read fetches fresh data", async () => {
  let release;
  const fetch = mock.method(globalThis, "fetch", () => new Promise((resolve) => { release = resolve; }));
  const api = await clientApi();
  const first = api.assessment("draft-1");
  const second = api.assessment("draft-1");
  assert.equal(fetch.mock.callCount(), 1);
  release(new Response(JSON.stringify({ _id: "draft-1", status: "draft" }), { headers: { "content-type": "application/json" } }));
  assert.deepEqual(await first, await second);
  fetch.mock.mockImplementation(async () => new Response(JSON.stringify({ _id: "draft-1", title: "fresh" }), { headers: { "content-type": "application/json" } }));
  assert.equal((await api.assessment("draft-1")).title, "fresh");
  assert.equal(fetch.mock.callCount(), 2);
});

test("mutation requests are never merged", async () => {
  const fetch = mock.method(globalThis, "fetch", async () => new Response("{}", { headers: { "content-type": "application/json" } }));
  const api = await clientApi();
  await Promise.all([api.updateAssessment("draft-1", { title: "one" }), api.updateAssessment("draft-1", { title: "two" })]);
  assert.equal(fetch.mock.callCount(), 2);
});

test("PDF and Excel requests include only the selected assessment and browser time zone", async () => {
  const fetch = mock.method(globalThis, "fetch", async () => new Response("report", { headers: { "content-type": "application/octet-stream" } }));
  const api = await clientApi();
  for (const type of ["pdf", "excel"]) {
    await api[`${type}Report`]("selected-assessment");
    const [url, options] = fetch.mock.calls.at(-1).arguments;
    const target = new URL(url);
    assert.equal(target.pathname, `/api/reports/${type}`);
    assert.equal(target.searchParams.get("assessmentId"), "selected-assessment");
    assert.equal(target.searchParams.get("timeZone"), Intl.DateTimeFormat().resolvedOptions().timeZone);
    assert.equal(options.headers.Authorization, "Bearer test-token");
  }
});

test("failed reads are cleared and can be retried", async () => {
  const fetch = mock.method(globalThis, "fetch", async () => new Response(JSON.stringify({ message: "Unavailable" }), { status: 503, headers: { "content-type": "application/json" } }));
  const api = await clientApi();
  await assert.rejects(api.assessment("draft-1"), /Unavailable/);
  fetch.mock.mockImplementation(async () => new Response("{}", { headers: { "content-type": "application/json" } }));
  await api.assessment("draft-1");
  assert.equal(fetch.mock.callCount(), 2);
});

test("requests from different signed-in sessions are never shared", async () => {
  const fetch = mock.method(globalThis, "fetch", async () => new Response("{}", { headers: { "content-type": "application/json" } }));
  let token = "session-one";
  const api = await clientApi(() => token);
  const first = api.assessment("draft-1");
  token = "session-two";
  const second = api.assessment("draft-1");
  await Promise.all([first, second]);
  assert.equal(fetch.mock.callCount(), 2);
});

test("every auth request uses the configured backend with one /api prefix", async () => {
  const fetch = mock.method(globalThis, "fetch", async () => Response.json({}));
  for (const VITE_API_URL of ["https://example.invalid", "https://example.invalid/api/"]) {
    const api = await clientApi(undefined, { PROD: true, VITE_API_URL });
    const expectedRoutes = [
      [api.register({}), "/auth/register", "POST"],
      [api.login({}), "/auth/login", "POST"],
      [api.resendVerification("test@example.invalid"), "/auth/resend-verification", "POST"],
      [api.sendRegistrationOtp("pending-token"), "/auth/otp/send", "POST"],
      [api.verifyRegistrationOtp("pending-token", "123456"), "/auth/otp/verify", "POST"],
      [api.verifyEmail("link-token"), "/auth/verify-email", "POST"],
      [api.me(), "/auth/me", "GET"],
      [api.logout(), "/auth/logout", "POST"],
    ];
    await Promise.all(expectedRoutes.map(([response]) => response));
    assert.deepEqual(fetch.mock.calls.slice(-expectedRoutes.length).map(({ arguments: [url, options] }) =>
      [url, options.method || "GET"]), expectedRoutes.map(([, path, method]) => [`https://example.invalid/api${path}`, method]));
    assert.equal(fetch.mock.calls.at(-5).arguments[1].headers.Authorization, "Bearer pending-token");
    assert.equal(fetch.mock.calls.at(-4).arguments[1].headers.Authorization, "Bearer pending-token");
  }
});

test("only development can fall back to localhost and invalid production configuration makes no request", async () => {
  const fetch = mock.method(globalThis, "fetch", async () => Response.json({}));
  for (const VITE_API_URL of [undefined, "/api", "http://localhost:5000/api", "https://localhost/api", "https://example.invalid/api/api"]) {
    const api = await clientApi(undefined, { PROD: true, VITE_API_URL });
    await assert.rejects(api.login({}), { code: "API_CONFIG_INVALID" });
  }
  assert.equal(fetch.mock.callCount(), 0);
  const local = await clientApi(undefined, { DEV: true });
  await local.login({});
  assert.equal(fetch.mock.calls[0].arguments[0], "http://localhost:5000/api/auth/login");
});

test("auth reports hosting errors separately from OTP and email failures", async () => {
  const api = await clientApi();
  const fetch = mock.method(globalThis, "fetch");
  const html = (status) => new Response("<html>Netlify</html>", { status, headers: { "Content-Type": "text/html" } });
  for (const [response, code] of [
    [html(404), "API_ENDPOINT_NOT_FOUND"],
    [html(200), "API_ENDPOINT_NOT_FOUND"],
    [html(502), "API_UNAVAILABLE"],
    [Response.json({ code: "EMAIL_DELIVERY_FAILED", message: "Email could not be delivered." }, { status: 503 }), "EMAIL_DELIVERY_FAILED"],
    [Response.json({ code: "OTP_INVALID_OR_EXPIRED", message: "Invalid or expired code" }, { status: 400 }), "OTP_INVALID_OR_EXPIRED"],
  ]) {
    fetch.mock.mockImplementation(async () => response);
    await assert.rejects(api.verifyRegistrationOtp("pending-token", "123456"), { code });
  }
});

test("cross-origin transport errors use a credential-free health probe to identify likely CORS failures", async () => {
  Object.defineProperty(globalThis, "location", { configurable: true, value: { origin: "https://frontend.example.invalid" } });
  const api = await clientApi();
  const fetch = mock.method(globalThis, "fetch", async () => { throw new TypeError("Failed to fetch"); });
  await assert.rejects(api.login({}), { code: "API_UNAVAILABLE" });

  fetch.mock.mockImplementation(async (url, options) => {
    if (options.mode === "no-cors") return { type: "opaque" };
    throw new TypeError("Failed to fetch");
  });
  await assert.rejects(api.login({}), { code: "API_CORS_BLOCKED" });
  for (const { arguments: [url, options] } of fetch.mock.calls.slice(-2)) {
    assert.equal(url, "https://example.invalid/api/health");
    assert.equal(options.credentials, "omit");
    assert.equal(options.body, undefined);
    assert.equal(options.headers?.Authorization, undefined);
  }
});
