const { test } = require("node:test");
const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const path = require("node:path");

const client = path.join(__dirname, "../../client/src");
const read = (file) => readFileSync(path.join(client, file), "utf8");
const h = (type, props, ...children) => ({ type, props: props || {}, children: children.flat(Infinity) });
const nodes = (node) => node && typeof node === "object" ? [node, ...node.children.flatMap(nodes)] : [];

async function component(name, dependencies = {}) {
  const { transformWithOxc } = await import("../../client/node_modules/vite/dist/node/index.js");
  const source = read(`components/${name}.jsx`).replace(/^import .*;\r?\n/gm, "").replace("export default function", "function");
  const { code } = await transformWithOxc(source, `${name}.jsx`, { jsx: { runtime: "classic", pragma: "h" } });
  return new Function("h", ...Object.keys(dependencies), `${code}; return ${name};`)(h, ...Object.values(dependencies));
}

test("modal wraps Tab in both directions, handles Escape and restores the opener", async () => {
  const document = { activeElement: null };
  const focused = [];
  function control(id, disabled = false) {
    return { isConnected: true, tabIndex: 0, matches: () => disabled, getClientRects: () => [1],
      focus() { document.activeElement = this; focused.push(id); } };
  }
  const opener = control("opener");
  const first = control("first");
  const last = control("last");
  document.activeElement = opener;
  const dialog = {
    showModal() { this.open = true; }, close() { this.open = false; }, querySelector: () => first,
    querySelectorAll: () => [first, control("disabled", true), last],
  };
  const effects = [];
  const Modal = await component("ModalDialog", {
    document, useRef: () => ({ current: dialog }), useEffect: (fn) => effects.push(fn), getComputedStyle: () => ({ visibility: "visible" }),
  });
  let dismissals = 0;
  const view = Modal({ onDismiss: () => { dismissals++; }, "aria-label": "Navigation" });
  const cleanup = effects.shift()();
  assert.equal(view.type, "dialog");
  assert.equal(dialog.open, true);
  const tab = (shiftKey) => view.props.onKeyDown({ currentTarget: dialog, key: "Tab", shiftKey, preventDefault() {} });
  tab(true);
  tab(false);
  assert.deepEqual(focused, ["first", "last", "first"]);
  view.props.onCancel({ preventDefault() {} });
  cleanup();
  assert.equal(dismissals, 1);
  assert.equal(dialog.open, false);
  assert.equal(document.activeElement, opener);
});

test("privacy notice requires acknowledgment and identifies the initial focus control", async () => {
  const Notice = await component("DataPrivacyNotice", { ModalDialog: "ModalDialog", ShieldCheck: "ShieldCheck" });
  let closed = false;
  const dialog = Notice({ role: "student", onClose: () => { closed = true; } });
  assert.equal(dialog.props.onDismiss, undefined);
  assert.ok(nodes(dialog).some((node) => node.props.id === dialog.props["aria-labelledby"]));
  const confirm = nodes(dialog).find((node) => Object.hasOwn(node.props, "data-dialog-initial-focus"));
  confirm.props.onClick();
  assert.equal(closed, true);
});

test("shared page and table markup exposes a primary heading, named region and column scope", async () => {
  const PageHeader = await component("PageHeader");
  const SimpleTable = await component("SimpleTable");
  const headings = nodes(PageHeader({ title: "Reports" })).filter((node) => node.type === "h1");
  assert.equal(headings.length, 1);
  assert.equal(headings[0].children[0], "Reports");
  const table = SimpleTable({ name: "Student submissions", columns: [{ key: "grade", label: "Grade" }], rows: [{ grade: 80 }] });
  assert.equal(table.props.role, "region");
  assert.equal(table.props.tabIndex, 0);
  assert.equal(table.props["aria-label"], "Student submissions");
  assert.deepEqual(nodes(table).find((node) => node.type === "caption").children, ["Student submissions"]);
  assert.equal(nodes(table).find((node) => node.type === "th").props.scope, "col");
});

test("Arena primary actions use the shared contrast-safe orange in default and hover states", () => {
  function contrastOnWhite(hex) {
    const light = hex.match(/../g).map((part) => parseInt(part, 16) / 255)
      .map((channel) => channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4);
    return 1.05 / (0.2126 * light[0] + 0.7152 * light[1] + 0.0722 * light[2] + 0.05);
  }
  const css = read("index.css");
  for (const token of ["brand-solid", "brand-dark"]) {
    const [, value] = css.match(new RegExp(`--${token}: #([0-9a-f]{6})`));
    assert.ok(contrastOnWhite(value) >= 4.5);
  }
  assert.match(read("pages/student/StudentQuizGames.jsx"), /arena-primary[^\n]+bg-brand-600 text-white hover:bg-brand-700/);
  assert.match(read("styles/quiz-arena.css"), /--arena-action: var\(--brand-solid\)/);
});
