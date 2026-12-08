const { test, afterEach, mock } = require("node:test");
const assert = require("node:assert/strict");
const mongoose = require("mongoose");
const Subject = require("../models/Subject");
const QuizGame = require("../models/QuizGame");
const QuizGameQuestion = require("../models/QuizGameQuestion");
const QuizGameAttempt = require("../models/QuizGameAttempt");
const controller = require("../controllers/quizGameController");

afterEach(() => mock.restoreAll());
const id = () => new mongoose.Types.ObjectId();
const response = () => ({ statusCode: 200, status(code) { this.statusCode = code; return this; }, json(body) { this.body = JSON.parse(JSON.stringify(body)); return this; } });
const query = (value) => ({ select() { return this; }, populate() { return this; }, lean() { return this; }, sort() { return this; }, then(resolve, reject) { return Promise.resolve(value).then(resolve, reject); } });

function fixture(settings = {}) {
  const teacher = id(), subject = id(), students = [id(), id()];
  const defaults = new QuizGame({ title: "Settings", teacher, subjectRef: subject, subject: "Science" });
  const game = { ...defaults.toObject(), status: "active", ...settings,
    questions: Array.from({ length: 8 }, (_, index) => new QuizGameQuestion({
      questionText: `Question ${index}`, createdBy: teacher, correctAnswer: "A",
      choices: ["Correct", "Wrong", "Other", "Last"].map((value, choice) => ({ label: "ABCD"[choice], value })),
    })),
  };
  const attempts = [];
  mock.method(Subject, "find", () => query([{ _id: subject }]));
  mock.method(QuizGame, "findOne", () => query(game));
  mock.method(QuizGame, "findById", () => query(game));
  mock.method(QuizGameAttempt, "findOne", (filter) => query(attempts.find((attempt) =>
    String(attempt.student) === String(filter.student) && (!filter._id || String(attempt._id) === String(filter._id))) || null));
  mock.method(QuizGameAttempt, "create", async (data) => {
    const attempt = new QuizGameAttempt(data);
    attempt.save = async () => attempt;
    attempts.push(attempt);
    return attempt;
  });
  mock.method(QuizGameAttempt, "findOneAndUpdate", async (filter, update) => {
    const attempt = attempts.find((item) => String(item._id) === String(filter._id) && String(item.student) === String(filter.student));
    if (!attempt || attempt.answers.length !== filter.answers.$size || attempt.completedAt) return null;
    if (Object.hasOwn(filter, "questionStartedAt") && attempt.questionStartedAt !== null) return null;
    if (update.$push) attempt.answers.push(update.$push.answers);
    if (update.$set) Object.assign(attempt, update.$set);
    return attempt;
  });
  async function call(handler, student = students[0], body = {}, attemptId) {
    const res = response();
    await handler({ user: { _id: student, role: "student" }, params: { id: game._id, attemptId }, body }, res);
    return res;
  }
  async function start(student = students[0]) { return (await call(controller.startGame, student)).body; }
  async function answer(started, index, correct = true, elapsed = 2, student = students[0]) {
    const attempt = attempts.find((item) => String(item._id) === started.attemptId);
    if (index) {
      const advanced = await call(controller.advanceAttemptQuestion, student, { questionId: started.game.questions[index]._id }, started.attemptId);
      assert.equal(advanced.statusCode, 200);
    }
    attempt.questionStartedAt = new Date(Date.now() - elapsed * 1000);
    const question = started.game.questions[index];
    return call(controller.answerAttemptQuestion, student, { questionId: question._id,
      selectedChoiceId: question.choices.find((choice) => choice.label === (correct ? "A" : "B"))._id,
      timeTaken: 0.001, pointsEarned: 99999 }, started.attemptId);
  }
  return { game, attempts, students, call, start, answer };
}

test("legacy false settings become automatic mechanics while preserving the selected timer", async () => {
  const f = fixture({ randomizeQuestions: false, randomizeChoices: false, timePerQuestion: 30,
    enablePoints: false, enableStreak: false, showCorrectAnswer: false, showLeaderboard: false });
  const started = await f.start();
  assert.equal(started.game.timePerQuestion, 30);
  for (const key of ["enablePoints", "enableStreak", "showCorrectAnswer", "showLeaderboard"]) assert.equal(started.game[key], true);
  assert.notDeepEqual(started.game.questions.map((q) => q._id), f.game.questions.map((q) => String(q._id)));
  assert.ok(started.game.questions.some((q) => q.choices.map((c) => c.label).join("") !== "ABCD"));
  assert.ok(started.questionStartedAt);
});

test("randomized questions and choice identities survive resume and grade correctly for separate players", async () => {
  const f = fixture();
  const first = await f.start(), second = await f.start(f.students[1]);
  assert.notEqual(first.attemptId, second.attemptId);
  assert.notDeepEqual(first.game.questions.map((q) => q._id), f.game.questions.map((q) => String(q._id)));
  assert.ok(first.game.questions.some((q) => q.choices.map((c) => c.label).join("") !== "ABCD"));
  assert.deepEqual((await f.start()).game.questions, first.game.questions);
  assert.deepEqual((await f.start(f.students[1])).game.questions, second.game.questions);
  assert.equal((await f.answer(first, 0)).body.answer.pointsEarned, 150);
  assert.equal((await f.answer(second, 0, false, 2, f.students[1])).body.score, 0);
  assert.equal(f.attempts[0].answers.length, 1);
  assert.equal(f.attempts[1].answers.length, 1);
});

test("combo bonuses follow scoring thresholds and reset after wrong answers and timeouts", async () => {
  const f = fixture(), started = await f.start();
  const points = [];
  for (let index = 0; index < 5; index++) points.push((await f.answer(started, index)).body.answer.pointsEarned);
  assert.deepEqual(points, [150, 170, 200, 150, 250]);
  assert.equal((await f.answer(started, 5, false)).body.currentStreak, 0);
  assert.equal((await f.answer(started, 6)).body.currentStreak, 1);
  const expired = await f.answer(started, 7, true, 16);
  assert.equal(expired.body.answer.isCorrect, false);
  assert.equal(expired.body.answer.pointsEarned, 0);
  assert.equal(expired.body.answer.selectedChoiceId, undefined);
  assert.equal(expired.body.currentStreak, 0);
  assert.equal(expired.body.unansweredQuestions, 1);
});

test("legacy disabled combos now award existing combo bonuses", async () => {
  const f = fixture({ enableStreak: false }), started = await f.start();
  await f.answer(started, 0);
  f.game.enableStreak = false;
  const feedback = (await f.answer(started, 1)).body;
  assert.equal(feedback.answer.pointsEarned, 170);
  assert.equal(feedback.score, 320);
  assert.equal(feedback.currentStreak, 2);
  assert.equal(feedback.bestStreak, 2);
});

test("legacy disabled points and hidden answers now award points and reveal the validated correct answer", async () => {
  const f = fixture({ enablePoints: false, showCorrectAnswer: false }), started = await f.start();
  for (let index = 0; index < 3; index++) {
    Object.assign(f.game, { enablePoints: false, showCorrectAnswer: false });
    const feedback = (await f.answer(started, index)).body;
    assert.equal(feedback.score, [150, 320, 520][index]);
    assert.equal(feedback.answer.pointsEarned, [150, 170, 200][index]);
    assert.equal(feedback.answer.correctAnswer, "Correct");
    assert.equal(feedback.answer.correctChoiceId, started.game.questions[index].choices.find((choice) => choice.label === "A")._id);
  }
});

test("saved games cannot disable automatic mechanics through an update request", async () => {
  const f = fixture();
  f.game.status = "draft";
  let saved = false;
  f.game.save = async () => { saved = true; };
  const fields = ["randomizeQuestions", "randomizeChoices", "enablePoints", "enableStreak", "showCorrectAnswer", "showLeaderboard"];
  const res = await f.call(controller.updateGame, undefined, { timePerQuestion: 60, ...Object.fromEntries(fields.map((key) => [key, false])) });
  assert.equal(res.statusCode, 200);
  assert.ok(saved);
  assert.equal(res.body.timePerQuestion, 60);
  fields.forEach((key) => assert.equal(res.body[key], true));
});

test("new game saves permanently enabled mechanics even when an older client sends false", async () => {
  const f = fixture();
  mock.method(Subject, "findOne", () => query({ _id: f.game.subjectRef, name: "Science" }));
  let stored;
  mock.method(QuizGame, "create", async (data) => { stored = data; return Object.assign(f.game, data); });
  const fields = ["randomizeQuestions", "randomizeChoices", "enablePoints", "enableStreak", "showCorrectAnswer", "showLeaderboard"];
  const res = await f.call(controller.createGame, undefined, { title: "Automatic", subjectRef: f.game.subjectRef,
    timePerQuestion: 20, ...Object.fromEntries(fields.map((key) => [key, false])) });
  assert.equal(res.statusCode, 201);
  assert.equal(stored.timePerQuestion, 20);
  fields.forEach((key) => { assert.equal(stored[key], true); assert.equal(res.body[key], true); });
});

test("legacy completed games show their leaderboard and retain recorded scores", async () => {
  const f = fixture({ showLeaderboard: false }), started = await f.start();
  const attempt = f.attempts[0];
  Object.assign(attempt, { completedAt: new Date(), score: 0, accuracy: 0 });
  Object.assign(f.game, { showLeaderboard: false, enablePoints: false, enableStreak: false });
  const result = await f.call(controller.studentResult);
  assert.equal(result.body.result.score, 0);
  assert.equal(result.body.game.showLeaderboard, true);
  assert.equal(result.body.game.enablePoints, true);
  f.game.showLeaderboard = false;
  mock.method(Subject, "exists", async () => true);
  mock.method(QuizGameAttempt, "find", () => query([{ ...attempt.toObject(), student: { _id: f.students[0], name: "Player" } }]));
  const board = await f.call(controller.leaderboard);
  assert.equal(board.statusCode, 200);
  assert.equal(board.body[0].score, 0);
});

test("server deadlines ignore forged client timing; retries preserve expired answers and no timer permits slow answers", async () => {
  const f = fixture(), started = await f.start();
  const expired = await f.answer(started, 0, true, 60);
  assert.equal(expired.body.answer.isCorrect, false);
  const question = started.game.questions[0];
  const retry = await f.call(controller.answerAttemptQuestion, f.students[0], { questionId: question._id,
    selectedChoiceId: question.choices.find((c) => c.label === "A")._id }, started.attemptId);
  assert.deepEqual(retry.body, expired.body);
  f.game.timePerQuestion = 0;
  const slow = (await f.answer(started, 1, true, 600)).body.answer;
  assert.equal(slow.isCorrect, true);
  assert.equal(slow.pointsEarned, 100);
});

test("resume preserves feedback; advancing starts the next timer once and cannot reset it", async () => {
  const f = fixture(), started = await f.start();
  await f.answer(started, 0);
  const resumed = await f.start();
  assert.equal(resumed.resume.awaitingAdvance, true);
  assert.equal(resumed.resume.questionStartedAt, null);
  const body = { questionId: started.game.questions[1]._id };
  const premature = await f.call(controller.answerAttemptQuestion, f.students[0], body, started.attemptId);
  assert.equal(premature.statusCode, 409);
  const advanced = await f.call(controller.advanceAttemptQuestion, f.students[0], body, started.attemptId);
  const repeated = await f.call(controller.advanceAttemptQuestion, f.students[0], body, started.attemptId);
  assert.equal(advanced.body.questionStartedAt, repeated.body.questionStartedAt);
  assert.equal((await f.start()).resume.awaitingAdvance, false);
  const foreign = await f.call(controller.advanceAttemptQuestion, f.students[1], body, started.attemptId);
  assert.equal(foreign.statusCode, 404);
  const bulk = await f.call(controller.submitAttempt, f.students[0], {}, started.attemptId);
  assert.equal(bulk.statusCode, 400);
});
