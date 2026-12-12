const { test } = require("node:test");
const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const path = require("node:path");

const file = path.join(__dirname, "../../client/src/pages/admin/UserManagement.jsx");
const component = import("../../client/node_modules/vite/dist/node/index.js").then(async ({ transformWithOxc }) => {
  const source = readFileSync(file, "utf8").replace(/^import .*;\r?\n/gm, "").replace("export default function", "function");
  return (await transformWithOxc(source, file, { jsx: { runtime: "classic", pragma: "h" } })).code;
});

async function mount(action) {
  const target = { _id: "student", name: "Example Student", email: "example@example.test", role: "student", isActive: true };
  let users = [target];
  const calls = [];
  const dialog = { open: false, showModal() { this.open = true; }, close() { this.open = false; } };
  const state = [];
  const effects = [];
  let index, queue, tree;
  const deps = {
    h(type, props, ...children) {
      if (props?.ref && type === "dialog") props.ref.current = dialog;
      return { type, props: props || {}, children: children.flat(Infinity) };
    },
    React: { Fragment: "Fragment" }, PageHeader: "PageHeader", Panel: "Panel", SimpleTable: "SimpleTable", useAuth: () => ({ user: { id: "admin" } }),
    useAsyncData: () => ({ data: users, setData: (next) => { users = typeof next === "function" ? next(users) : next; } }),
    api: {
      async updateUser(id, updates) { calls.push(["update", id, updates]); return action("update", { ...target, ...updates }); },
      async deleteUser(id) { calls.push(["delete", id]); return action("delete", {}); },
      async users() { calls.push(["list"]); return []; },
    },
    useState(initial) {
      const id = index++;
      if (!(id in state)) state[id] = initial;
      return [state[id], (value) => { state[id] = value; }];
    },
    useRef(initial) {
      const id = index++;
      return state[id] ||= { current: initial };
    },
    useEffect(run, deps) {
      const id = index++;
      if (!effects[id] || deps.some((value, i) => !Object.is(value, effects[id].deps[i]))) {
        queue.push(() => { effects[id]?.cleanup?.(); effects[id] = { deps, cleanup: run() }; });
      }
    },
  };
  const renderComponent = new Function(...Object.keys(deps), (await component) + "; return UserManagement;")(...Object.values(deps));
  function render() {
    index = 0;
    queue = [];
    tree = renderComponent();
    queue.forEach((effect) => effect());
  }
  const nodes = (node) => !node || typeof node !== "object" ? [] : [node, ...node.children.flatMap(nodes)];
  const text = (node) => typeof node === "object" && node ? node.children.map(text).join("") : typeof node === "string" ? node : "";
  const find = (predicate) => nodes(tree).find(predicate);
  render();
  const { columns } = find((node) => node.type === "SimpleTable" && node.props.rows.length).props;
  const actions = columns.find((column) => column.key === "actions").render(target);
  nodes(actions).find((node) => node.type === "button" && text(node) === "Delete").props.onClick();
  render();
  return {
    button: (label) => find((node) => node.type === "button" && text(node) === label),
    content: () => text(find((node) => node.type === "dialog")),
    render, dialog, calls, get users() { return users; },
  };
}

test("the existing confirmation modal explains both actions and Disable is reversible", async () => {
  const view = await mount((_action, result) => result);
  assert.equal(view.dialog.open, true);
  assert.match(view.content(), /blocks login.*submissions, scores, and academic history/);
  assert.match(view.content(), /anonymized identity.*cannot be undone/);
  assert.equal(view.button("Cancel").props.autoFocus, true);
  assert.ok(view.button("Permanently Delete"));
  assert.deepEqual(view.calls, []);
  await view.button("Disable Account").props.onClick();
  view.render();
  assert.deepEqual(view.calls, [["update", "student", { isActive: false }]]);
  assert.equal(view.users[0].isActive, false);
  assert.equal(view.dialog.open, false);
});

test("only explicit permanent confirmation removes the user from the list", async () => {
  const view = await mount((_action, result) => result);
  await view.button("Permanently Delete").props.onClick();
  view.render();
  assert.deepEqual(view.calls, [["delete", "student"], ["list"]]);
  assert.deepEqual(view.users, []);
  assert.equal(view.dialog.open, false);
});
