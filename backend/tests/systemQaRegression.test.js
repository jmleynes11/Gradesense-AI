const { test } = require("node:test");
const assert = require("node:assert/strict");
const { gradeObjective } = require("../services/gradingService");
const { validateQuestionPayload, normalizeQuestion } = require("../services/questionIntegrityService");
const { summarizeSubmission, summarizeFinalSubmission } = require("../services/submissionService");
const errorHandler = require("../middleware/errorHandler");

test("QA: objective grading preserves symbols, decimal points, and Unicode distinctions", () => {
  for (const [key, wrong] of [["C++", "C#"], ["2.5", "25"], ["日本語", "中文"], ["x > 5", "x < 5"]]) {
    assert.equal(gradeObjective({ answerKey: key, points: 5 }, wrong).score, 0);
    assert.equal(gradeObjective({ answerKey: key, points: 5 }, `  ${key}  `).score, 5);
  }
  assert.equal(gradeObjective({ answerKey: "Ampere", acceptableAnswers: ["A"], points: 2 }, "a").score, 2);
});

test("QA: valid symbol-distinct choices retain their exact answer key", () => {
  const value = validateQuestionPayload({ type: "multiple_choice", text: "Which language?", choices: ["C++", "C#", "Java", "Python"], answerKey: "C#" });
  assert.equal(value.choices.length, 4);
  assert.equal(value.answerKey, "C#");
});

test("QA: invalid True/False keys and nonpositive points cannot be saved", () => {
  for (const answerKey of [undefined, "", "maybe", 1]) assert.throws(() => validateQuestionPayload({ type: "true_false", text: "Water is a liquid", answerKey }), { status: 400 });
  for (const points of [-1, 0, "", false, {}, "NaN"]) assert.throws(() => validateQuestionPayload({ type: "identification", text: "Unit?", answerKey: "Ampere", points }), { status: 400 });
});

test("QA: generated all/none-of-the-above choices are rejected", () => {
  for (const option of ["All of the above", "None of the above", "ALL OF THE ABOVE."]) {
    const reasons = [];
    assert.equal(normalizeQuestion({ type: "multiple_choice", text: "Which voltage source?", correctAnswer: "Voltage battery", distractors: ["Voltage switch", "Voltage resistor", option] }, 0, reasons), null);
    assert.ok(reasons.length > 0);
  }
});

test("QA: generated identification questions cannot ask to define their own answer term", () => {
  const reasons = [];
  assert.equal(normalizeQuestion({ type: "identification", text: 'Define the term "voltage."', answerKey: "voltage", sourceEvidence: "Voltage is measured in volts." }, 0, reasons), null);
  assert.ok(reasons.length);
});

test("QA: configured passing marks are used for initial and recalculated submission totals", () => {
  const answers = [{ questionType: "multiple_choice", score: 8, finalScore: 8, pointsPossible: 10, aiStatus: "not_applicable" }];
  assert.equal(summarizeSubmission(answers, { passingMark: 90, questions: [{ points: 10 }] }).passStatus, "failed");
  assert.equal(summarizeFinalSubmission({ answers, passingMark: 90 }).passStatus, "failed");
  assert.equal(summarizeFinalSubmission({ answers, passingMark: 80 }).passStatus, "passed");
  assert.equal(summarizeFinalSubmission({ answers }).passStatus, "passed");
});

test("QA: API errors map validation/conflicts safely without leaking database details", () => {
  for (const [error, status, code] of [
    [{ name: "ValidationError", message: "password=private" }, 400, "VALIDATION_ERROR"],
    [{ code: 11000, message: "database private-email@example.invalid" }, 409, "DUPLICATE_RECORD"],
    [{ name: "Error", message: "mongodb://private:credential@host/database" }, 500, "INTERNAL_ERROR"],
    [{ type: "entity.parse.failed", status: 400, message: "private body" }, 400, "INVALID_JSON"],
    [{ name: "MulterError", code: "LIMIT_UNEXPECTED_FILE", message: "Unexpected field" }, 400, "LIMIT_UNEXPECTED_FILE"],
  ]) {
    const res = { status(n) { this.code = n; return this; }, json(data) { this.data = data; } };
    errorHandler(error, {}, res, () => assert.fail("unexpected next"));
    assert.equal(res.code, status);
    assert.equal(res.data.code, code);
    assert.doesNotMatch(JSON.stringify(res.data), /private|credential/);
  }
});

async function authHarness(entries, me = async () => ({ user: { role: "teacher" } })) {
  const fs = require("node:fs/promises"), path = require("node:path");
  const { transformWithOxc } = await import("../../client/node_modules/vite/dist/node/index.js");
  const source = (await fs.readFile(path.join(__dirname, "../../client/src/context/AuthContext.jsx"), "utf8"))
    .replace(/^import .*;\r?\n/gm, "").replace(/export function /g, "function ");
  const compiled = (await transformWithOxc(source, "AuthContext.jsx", { jsx: { runtime: "classic", pragma: "h" } })).code;
  const values = new Map(Object.entries(entries)), effects = [], updates = [];
  const dependencies = {
    createContext: () => ({ Provider: "Provider" }), useContext: () => ({}), useMemo: (fn) => fn(),
    useState: (fn) => [typeof fn === "function" ? fn() : fn, (value) => updates.push(value)],
    useEffect: (fn) => effects.push(fn), api: { me },
    localStorage: { getItem: (key) => values.get(key) ?? null, setItem: (key, value) => values.set(key, value), removeItem: (key) => values.delete(key) },
    h: (type, props) => ({ type, props }),
  };
  const Provider = new Function(...Object.keys(dependencies), `${compiled}; return AuthProvider;`)(...Object.values(dependencies));
  return { render: () => Provider({ children: null }), effects, values, updates };
}

test("QA: malformed cached authentication data cannot crash the application", async () => {
  const state = await authHarness({ gradesense_user: "{broken", gradesense_token: "synthetic" });
  assert.equal(state.render().props.value.user, null);
});

test("QA: cached users without a session token cannot enter the dashboard", async () => {
  const state = await authHarness({ gradesense_user: JSON.stringify({ role: "teacher" }) });
  assert.equal(state.render().props.value.user, null);
});

test("QA: rejected saved sessions clear cached identity and return to login", async () => {
  const state = await authHarness({ gradesense_user: JSON.stringify({ role: "teacher" }), gradesense_token: "synthetic" }, async () => { throw Object.assign(new Error("Expired"), { status: 401 }); });
  state.render(); state.effects.forEach((fn) => fn());
  await new Promise(setImmediate);
  assert.equal(state.values.has("gradesense_token"), false);
  assert.equal(state.values.has("gradesense_user"), false);
  assert.equal(state.updates.at(-1), null);
});

test("QA: socket URLs preserve api-prefixed production hostnames", async () => {
  const fs = require("node:fs/promises"), path = require("node:path");
  const original = await fs.readFile(path.join(__dirname, "../../client/src/services/socket.js"), "utf8");
  const apiSource = await fs.readFile(path.join(__dirname, "../../client/src/services/api.js"), "utf8");
  const socketSource = original.replace(/^import .*;\r?\n/gm, "").replace("export function", "function");
  for (const [api, expected] of [["https://api.example.invalid/api", "https://api.example.invalid"], ["https://school.example.invalid/api/", "https://school.example.invalid"], ["http://localhost:5000/api", "http://localhost:5000"]]) {
    let actual;
    const source = apiSource.replaceAll("import.meta.env", JSON.stringify({ VITE_API_URL: api, PROD: api.startsWith("https:") }));
    const { API_ROOT } = await import(`data:text/javascript;base64,${Buffer.from(source).toString("base64")}`);
    const connect = new Function("io", "localStorage", "API_ROOT", `${socketSource}; return connectStudentSocket;`)((url) => { actual = url; return { on() {} }; }, { getItem: () => "synthetic" }, API_ROOT);
    connect("student", () => {});
    assert.equal(actual, expected);
  }
});
