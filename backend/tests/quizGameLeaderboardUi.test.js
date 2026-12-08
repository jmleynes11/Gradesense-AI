const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const games = [
  { _id: "one", title: "First Game", completed: true, showLeaderboard: true, questions: [], participants: 5 },
  { _id: "two", title: "Second Game", completed: true, showLeaderboard: true, questions: [], participants: 1 },
];
const rankings = {
  one: Array.from({ length: 5 }, (_, index) => ({
    _id: `first-${index}`, rank: index + 1, student: { name: `First Player ${index + 1}` },
    score: 500 - index * 100, accuracy: 100 - index * 10, completionTime: 61 + index,
  })),
  two: [{ _id: "second", rank: 1, student: { name: "Second Player" }, score: 9000, accuracy: 75, completionTime: 9 }],
};

async function mount({ props = {}, autoAnimations = true, ...overrides } = {}) {
  const { transformWithOxc } = await import("../../client/node_modules/vite/dist/node/index.js");
  const source = fs.readFileSync(path.join(__dirname, "../../client/src/pages/student/StudentQuizGames.jsx"), "utf8");
  const code = (await transformWithOxc(source.replace(/^import .*;\r?\n/gm, "").replace("export default function", "function"), "StudentQuizGames.jsx", { jsx: { runtime: "classic", pragma: "h" } })).code;
  const states = [], effects = [], calls = [], soundEvents = [];
  const timers = new Map();
  const timeouts = new Map();
  let now = Date.now();
  let timerId = 0;
  let index = 0, dirty = false, tree, pending = [];
  let effectsEnabled = true;
  const api = {
    async quizGameStudentDashboard() { return { games, recentGames: [], stats: {} }; },
    async quizGameStudentResult(id) {
      return { game: games.find((game) => game._id === id), result: { score: 500, accuracy: 100, correctAnswers: 5, completionTime: 61, rank: 1 } };
    },
    async quizGameLeaderboard(id) { calls.push(id); return rankings[id] || []; },
    async advanceQuizGameQuestion() { return { questionStartedAt: new Date(now).toISOString(), serverNow: new Date(now).toISOString() }; },
    ...overrides,
  };
  const dependencies = {
    h: (type, props, ...children) => ({ type, props: props || {}, children: children.flat(Infinity) }),
    React: { Fragment: "fragment" }, api,
    Date: class extends Date { constructor(...args) { super(...(args.length ? args : [now])); } static now() { return now; } },
    document: { getElementById: () => null },
    window: {
      setInterval(callback) { timers.set(++timerId, callback); return timerId; },
      clearInterval(id) { timers.delete(id); },
      setTimeout(callback, delay) { timeouts.set(++timerId, { callback, due: now + delay }); return timerId; },
      clearTimeout(id) { timeouts.delete(id); },
    },
    useQuizGameSounds: () => ({ effectsEnabled, setEffectsEnabled(value) { effectsEnabled = value; dirty = true; }, stopAll() {}, stopMusic() {}, startMusic() {}, async unlock() {}, play(name) { if (effectsEnabled) soundEvents.push(name); } }),
    useMemo: (callback) => callback(),
    useRef(initial) { const key = index++; return states[key] ||= { current: initial }; },
    useState(initial) {
      const key = index++;
      if (!(key in states)) states[key] = initial;
      return [states[key], (next) => { states[key] = typeof next === "function" ? next(states[key]) : next; dirty = true; }];
    },
    useEffect(callback, deps) {
      const key = index++;
      const previous = effects[key];
      if (!previous || deps.some((value, offset) => !Object.is(value, previous.deps[offset]))) {
        pending.push(() => { previous?.cleanup?.(); effects[key] = { deps, cleanup: callback() }; });
      }
    },
  };
  for (const name of ["ArrowLeft", "CheckCircle2", "Clock", "Gamepad2", "Medal", "Play", "Target", "Trophy", "Volume2", "VolumeX", "Zap", "PageHeader", "Panel", "BrandLogo"]) dependencies[name] = name;
  const Component = new Function(...Object.keys(dependencies), `${code}; return StudentQuizGames;`)(...Object.values(dependencies));
  const render = () => { index = 0; dirty = false; pending = []; tree = Component(props); for (const effect of pending) effect(); };
  async function flush() { for (let step = 0; step < 50; step++) { await Promise.resolve(); if (dirty) render(); } }
  const nodes = (node) => node && typeof node === "object" ? [node, ...node.children.flatMap(nodes)] : [];
  const text = (node) => node && typeof node === "object" ? node.children.map(text).join("") : typeof node === "boolean" ? "" : String(node ?? "");
  async function click(label, offset = 0) {
    const button = nodes(tree).filter((node) => node.type === "button" && text(node) === label)[offset];
    assert.ok(button, `Missing ${label}`);
    assert.ok(!button.props.disabled, `${label} is disabled`);
    await button.props.onClick();
    await flush();
    if (autoAnimations && label === "PLAY NOW") for (let step = 0; step < 3; step++) await tick(1000);
    if (autoAnimations && label === "CONTINUE") await tick(250);
  }
  async function select(id) {
    const selector = nodes(tree).find((node) => node.props["aria-label"] === "Quiz Game leaderboard");
    assert.ok(selector);
    selector.props.onChange({ target: { value: id } });
    await flush();
  }
  render(); await flush();
  async function tick(milliseconds = 1000) {
    now += milliseconds;
    for (const callback of [...timers.values()]) callback();
    for (const [id, timeout] of [...timeouts]) if (timeout.due <= now) { timeouts.delete(id); await timeout.callback(); }
    await flush();
  }
  return { calls, click, select, flush, tick, soundEvents, nodes: () => nodes(tree), text: () => text(tree) };
}

test("completed cards link above Completed to their own leaderboard and retain ranking card styling", async () => {
  const ui = await mount();
  const nodes = ui.nodes();
  assert.ok(nodes.findIndex((node) => node.type === "button" && node.children.includes("VIEW LEADERBOARD")) < nodes.findIndex((node) => node.type === "span" && node.children.includes("Completed")));
  await ui.click("VIEW LEADERBOARD");
  assert.deepEqual(ui.calls, ["one"]);
  assert.match(ui.text(), /First Player 1/);
  assert.match(ui.text(), /First Player 5/);
  assert.match(ui.text(), /500 XP100% accuracy - 1:01/);
  assert.doesNotMatch(ui.text(), /Second Player/);
  assert.ok(ui.nodes().some((node) => node.props.className === "grid gap-4 md:grid-cols-3"));
  assert.ok(ui.nodes().some((node) => node.props.className === "rounded-2xl border p-5 text-center border-yellow-400/50 bg-yellow-400/10 md:-mt-4"));
  assert.equal(ui.nodes().filter((node) => node.type === "Medal").length, 3);
  await ui.click("Game Lobby");
  await ui.click("VIEW LEADERBOARD", 1);
  assert.deepEqual(ui.calls, ["one", "two"]);
  assert.match(ui.text(), /Second Player/);
  assert.doesNotMatch(ui.text(), /First Player/);
});

test("reopened completed games display their rankings above the unchanged completion panel", async () => {
  const ui = await mount({ props: { initialView: "complete", initialGameId: "one" } });
  assert.deepEqual(ui.calls, ["one"]);
  const text = ui.text();
  assert.ok(text.indexOf("LEADERBOARD") < text.indexOf("Challenge Complete"));
  assert.ok(text.indexOf("First Player 5") < text.indexOf("COMPLETED"));
  assert.match(text, /Final Score/);
  const completed = ui.nodes().find((node) => node.type === "button" && node.props.disabled);
  assert.equal(completed.props.className, "cursor-not-allowed rounded-xl bg-green-500/20 px-5 py-3 font-black text-green-100");
});

test("the Leaderboard navigation loads a game and selection replaces its rankings", async () => {
  const ui = await mount();
  await ui.click("Leaderboard");
  assert.deepEqual(ui.calls, ["one"]);
  await ui.select("two");
  assert.deepEqual(ui.calls, ["one", "two"]);
  assert.match(ui.text(), /Second Player/);
  assert.doesNotMatch(ui.text(), /First Player/);
  await ui.select("one");
  assert.match(ui.text(), /First Player 1/);
  assert.doesNotMatch(ui.text(), /Second Player/);
});

test("late responses from another game cannot overwrite the selected leaderboard", async () => {
  let finishFirst;
  const ui = await mount({
    props: { initialView: "leaderboard", initialGameId: "one" },
    quizGameLeaderboard(id) { return id === "one" ? new Promise((resolve) => { finishFirst = resolve; }) : Promise.resolve(rankings.two); },
  });
  await ui.select("two");
  assert.match(ui.text(), /Second Player/);
  finishFirst(rankings.one);
  await ui.flush();
  assert.match(ui.text(), /Second Player/);
  assert.doesNotMatch(ui.text(), /First Player/);
});

test("empty and failed leaderboards clear the previous game's players", async () => {
  const ui = await mount({ async quizGameLeaderboard(id) { return id === "one" ? rankings.one : []; } });
  await ui.click("Leaderboard");
  await ui.select("two");
  assert.match(ui.text(), /No completed attempts yet/);
  assert.doesNotMatch(ui.text(), /First Player/);
  const failed = await mount({ async quizGameLeaderboard(id) { if (id === "two") throw new Error("Leaderboard unavailable"); return rankings.one; } });
  await failed.click("Leaderboard");
  await failed.select("two");
  assert.match(failed.text(), /Leaderboard unavailable/);
  assert.doesNotMatch(failed.text(), /First Player/);
});

function playableSession(settings = {}, count = 3) {
  return { attemptId: "secure-attempt", game: { _id: "secure-game", title: "Secure Challenge", timePerQuestion: 0,
    showCorrectAnswer: true, showLeaderboard: false, enablePoints: true, enableStreak: true,
    questions: Array.from({ length: count }, (_, index) => ({ _id: `question-${index}`, questionText: `Secure Question ${index + 1}`,
      // Deliberately shuffled; the client has no correct-choice field.
      choices: [{ _id: `wrong-${index}`, label: "B", value: "Switch" }, { _id: `right-${index}`, label: "A", value: "Battery" }] })), ...settings } };
}

test("interrupted game resumes at the next unanswered question with saved score and combo", async () => {
  const session = playableSession({}, 2);
  session.resume = { startedAt: new Date().toISOString(), serverNow: new Date().toISOString(), questionStartedAt: new Date().toISOString(),
    answers: [{ questionId: "question-0", isCorrect: true, pointsEarned: 150 }], score: 150, currentStreak: 1, bestStreak: 1 };
  let answered;
  const ui = await mount({
    async quizGameStudentDashboard() { return { games: [session.game], stats: {}, recentGames: [] }; },
    async startQuizGame() { return session; },
    async answerQuizGameQuestion(id, input) { answered = input.questionId; return { answer: { questionId: input.questionId, isCorrect: true, pointsEarned: 170 }, score: 320, currentStreak: 2, bestStreak: 2 }; },
  });
  await ui.click("PLAY NOW");
  assert.match(ui.text(), /Secure Question 2/);
  assert.doesNotMatch(ui.text(), /Secure Question 1/);
  assert.match(ui.text(), /150/);
  await ui.click("BBattery");
  assert.equal(answered, "question-1");
  assert.match(ui.text(), /COMBO x2/);
});

test("fully answered interrupted games resume locked feedback and finalize without a second answer", async () => {
  const session = playableSession({}, 1);
  session.resume = { startedAt: new Date().toISOString(), serverNow: new Date().toISOString(), questionStartedAt: new Date().toISOString(),
    answers: [{ questionId: "question-0", selectedChoiceId: "right-0", isCorrect: true, pointsEarned: 150 }], score: 150, currentStreak: 1, bestStreak: 1 };
  let finalized = false;
  const ui = await mount({
    async quizGameStudentDashboard() { return { games: [session.game], stats: {}, recentGames: [] }; },
    async startQuizGame() { return session; },
    async answerQuizGameQuestion() { assert.fail("Saved answer must remain locked"); },
    async submitQuizGameAttempt(id) { assert.equal(id, session.attemptId); finalized = true; return { score: 150, accuracy: 100, correctAnswers: 1, bestStreak: 1, completionTime: 2 }; },
  });
  await ui.click("PLAY NOW");
  assert.match(ui.text(), /PERFECT!/);
  await ui.click("COMPLETE CHALLENGE");
  assert.ok(finalized);
  assert.match(ui.text(), /Challenge Complete150Final Score/);
});

test("student completes key-free questions using server feedback, retaining points, combos, sounds and review", async () => {
  const session = playableSession();
  const submitted = [];
  let finalized = false;
  const ui = await mount({
    async quizGameStudentDashboard() { return { games: [{ ...session.game, numberOfQuestions: 3 }], stats: {}, recentGames: [] }; },
    async startQuizGame() { return session; },
    async answerQuizGameQuestion(id, input) {
      assert.equal(id, session.attemptId);
      assert.deepEqual(Object.keys(input).sort(), ["questionId", "selectedChoiceId", "timeTaken"]);
      const index = submitted.length;
      submitted.push(input);
      const isCorrect = index < 2;
      return { answer: { questionId: input.questionId, selectedChoiceId: input.selectedChoiceId, selectedAnswer: isCorrect ? "Battery" : "Switch",
        correctChoiceId: `right-${index}`, correctAnswer: "Battery", isCorrect, pointsEarned: [150, 170, 0][index] },
        score: [150, 320, 320][index], currentStreak: [1, 2, 0][index], bestStreak: index ? 2 : 1 };
    },
    async submitQuizGameAttempt(id, input) {
      assert.equal(id, session.attemptId);
      assert.deepEqual(Object.keys(input), ["completionTime"]);
      finalized = true;
      return { score: 320, accuracy: 67, correctAnswers: 2, bestStreak: 2, completionTime: 3, rank: 1 };
    },
  });
  await ui.click("PLAY NOW");
  assert.doesNotMatch(ui.text(), /PERFECT|Correct Answer/);
  for (let index = 0; index < 3; index++) {
    await ui.click(index < 2 ? "BBattery" : "ASwitch");
    assert.equal(submitted[index].selectedChoiceId, index < 2 ? `right-${index}` : `wrong-${index}`);
    assert.match(ui.text(), index < 2 ? /PERFECT!/ : /NOT QUITE!.*Correct Answer: Battery/);
    assert.ok(ui.nodes().find((node) => node.type === "button" && node.props.className?.includes("border-green-400") && node.children.some((child) => child?.children?.includes("Battery"))));
    if (index === 1) assert.match(ui.text(), /COMBO x2/);
    await ui.click(index < 2 ? "CONTINUE" : "COMPLETE CHALLENGE");
  }
  assert.ok(finalized);
  assert.match(ui.text(), /Challenge Complete320Final Score/);
  assert.ok(["correct", "incorrect", "points", "streak", "complete"].every((name) => ui.soundEvents.includes(name)));
});

test("answer requests block duplicate clicks and retry the original choice after a lost response", async () => {
  const session = playableSession({}, 1);
  let rejectAnswer, requests = 0;
  const inputs = [];
  const ui = await mount({
    async quizGameStudentDashboard() { return { games: [session.game], stats: {}, recentGames: [] }; },
    async startQuizGame() { return session; },
    answerQuizGameQuestion(id, input) {
      inputs.push(input);
      requests++;
      if (requests > 1) return Promise.resolve({ answer: { selectedChoiceId: input.selectedChoiceId, selectedAnswer: "Battery", isCorrect: true, pointsEarned: 150 }, score: 150, currentStreak: 1, bestStreak: 1 });
      return new Promise((resolve, reject) => { rejectAnswer = reject; });
    },
  });
  await ui.click("PLAY NOW");
  const choice = ui.nodes().find((node) => node.type === "button" && node.children.some((child) => child?.children?.includes("Battery")));
  const request = choice.props.onClick();
  await choice.props.onClick();
  await ui.flush();
  assert.equal(requests, 1);
  assert.match(ui.text(), /Checking answer/);
  rejectAnswer(new Error("Connection lost"));
  await request;
  await ui.flush();
  assert.match(ui.text(), /Connection lost/);
  assert.ok(ui.nodes().find((node) => node.type === "button" && node.props.disabled && node.children.some((child) => child?.children?.includes("Battery"))));
  await ui.click("RETRY ANSWER");
  assert.deepEqual(inputs[1], inputs[0]);
  assert.match(ui.text(), /PERFECT!/);
});

test("timeout is saved server-side, supports retry, and completes without exposing a hidden key", async () => {
  const session = playableSession({ timePerQuestion: 1, showCorrectAnswer: false }, 1);
  let requests = 0;
  const ui = await mount({
    async quizGameStudentDashboard() { return { games: [session.game], stats: {}, recentGames: [] }; },
    async startQuizGame() { return session; },
    async answerQuizGameQuestion(id, input) {
      assert.equal(input.selectedChoiceId, undefined);
      assert.equal(input.timeTaken, 1);
      if (++requests === 1) throw new Error("Timeout save failed");
      return { answer: { questionId: input.questionId, selectedAnswer: "", isCorrect: false, pointsEarned: 0 }, score: 0, currentStreak: 0, bestStreak: 0 };
    },
    async submitQuizGameAttempt() { return { score: 0, accuracy: 0, correctAnswers: 0, bestStreak: 0, completionTime: 1 }; },
  });
  await ui.click("PLAY NOW");
  await ui.tick();
  assert.match(ui.text(), /Timeout save failed/);
  await ui.click("RETRY ANSWER");
  assert.doesNotMatch(ui.text(), /TIME'S UP!/);
  assert.doesNotMatch(ui.text(), /Correct Answer:/);
  assert.ok(ui.soundEvents.includes("timeout"));
  await ui.tick(0);
  assert.match(ui.text(), /Challenge Complete0Final Score/);
});

test("hidden-answer games advance without a review click and skip disabled points, combos and leaderboard", async () => {
  const session = playableSession({ showCorrectAnswer: false, enablePoints: false, enableStreak: false }, 2);
  const advanced = [], answered = [];
  const ui = await mount({
    async quizGameStudentDashboard() { return { games: [session.game], stats: {}, recentGames: [] }; },
    async startQuizGame() { return session; },
    async advanceQuizGameQuestion(attemptId, questionId) {
      advanced.push(questionId);
      return { questionStartedAt: new Date().toISOString(), serverNow: new Date().toISOString() };
    },
    async answerQuizGameQuestion(attemptId, input) {
      answered.push(input.questionId);
      return { answer: { questionId: input.questionId, selectedChoiceId: input.selectedChoiceId, isCorrect: true, pointsEarned: 0 },
        score: 0, currentStreak: 0, bestStreak: 0 };
    },
    async submitQuizGameAttempt() { return { score: 0, accuracy: 100, correctAnswers: 2, bestStreak: 0, completionTime: 2 }; },
  });
  await ui.click("PLAY NOW");
  assert.doesNotMatch(ui.text(), /POINTS|COMBO/);
  await ui.click("BBattery");
  assert.doesNotMatch(ui.text(), /PERFECT|Correct Answer|CONTINUE/);
  await ui.tick(0);
  await ui.tick(250);
  assert.match(ui.text(), /Secure Question 2/);
  assert.deepEqual(advanced, ["question-1"]);
  await ui.click("BBattery");
  await ui.tick(0);
  assert.deepEqual(answered, ["question-0", "question-1"]);
  assert.match(ui.text(), /Challenge Complete/);
  assert.doesNotMatch(ui.text(), /VIEW LEADERBOARD|Best Combo/);
  assert.deepEqual(ui.calls, []);
});

test("timeout reveals the enabled answer briefly then automatically starts a full next-question timer", async () => {
  const session = playableSession({ timePerQuestion: 10 }, 2);
  let submitted = 0;
  const ui = await mount({
    async quizGameStudentDashboard() { return { games: [session.game], stats: {}, recentGames: [] }; },
    async startQuizGame() { return session; },
    async answerQuizGameQuestion(attemptId, input) {
      submitted++;
      assert.equal(input.selectedChoiceId, undefined);
      return { answer: { questionId: input.questionId, isCorrect: false, correctChoiceId: "right-0", correctAnswer: "Battery", pointsEarned: 0 },
        score: 0, currentStreak: 0, bestStreak: 0 };
    },
  });
  await ui.click("PLAY NOW");
  await ui.tick(10000);
  assert.equal(submitted, 1);
  assert.match(ui.text(), /TIME'S UP!.*Correct Answer: Battery/);
  await ui.tick(1500);
  await ui.tick(250);
  assert.match(ui.text(), /Secure Question 2/);
  // Function components remain unexpanded in this focused hook harness.
  assert.ok(ui.nodes().some((node) => node.props.total === 10 && node.props.remaining === 10));
});

test("no-timer games remain playable after long delays", async () => {
  const session = playableSession({}, 1);
  const ui = await mount({
    async quizGameStudentDashboard() { return { games: [session.game], stats: {}, recentGames: [] }; },
    async startQuizGame() { return session; },
    async answerQuizGameQuestion() { assert.fail("No timer must not submit an answer"); },
  });
  await ui.click("PLAY NOW");
  await ui.tick(600000);
  assert.ok(ui.nodes().some((node) => node.type === "button" && !node.props.disabled && node.children.some((child) => child?.children?.includes("Battery"))));
});

test("3-2-1 countdown starts the server attempt only after its final number without another action", async () => {
  let starts = 0;
  const session = playableSession({ timePerQuestion: 15 }, 1);
  const ui = await mount({ autoAnimations: false,
    async quizGameStudentDashboard() { return { games: [session.game], stats: {}, recentGames: [] }; },
    async startQuizGame() { starts++; return session; },
  });
  await ui.click("PLAY NOW");
  assert.equal(starts, 0);
  assert.match(ui.text(), /GET READY3QUESTION 1/);
  assert.doesNotMatch(ui.text(), /Secure Question/);
  await ui.tick(1000);
  assert.match(ui.text(), /GET READY2QUESTION 1/);
  await ui.tick(1000);
  assert.match(ui.text(), /GET READY1QUESTION 1/);
  assert.equal(starts, 0);
  await ui.tick(1000);
  assert.equal(starts, 1);
  assert.match(ui.text(), /Secure Question 1/);
  assert.ok(ui.nodes().some((node) => node.props["aria-label"] === "Question time remaining" && node.props["aria-valuenow"] === 15));
});

test("leaving countdown cancels the delayed start", async () => {
  const session = playableSession();
  const ui = await mount({ autoAnimations: false,
    async quizGameStudentDashboard() { return { games: [session.game], stats: {}, recentGames: [] }; },
    async startQuizGame() { assert.fail("Cancelled countdown cannot start an attempt"); },
  });
  await ui.click("PLAY NOW");
  await ui.click("Game Lobby");
  await ui.tick(5000);
  assert.doesNotMatch(ui.text(), /GET READY|Secure Question/);
});

test("question introduction finishes before starting its server timer; the bar follows elapsed time", async () => {
  const session = playableSession({ timePerQuestion: 15 }, 2);
  let advances = 0;
  const ui = await mount({
    async quizGameStudentDashboard() { return { games: [session.game], stats: {}, recentGames: [] }; },
    async startQuizGame() { return session; },
    async answerQuizGameQuestion(id, input) { return { answer: { selectedChoiceId: input.selectedChoiceId, isCorrect: true, correctAnswer: "Battery" }, score: 150, currentStreak: 1, bestStreak: 1 }; },
    async advanceQuizGameQuestion() { advances++; return { questionStartedAt: new Date().toISOString(), serverNow: new Date().toISOString() }; },
  });
  await ui.click("PLAY NOW");
  await ui.tick(1250);
  assert.ok(ui.nodes().some((node) => node.props["aria-label"] === "Question time remaining" && node.props["aria-valuenow"] === 13.8));
  await ui.click("BBattery");
  const button = ui.nodes().find((node) => node.type === "button" && node.children.includes("CONTINUE"));
  await button.props.onClick(); await ui.flush();
  assert.match(ui.text(), /UP NEXTQUESTION 2/);
  assert.doesNotMatch(ui.text(), /Secure Question 2/);
  assert.equal(advances, 0);
  await ui.tick(250);
  assert.equal(advances, 1);
  assert.match(ui.text(), /Secure Question 2/);
  assert.ok(ui.nodes().some((node) => node.props["aria-label"] === "Question time remaining" && node.props["aria-valuenow"] === 15));
});

test("floating awards use recorded points and distinguish the existing combo bonus; results retain recorded statistics", async () => {
  const session = playableSession({ scoring: { streakBonus2: 20 } }, 2);
  let answers = 0;
  const ui = await mount({
    async quizGameStudentDashboard() { return { games: [session.game], stats: {}, recentGames: [] }; },
    async startQuizGame() { return session; },
    async answerQuizGameQuestion(id, input) { answers++; return { answer: { selectedChoiceId: input.selectedChoiceId, isCorrect: true, pointsEarned: answers === 1 ? 150 : 170 }, score: answers === 1 ? 150 : 320, currentStreak: answers, bestStreak: answers }; },
    async submitQuizGameAttempt() { return { score: 320, correctAnswers: 2, incorrectAnswers: 0, unansweredQuestions: 0, accuracy: 100, bestStreak: 2, status: "completed", completionTime: 12 }; },
  });
  await ui.click("PLAY NOW");
  await ui.click("BBattery");
  assert.match(ui.text(), /\+150 XP/);
  await ui.click("CONTINUE");
  await ui.click("BBattery");
  assert.match(ui.text(), /\+170 XPIncludes \+20 combo bonus/);
  assert.equal(answers, 2);
  await ui.click("COMPLETE CHALLENGE");
  assert.match(ui.text(), /Challenge Complete320Final Score/);
  assert.match(ui.text(), /Incorrect Answers0Unanswered Questions0Accuracy100%Best Combox2StatusCompleted/);
  assert.deepEqual(ui.calls, []);
});

test("last-five-second urgency is synchronized and effects mute suppresses countdown sounds", async () => {
  const session = playableSession({ timePerQuestion: 10 }, 1);
  const ui = await mount({
    async quizGameStudentDashboard() { return { games: [session.game], stats: {}, recentGames: [] }; },
    async startQuizGame() { return session; },
  });
  await ui.click("PLAY NOW");
  await ui.tick(5000);
  assert.ok(ui.nodes().some((node) => node.props["data-urgent"] === true));
  const events = ui.soundEvents.length;
  ui.nodes().find((node) => node.props["aria-label"] === "Mute Quiz Arena sound effects").props.onClick();
  await ui.flush();
  await ui.tick(1000);
  assert.equal(ui.soundEvents.length, events);
  assert.ok(ui.nodes().some((node) => node.props["aria-label"] === "Question time remaining" && node.props["aria-valuenow"] === 4));
});
