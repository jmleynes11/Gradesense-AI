const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

test("fullscreen warning counts 5 to 0, blocks early continuation and retries fullscreen from the button", async () => {
  const { transformWithOxc } = await import("../../client/node_modules/vite/dist/node/index.js");
  const source = fs.readFileSync(path.join(__dirname, "../../client/src/components/FullscreenWarningOverlay.jsx"), "utf8")
    .replace(/^import .*;\r?\n/gm, "").replace("export default function", "function");
  const code = (await transformWithOxc(source, "FullscreenWarningOverlay.jsx", { jsx: { runtime: "classic", pragma: "h" } })).code;
  let clock = 0, index = 0, dirty = false, tree, calls = 0;
  const states = [], effects = [], intervals = new Set();
  const dependencies = {
    h: (type, props, ...children) => ({ type, props: props || {}, children: children.flat(Infinity) }),
    performance: { now: () => clock },
    window: { setInterval(callback) { intervals.add(callback); return callback; }, clearInterval: callback => intervals.delete(callback) },
    useRef() { return { current: { showModal() {} } }; },
    useState(value) { const key = index++; if (!(key in states)) states[key] = value;
      return [states[key], value => { states[key] = value; dirty = true; }]; },
    useEffect(callback, deps) {
      const key = index++;
      if (!effects[key] || deps.some((value, i) => effects[key].deps[i] !== value)) {
        effects[key]?.cleanup?.(); effects[key] = { deps, cleanup: callback() };
      }
    },
  };
  const Component = new Function(...Object.keys(dependencies), `${code}; return FullscreenWarningOverlay;`)(...Object.values(dependencies));
  function render() {
    do { dirty = false; index = 0; tree = Component({ warning: { count: 1, until: 5000, pending: false }, onContinue: async () => { calls++; return false; } }); } while (dirty);
  }
  const nodes = node => node && typeof node === "object" ? [node, ...node.children.flatMap(nodes)] : [];
  const text = node => node && typeof node === "object" ? node.children.map(text).join("") : String(node ?? "");
  const button = () => nodes(tree).find(node => node.type === "button");
  render();
  assert.match(text(tree), /FULLSCREEN WARNING/); assert.match(text(tree), /Warning 1 of 3/);
  for (let seconds = 0; seconds <= 5; seconds++) {
    clock = seconds * 1000; for (const tick of intervals) tick(); render();
    assert.equal(text(nodes(tree).find(node => node.props.role === "timer")), String(5 - seconds));
    assert.equal(button().props.disabled, seconds < 5);
    if (seconds < 5) { await button().props.onClick(); assert.equal(calls, 0); }
  }
  await button().props.onClick(); render(); assert.equal(calls, 1);
  assert.match(text(tree), /Fullscreen could not be restored/);
  assert.equal(intervals.size, 1);
  for (const effect of effects) effect?.cleanup?.();
  assert.equal(intervals.size, 0);
});
