const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

test("teacher submission review retains student, assessment and grading status while showing count and each submission reason", async () => {
  const { transformWithOxc } = await import("../../client/node_modules/vite/dist/node/index.js");
  const source = fs.readFileSync(path.join(__dirname, "../../client/src/pages/teacher/Submissions.jsx"), "utf8")
    .replace(/^import .*;\r?\n/gm, "").replace("export default function", "function");
  const compiled = (await transformWithOxc(source, "Submissions.jsx", { jsx: { runtime: "classic", pragma: "h" } })).code;
  for (const [reason, count, label] of [["normal", 0, "Normal Submission"], ["tab_switch_limit", 3, "Automatically Submitted – Tab-Switch Limit Reached"], ["time_expired", 1, "Automatically Submitted – Time Expired"]]) {
    let index = 0;
    const selected = { _id: "submission", student: { name: "Saved Student" }, assessment: { title: "Saved Exam" },
      status: "graded", violationCount: count, submissionReason: reason, answers: [] };
    const dependencies = {
      h: (type, props, ...children) => ({ type, props: props || {}, children: children.flat(Infinity) }),
      React: { Fragment: "Fragment" }, PageHeader: "PageHeader", Panel: "Panel", SimpleTable: "SimpleTable", LoadingState: "LoadingState", api: {}, saveBlob() {},
      useState(value) { return [index++ === 5 ? selected : value, () => {}]; },
      useRef: () => ({ current: 0 }), useEffect() {}, useAsyncData: () => ({ data: [] }),
      displayScore: () => "5/8", displayPercentage: () => "62.5%", assessmentStudentName: () => "Saved Student",
    };
    const Component = new Function(...Object.keys(dependencies), `${compiled}; return Submissions;`)(...Object.values(dependencies));
    const tree = Component({});
    const text = node => node && typeof node === "object" ? node.children.map(text).join("") : typeof node === "boolean" ? "" : String(node ?? "");
    const content = text(tree);
    assert.match(content, /Saved Student/); assert.match(content, /Saved Exam/); assert.match(content, /Graded/);
    assert.ok(content.includes(`Tab-switch violations${count}`));
    assert.ok(content.includes(label));
    assert.match(content, /5\/8/);
  }
});
