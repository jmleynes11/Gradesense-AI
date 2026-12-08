const { test } = require("node:test");
const assert = require("node:assert/strict");
const { randomUUID } = require("node:crypto");
const mongoose = require("mongoose");
const express = require("express");
const User = require("../models/User");
const Subject = require("../models/Subject");
const QuizGame = require("../models/QuizGame");
const QuizGameQuestion = require("../models/QuizGameQuestion");
const QuizGameAttempt = require("../models/QuizGameAttempt");
const Notification = require("../models/Notification");
const { signSession } = require("../services/authSession");

// Opt in explicitly: this creates disposable fixtures in the configured database.
test("Quiz Arena BUG-002/BUG-003 authenticated API and MongoDB regression", {
  skip: process.env.RUN_QUIZ_GAME_INTEGRATION !== "1", timeout: 120000,
}, async (t) => {
  require("dotenv").config({ path: require("node:path").join(__dirname, "../.env"), quiet: true });
  const run = `quiz-regression-${randomUUID()}`;
  const userIds = Array.from({ length: 3 }, () => new mongoose.Types.ObjectId());
  const subjectId = new mongoose.Types.ObjectId();
  let server;
  try {
    await mongoose.connect(process.env.MONGO_URI, { autoIndex: false, serverSelectionTimeoutMS:10000 });
    const users = [];
    for (const [index, role] of ["teacher", "student", "student"].entries()) {
      users.push(await User.create({ _id: userIds[index], firstName: "Quiz", lastName: `Regression ${index}`,
        email: `${run}-${index}@example.invalid`, password: randomUUID(), role, isActive: true }));
    }
    const [teacher, student, outsider] = users;
    await Subject.create({ _id: subjectId, name: run, code: run, teacher: teacher._id, students: [student._id] });
    const app = express();
    app.use(express.json());
    app.use("/api/quiz-games", require("../routes/quizGameRoutes"));
    app.use((error, req, res, next) => res.status(500).json({ message: error.message }));
    server = await new Promise((resolve) => { const instance = app.listen(0, "127.0.0.1", () => resolve(instance)); });
    const base = `http://127.0.0.1:${server.address().port}/api/quiz-games`;
    async function api(method, path, body, user = teacher, expected = 200) {
      const response = await fetch(base + path, { method, headers: { "Content-Type": "application/json", Authorization: `Bearer ${signSession(user)}` },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
      const data = await response.json();
      assert.equal(response.status, expected, `${method} ${path}: ${JSON.stringify(data)}`);
      return data;
    }
    function noKey(value) {
      if (!value || typeof value !== "object") return;
      for (const [key, child] of Object.entries(value)) {
        assert.ok(!["correctAnswer", "correctAnswerValue", "correctChoiceId", "answerKey", "isCorrect"].includes(key), `Leaked ${key}`);
        noKey(child);
      }
    }
    async function createGame(settings = {}, count = 1) {
      const game = await api("POST", "/", { title: run, subjectRef: subjectId, ...settings }, teacher, 201);
      const questions = [];
      for (let index = 0; index < count; index++) {
        questions.push(await api("POST", `/${game._id}/questions`, { questionText: `Question ${index + 1}`,
          choices: ["Battery", "Switch", "Fuse", "Resistor"], correctAnswer: "A" }, teacher, 201));
      }
      return { game, questions };
    }
    const { game, questions } = await createGame({ randomizeQuestions: true, randomizeChoices: true }, 5);
    await t.test("edit, reorder and removal return subjectRef and persist", async () => {
      const edited = await api("PUT", `/${game._id}`, { description: "Edited regression game" });
      assert.equal(edited.description, "Edited regression game");
      assert.equal(edited.subjectRef._id, String(subjectId));
      assert.equal(edited.subjectRef.name, run);
      assert.equal((await QuizGame.findById(game._id).lean()).description, edited.description);
      const ordered = questions.map((question) => question._id).reverse();
      const reordered = await api("PATCH", `/${game._id}/questions/reorder`, { orderedQuestionIds: ordered });
      assert.deepEqual(reordered.questions.map((question) => question._id), ordered);
      assert.equal(reordered.subjectRef._id, String(subjectId));
      const extra = await api("POST", `/${game._id}/questions`, { questionText: "Disposable removed question", choices: ["1", "2", "3", "4"], correctAnswer: "A" }, teacher, 201);
      const removed = await api("DELETE", `/${game._id}/questions/${extra._id}`);
      assert.equal(removed.questions.length, 5);
      assert.equal(removed.subjectRef._id, String(subjectId));
      assert.deepEqual((await QuizGame.findById(game._id).lean()).questions.map(String), ordered);
      await api("POST", `/${game._id}/publish`, {});
    });
    let started;
    await t.test("student starts with choices and no answer key; foreign enrollment is rejected", async () => {
      await api("POST", `/${game._id}/start`, {}, outsider, 404);
      started = await api("POST", `/${game._id}/start`, {}, student, 201);
      noKey(started);
      assert.equal(started.game.questions.length, 5);
      for (const question of started.game.questions) {
        assert.deepEqual(Object.keys(question).sort(), ["_id", "choices", "questionText"]);
        assert.equal(question.choices.length, 4);
        question.choices.forEach((choice) => assert.deepEqual(Object.keys(choice).sort(), ["_id", "label", "value"]));
      }
      assert.deepEqual((await QuizGameAttempt.findById(started.attemptId).lean()).questionSequence, started.game.questions.map((question) => question._id));
      const resumed = await api("POST", `/${game._id}/start`, {}, student, 200);
      assert.equal(resumed.attemptId, started.attemptId);
      assert.deepEqual(resumed.game.questions, started.game.questions);
      assert.equal(resumed.resume.answers.length, 0);
      noKey(resumed);
    });
    await t.test("server grades correct, wrong and timed-out choices; locks answers and preserves bonuses", async () => {
      const path = `/attempts/${started.attemptId}/answers`;
      await api("POST", path, { questionId: started.game.questions[0]._id }, outsider, 404);
      await api("POST", path, { questionId: started.game.questions[1]._id }, student, 409);
      await api("POST", path, { questionId: started.game.questions[0]._id, selectedChoiceId: new mongoose.Types.ObjectId() }, student, 400);
      for (let index = 0; index < 5; index++) {
        const question = started.game.questions[index];
        if (index) await api("POST", `/attempts/${started.attemptId}/next`, { questionId: question._id }, student);
        const selected = index === 3 ? undefined : question.choices.find((choice) => choice.label === (index === 2 ? "B" : "A"));
        const input = { questionId: question._id, selectedChoiceId: selected?._id, timeTaken: 2,
          isCorrect: true, pointsEarned: 99999, correctAnswer: "B", selectedAnswer: "Battery" };
        const feedback = await api("POST", path, input, student);
        assert.equal(feedback.answer.isCorrect, [0, 1, 4].includes(index));
        assert.equal(feedback.answer.pointsEarned, [150, 170, 0, 0, 150][index]);
        assert.equal(feedback.answer.correctAnswer, "Battery");
        assert.equal(feedback.answer.correctChoiceId, question.choices.find((choice) => choice.label === "A")._id);
        assert.deepEqual(await api("POST", path, input, student), feedback);
        await api("POST", path, { ...input, selectedChoiceId: question.choices.find((choice) => choice._id !== selected?._id)._id }, student, 409);
        if (index === 0) await api("POST", `/attempts/${started.attemptId}/submit`, {}, student, 400);
      }
      const completed = await api("POST", `/attempts/${started.attemptId}/submit`, { completionTime: 10, score: 99999, answers: [] }, student);
      assert.equal(completed.score, 470);
      assert.equal(completed.accuracy, 60);
      assert.equal(completed.correctAnswers, 3);
      assert.equal(completed.incorrectAnswers, 1);
      assert.equal(completed.unansweredQuestions, 1);
      assert.equal(completed.bestStreak, 2);
      assert.equal(completed.status, "completed");
      const stored = await QuizGameAttempt.findById(started.attemptId).lean();
      assert.equal(stored.score, completed.score);
      assert.equal(stored.answers.length, 5);
      assert.ok(stored.completedAt);
      await api("POST", `/attempts/${started.attemptId}/submit`, {}, student, 400);
      await api("POST", path, { questionId: started.game.questions[0]._id }, student, 400);
      await api("POST", `/${game._id}/start`, {}, student, 400);
    });
    await t.test("close and archive return subjectRef and persist status and closure time", async () => {
      for (const [action, status] of [["close", "completed"], ["archive", "archived"]]) {
        const result = await api("PATCH", `/${game._id}/${action}`, {});
        const stored = await QuizGame.findById(game._id).lean();
        assert.equal(result.status, status);
        assert.equal(result.subjectRef._id, String(subjectId));
        assert.equal(stored.status, status);
        assert.equal(stored.closedAt.toISOString(), result.closedAt);
      }
    });
    await t.test("obsolete disabling settings cannot disable scoring or answer review", async () => {
      const hidden = await createGame({ showCorrectAnswer: false, enablePoints: false });
      await api("POST", `/${hidden.game._id}/publish`, {});
      const start = await api("POST", `/${hidden.game._id}/start`, {}, student, 201);
      noKey(start);
      const question = start.game.questions[0];
      const feedback = await api("POST", `/attempts/${start.attemptId}/answers`, { questionId: question._id, selectedChoiceId: question.choices.find((choice) => choice.label === "A")._id }, student);
      assert.equal(feedback.answer.correctAnswer, "Battery");
      assert.ok(feedback.answer.correctChoiceId);
      const result = await api("POST", `/attempts/${start.attemptId}/submit`, {}, student);
      assert.ok(result.score >= 100);
      result.answers.forEach((answer) => { assert.equal(answer.correctAnswer, "Battery"); assert.ok(answer.correctChoiceId); });
    });
    await t.test("legacy bulk submission also grades on the server", async () => {
      const legacy = await createGame();
      await api("POST", `/${legacy.game._id}/publish`, {});
      const start = await api("POST", `/${legacy.game._id}/start`, {}, student, 201);
      const question = start.game.questions[0];
      await api("POST", `/attempts/${start.attemptId}/submit`, { answers: [] }, student, 400);
      // Only attempts from the older protocol retain bulk submission support.
      await QuizGameAttempt.updateOne({ _id: start.attemptId }, { $unset: { questionStartedAt: 1 } });
      const result = await api("POST", `/attempts/${start.attemptId}/submit`, { answers: [{ questionId: question._id,
        selectedChoiceId: question.choices.find((choice) => choice.label === "B")._id,
        selectedAnswer: "Battery", correctAnswer: "B", isCorrect: true, pointsEarned: 9000 }] }, student);
      assert.equal(result.score, 0);
      assert.equal(result.incorrectAnswers, 1);
    });
    await t.test("concurrent choices cannot reveal a key and then replace the answer", async () => {
      const race = await createGame();
      await api("POST", `/${race.game._id}/publish`, {});
      const start = await api("POST", `/${race.game._id}/start`, {}, student, 201);
      const question = start.game.questions[0];
      const responses = await Promise.all(question.choices.slice(0, 2).map((choice) => fetch(`${base}/attempts/${start.attemptId}/answers`, {
        method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${signSession(student)}` },
        body: JSON.stringify({ questionId: question._id, selectedChoiceId: choice._id, timeTaken: 2 }),
      })));
      assert.deepEqual(responses.map((response) => response.status).sort(), [200, 409]);
      assert.equal((await QuizGameAttempt.findById(start.attemptId).lean()).answers.length, 1);
    });
  } finally {
    if (server) await new Promise((resolve) => server.close(resolve));
    if (mongoose.connection.readyState === 1) {
      const games = await QuizGame.find({ teacher: userIds[0], subjectRef: subjectId }).select("_id").lean();
      await QuizGameAttempt.deleteMany({ quizGame: { $in: games.map((game) => game._id) } });
      await QuizGameQuestion.deleteMany({ createdBy: userIds[0] });
      await QuizGame.deleteMany({ teacher: userIds[0], subjectRef: subjectId });
      await Notification.deleteMany({ student: { $in: userIds } });
      await Subject.deleteOne({ _id: subjectId, teacher: userIds[0] });
      await User.deleteMany({ _id: { $in: userIds } });
    }
    await mongoose.disconnect();
  }
});
