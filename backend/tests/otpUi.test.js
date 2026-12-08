const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

let compiled;
async function mount({ verify = async () => {}, send = async () => ({ retryAfter: 60 }), pending = {} } = {}) {
  if (!compiled) {
    const { transformWithOxc } = await import("../../client/node_modules/vite/dist/node/index.js");
    const source = fs.readFileSync(path.join(__dirname, "../../client/src/pages/auth/RegistrationOtp.jsx"), "utf8")
      .replace(/^import .*;\r?\n/gm, "").replace("export default function", "function");
    compiled = (await transformWithOxc(source, "RegistrationOtp.jsx", { jsx: { runtime: "classic", pragma: "h" } })).code;
  }
  let index = 0, tree, tick, now = 100000, back = 0;
  const state = [], calls = [];
  const dependencies = {
    h: (type, props, ...children) => ({ type, props: props || {}, children: children.flat(Infinity) }),
    BrandLogo: "BrandLogo", Date: { now: () => now },
    api: { sendRegistrationOtp: (token) => { calls.push(["send", token]); return send(token); }, verifyRegistrationOtp: (token, code) => { calls.push(["verify", token, code]); return verify(token, code); } },
    useState(initial) {
      const id = index++;
      if (!(id in state)) state[id] = typeof initial === "function" ? initial() : initial;
      return [state[id], (next) => { state[id] = typeof next === "function" ? next(state[id]) : next; }];
    },
    useRef(initial) { const id = index++; return state[id] || (state[id] = { current: initial }); },
    useEffect(callback) { if (!tick) callback(); },
    setInterval(callback) { tick = callback; return 1; }, clearInterval() {},
  };
  const Component = new Function(...Object.keys(dependencies), `${compiled}; return RegistrationOtp;`)(...Object.values(dependencies));
  const render = () => { index = 0; tree = Component({ pending: { pendingToken: "pending-only", expiresInMinutes: 5, pendingExpiresInMinutes: 15, retryAfter: 60, ...pending }, onBack() { back++; }, onVerified() {} }); };
  const nodes = (node = tree) => node && typeof node === "object" ? [node, ...node.children.flatMap((child) => nodes(child))] : [];
  const text = (node = tree) => node && typeof node === "object" ? node.children.map((child) => text(child)).join("") : typeof node === "boolean" ? "" : String(node ?? "");
  const find = (predicate) => nodes().find(predicate);
  render();
  return {
    calls, render, text, find,
    input: () => find((node) => node.type === "input"),
    submitButton: () => find((node) => node.props.type === "submit"),
    resendButton: () => find((node) => node.type === "button" && text(node).startsWith("Resend")),
    submit: () => find((node) => node.type === "form").props.onSubmit({ preventDefault() {} }),
    enter(value) { find((node) => node.type === "input").props.onChange({ target: { value } }); render(); },
    advance(ms) { now += ms; tick(); render(); },
    get backCount() { return back; },
  };
}

test("OTP input strips non-digits and limits length; submit requires six digits and blocks concurrent requests", async () => {
  let resolve;
  const view = await mount({ verify: () => new Promise((done) => { resolve = done; }) });
  assert.equal(view.input().props.inputMode, "numeric"); assert.equal(view.input().props.autoComplete, "one-time-code"); assert.equal(view.input().props.maxLength, 6);
  assert.match(view.text(), /expires in 5 minutes/); assert.match(view.text(), /expires after 15 minutes/);
  assert.equal(view.submitButton().props.disabled, true);
  view.enter("12x3"); await view.submit(); assert.equal(view.calls.length, 0);
  view.enter("a01 23456z7"); assert.equal(view.input().props.value, "012345");
  assert.equal(view.submitButton().props.disabled, false);
  const request = view.submit(); await view.submit(); view.render();
  assert.equal(view.calls.length, 1); assert.deepEqual(view.calls[0], ["verify", "pending-only", "012345"]);
  assert.equal(view.submitButton().props.disabled, true); assert.equal(view.resendButton().props.disabled, true);
  resolve(); await request;
});

test("resend countdown catches up after background pause and uses server retry duration", async () => {
  const view = await mount({ send: async () => ({ retryAfter: 83 }) });
  assert.equal(view.text(view.resendButton()), "Resend code in 60s");
  await view.resendButton().props.onClick(); assert.equal(view.calls.length, 0);
  view.advance(61000); assert.equal(view.resendButton().props.disabled, false);
  await view.resendButton().props.onClick(); view.render();
  assert.deepEqual(view.calls, [["send", "pending-only"]]);
  assert.equal(view.text(view.resendButton()), "Resend code in 83s");
  view.advance(83000); assert.equal(view.text(view.resendButton()), "Resend code");
});

test("429 uses server countdown; generic verification errors expose no provider details and allow retry", async () => {
  const view = await mount({ pending: { retryAfter: 0 }, send: async () => { throw Object.assign(new Error("private"), { status: 429, retryAfter: 25 }); }, verify: async () => { throw Object.assign(new Error("private"), { status: 400 }); } });
  await view.resendButton().props.onClick(); view.render();
  assert.match(view.text(), /Too many requests. Try again in 25 seconds/);
  assert.equal(view.text(view.resendButton()), "Resend code in 25s");
  view.enter("123456"); await view.submit(); view.render();
  assert.match(view.text(), /Invalid or expired code/); assert.doesNotMatch(view.text(), /private/);
  assert.equal(view.submitButton().props.disabled, false);
});

test("verification and send rate limits stay independent in the UI; expired pending state explains link recovery", async () => {
  const view = await mount({ pending: { retryAfter: 0 }, verify: async () => { throw Object.assign(new Error("private"), { status: 429, retryAfter: 900 }); } });
  view.enter("123456"); await view.submit(); view.render();
  assert.equal(view.submitButton().props.disabled, true); assert.equal(view.resendButton().props.disabled, false);
  assert.equal(view.text(view.submitButton()), "Try verification in 900s");
  view.advance(901000); assert.equal(view.submitButton().props.disabled, false);
  const expired = await mount({ verify: async () => { throw Object.assign(new Error("private"), { status: 401 }); } });
  expired.enter("123456"); await expired.submit(); expired.render();
  assert.match(expired.text(), /registration verification expired/); assert.doesNotMatch(expired.text(), /private/);
});
