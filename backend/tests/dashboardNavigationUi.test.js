const { test } = require("node:test");
const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const path = require("node:path");

const appFile = path.join(__dirname, "../../client/src/App.jsx");
const source = readFileSync(appFile, "utf8");

async function mount(role) {
  const { transformWithOxc } = await import("../../client/node_modules/vite/dist/node/index.js");
  const { notificationTarget } = await import("../../client/src/services/notificationTarget.js");
  const { code } = await transformWithOxc(source.replace(/^import .*;\r?\n/gm, "").replace("export default function", "function"), appFile, { jsx: { runtime: "classic", pragma: "h" } });
  const user = { id: `${role}-id`, role };
  const state = [];
  let index = 0;
  const dependencies = Object.fromEntries([...source.matchAll(/^import (\w+) from/gm)].map(([, name]) => [name, name]));
  Object.assign(dependencies, {
    notificationTarget,
    useAuth: () => ({ user }),
    useEffect() {},
    useState(initial) {
      const slot = index++;
      if (!(slot in state)) state[slot] = typeof initial === "function" ? initial() : initial;
      return [state[slot], (value) => { state[slot] = value; }];
    },
    window: { location: { hash: "" } },
    h: (type, props, ...children) => ({ type, props, children }),
  });
  const Dashboard = new Function(...Object.keys(dependencies), `${code}; return Dashboard;`)(...Object.values(dependencies));
  const render = () => { index = 0; return Dashboard(); };
  return {
    page: () => render().children.at(-1),
    navigate: (...args) => render().props.setActive(...args),
    notify: (notification) => render().props.onNotificationNavigate(notification),
  };
}

test("all roles resolve the shared settings page while Student cannot resolve Teacher reports", async () => {
  for (const role of ["admin", "teacher", "student"]) {
    const view = await mount(role);
    view.navigate("Settings");
    assert.equal(view.page().type, "ProfileSettings");
    if (role !== "student") continue;
    for (const destination of ["Grade Reports", "Notifications", "Progress"]) {
      view.navigate(destination);
      assert.equal(view.page().props.role, "status");
    }
  }
});

test("Teacher report, analytics, submissions, and AI destinations keep their own context", async () => {
  const view = await mount("teacher");
  view.navigate("Subjects");
  view.page().props.onNavigate("Grade Reports", { subjectId: "subject-a" });
  assert.equal(view.page().type, "GradeReports");
  assert.equal(view.page().props.initialSubjectId, "subject-a");
  view.navigate("Analytics");
  assert.equal(view.page().type, "Analytics");
  view.page().props.onViewSubmissions("assessment-a");
  assert.equal(view.page().type, "Submissions");
  assert.equal(view.page().props.assessmentId, "assessment-a");
  view.page().props.onClearAssessment();
  assert.equal(view.page().props.assessmentId, "");
  view.navigate("AI Quiz Generator", { subjectId: "subject-b" });
  assert.equal(view.page().type, "AIGenerator");
  assert.equal(view.page().props.initialSubjectId, "subject-b");
  view.navigate("AI Quiz Generator");
  assert.equal(view.page().props.initialSubjectId, "");
});

test("Student subject and assessment navigation does not carry stale context into notification destinations", async () => {
  const view = await mount("student");
  view.page().props.onNavigate("My Assessments", { assessmentId: "assessment-a" });
  assert.equal(view.page().props.initialAssessmentId, "assessment-a");
  view.navigate("Quiz Games", { subjectId: "subject-a" });
  assert.equal(view.page().props.initialSubjectId, "subject-a");
  view.notify({ _id: "notice-b", quizGame: "game-b", action: "results" });
  assert.equal(view.page().props.initialSubjectId, "");
  assert.equal(view.page().props.initialGameId, "game-b");
  assert.equal(view.page().props.initialView, "complete");
  view.notify({ _id: "notice-c", submission: "submission-c" });
  assert.equal(view.page().type, "GradeHistory");
  assert.equal(view.page().props.initialSubmissionId, "submission-c");
});
