const { test } = require("node:test");
const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const { join } = require("node:path");

test("teacher editing, closing, and reopening wait for confirmation", async () => {
  const { transformWithOxc } = await import("../../client/node_modules/vite/dist/node/index.js");
  const source = readFileSync(join(__dirname, "../../client/src/pages/teacher/Assessments.jsx"), "utf8")
    .replace(/^import .*;\r?\n/gm, "").replace("export default function", "function");
  const { code } = await transformWithOxc(source, "Assessments.jsx", { jsx: { runtime: "classic", pragma: "h" } });
  const original = { _id: "assessment", __v: 1, status: "published", title: "Number Quiz", lifecycleStatus: "active",
    assessmentType: "quiz", subject: "Mathematics", dueDate: "2099-03-10T04:00:00Z", questions: [] };
  let record = original;
  const writes = [];
  let cursor, tree, table = { items: [record] };
  const states = [];
  const refs = [];
  const api = {
    subjectDashboard() {},
    async assessment() { return record; },
    async updateAssessment(id, body) {
      writes.push({ kind: "update", id, body });
      record = { ...record, ...body, __v: record.__v + 1, lifecycleStatus: body.status || record.lifecycleStatus };
      return record;
    },
    async reopenAssessment(id, body) {
      writes.push({ kind: "reopen", id, body });
      record = { ...record, dueDate: body.dueDate, __v: record.__v + 1, status: "published", lifecycleStatus: "active" };
      return record;
    },
  };
  const dependencies = {
    h: (type, props, ...children) => ({ type, props: props || {}, children: children.flat(Infinity) }),
    React: { Fragment: "Fragment" }, api, LoadingState: "LoadingState", Panel: "Panel",
    PageHeader: "PageHeader", StatusBadge: "StatusBadge", Sparkles: "Sparkles", ModalDialog: "ModalDialog",
    useEffect() {}, useMemo: (read) => read(),
    useRef(value) { const index = cursor++; return refs[index] ||= { current: value }; },
    useState(value) {
      const index = cursor++;
      if (!(index in states)) states[index] = typeof value === "function" ? value() : value;
      return [states[index], (next) => { states[index] = typeof next === "function" ? next(states[index]) : next; }];
    },
    useAsyncData: (load) => load === api.subjectDashboard ? { data: [] }
      : { data: table, setData: (update) => { table = update(table); } },
  };
  const Assessments = new Function(...Object.keys(dependencies), code + "\nreturn Assessments;")(...Object.values(dependencies));
  function render() { cursor = 0; tree = Assessments({}); }
  function nodes(node) { return node && typeof node === "object" ? [node, ...node.children.flatMap(nodes)] : []; }
  function content(node) {
    return node && typeof node === "object" ? node.children.map(content).join("") : typeof node === "boolean" ? "" : String(node ?? "");
  }
  const find = (predicate) => nodes(tree).find(predicate);
  function click(label) {
    find((node) => node.type === "button" && content(node) === label).props.onClick();
    render();
  }
  async function confirm() {
    const form = nodes(find((node) => node.type === "ModalDialog")).find((node) => node.type === "form");
    await form.props.onSubmit({ preventDefault() {} });
    render();
  }
  const change = (input, target) => { input.props.onChange({ target }); render(); };

  render();
  click("Edit");
  await Promise.resolve();
  render();
  click("Add Question");
  const questionLabels = () => nodes(tree).filter((node) => node.type === "label").map(content);
  assert.ok(questionLabels().some((label) => label === "Question text"));
  assert.ok(questionLabels().some((label) => label === "Choice 1"));
  assert.ok(questionLabels().some((label) => label === "Points"));
  for (const [type, expectedLabel] of [["true_false", "Correct answer"], ["identification", "Expected answer"], ["essay", "Suggested answer"], ["coding", "Programming language"]]) {
    const typeLabel = find((node) => node.type === "label" && content(node).startsWith("Question type"));
    change(nodes(typeLabel).find((node) => node.type === "select"), { value: type });
    assert.ok(questionLabels().some((label) => label.startsWith(expectedLabel)));
  }
  click("Cancel");
  change(find((node) => node.type === "input" && node.props.value === original.title), { value: "Revised Number Quiz" });
  assert.equal(writes.length, 0);
  click("Save Changes");
  click("Cancel");
  assert.equal(writes.length, 0);
  click("Save Changes");
  await confirm();
  assert.deepEqual(writes[0], { kind: "update", id: original._id, body: { title: "Revised Number Quiz", expectedVersion: 1 } });

  click("Close");
  assert.equal(writes.length, 1);
  await confirm();
  assert.equal(writes[1].body.status, "closed");
  click("Reopen");
  const date = "2099-03-12T14:30";
  change(find((node) => node.type === "input" && node.props.required && node.props.type === "datetime-local"), { value: date });
  const retakes = find((node) => node.type === "label" && content(node).includes("Students who already submitted"));
  change(nodes(retakes).find((node) => node.type === "input"), { checked: true });
  assert.equal(writes.length, 2);
  await confirm();
  assert.deepEqual(writes[2], { kind: "reopen", id: original._id, body: {
    dueDate: new Date(date).toISOString(), allowFirstAttempt: true, allowRetake: true, expectedVersion: 3,
  } });
  assert.ok(find((node) => node.props.role === "status" && content(node) === "Assessment reopened."));
});
