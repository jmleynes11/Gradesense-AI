const { test, afterEach, mock } = require("node:test");
const assert = require("node:assert/strict");
const Subject = require("../models/Subject");
const QuizGame = require("../models/QuizGame");
const QuizGameAttempt = require("../models/QuizGameAttempt");
const QuizGameQuestion = require("../models/QuizGameQuestion");
const controller = require("../controllers/quizGameController");

const teacher = "507f1f77bcf86cd799439011";
const student = "507f1f77bcf86cd799439012";
const subjectId = "507f1f77bcf86cd799439013";
const gameId = "507f1f77bcf86cd799439014";
const response = () => ({ statusCode: 200, status(code) { this.statusCode = code; return this; }, json(body) { this.body = JSON.parse(JSON.stringify(body)); return this; } });
function query(value, populations = [], model = QuizGame) {
  return {
    select() { return this; },
    sort() { return this; },
    populate(path, fields) {
      assert.ok(model.schema.path(path), `Unknown relationship: ${path}`);
      populations.push([path, fields]);
      return this;
    },
    then(resolve, reject) { return Promise.resolve(value).then(resolve, reject); },
  };
}
afterEach(() => mock.restoreAll());

test("student game lobby returns subject IDs within the existing enrollment scope", async () => {
  mock.method(Subject, "find", (filter) => {
    assert.deepEqual(filter, { students: student });
    return query([{ _id: subjectId }]);
  });
  mock.method(QuizGame, "find", (filter) => {
    assert.deepEqual(filter, { subjectRef: { $in: [subjectId] }, status: "active" });
    return query([{ _id: gameId, subjectRef: subjectId, questions: ["question-id"] }]);
  });
  mock.method(QuizGameAttempt, "find", () => query([], [], QuizGameAttempt));
  mock.method(QuizGameAttempt, "aggregate", async () => []);
  const res = response();
  await controller.studentDashboard({ user: { _id: student } }, res);
  assert.equal(res.body.games[0].subjectRef, subjectId);
  assert.equal(res.body.games[0].questions, undefined);
});

test("student attempt start allowlists questions and choices without leaking any answer metadata", async () => {
  const question = new QuizGameQuestion({ questionText: "Voltage source?", createdBy: teacher,
    choices: ["Battery", "Switch", "Fuse", "Wire"].map((value, index) => ({ label: "ABCD"[index], value })), correctAnswer: "A" });
  question.correctChoiceId = question.choices[0]._id;
  const game = { _id: gameId, title: "Circuits", status: "active", questions: [question], randomizeQuestions: true, randomizeChoices: true, showCorrectAnswer: true };
  mock.method(Subject, "find", (filter) => {
    assert.deepEqual(filter, { students: student });
    return query([{ _id: subjectId }]);
  });
  mock.method(QuizGame, "findOne", (filter) => {
    assert.deepEqual(filter, { _id: gameId, subjectRef: { $in: [subjectId] }, status: "active" });
    return query(game);
  });
  mock.method(QuizGameAttempt, "findOne", async () => null);
  let attempt;
  mock.method(QuizGameAttempt, "create", async (data) => {
    attempt = new QuizGameAttempt(data);
    attempt.save = async () => attempt;
    return attempt;
  });
  const res = response();
  await controller.startGame({ user: { _id: student }, params: { id: gameId } }, res);
  assert.equal(res.statusCode, 201);
  const actual = res.body.game.questions[0];
  assert.deepEqual(Object.keys(actual).sort(), ["_id", "choices", "questionText"]);
  actual.choices.forEach((choice) => assert.deepEqual(Object.keys(choice).sort(), ["_id", "label", "value"]));
  assert.equal(actual.questionText, question.questionText);
  assert.equal(actual.choices.length, 4);
  assert.deepEqual([...actual.choices.map((choice) => choice._id)].sort(), question.choices.map((choice) => String(choice._id)).sort());
  assert.deepEqual([...attempt.questionSequence], [String(question._id)]);
});

test("edit returns the schema's subject relationship after saving the owned game", async () => {
  let saved = false;
  const game = { _id: gameId, teacher, status: "draft", description: "Before", async save() { saved = true; } };
  const populations = [];
  mock.method(QuizGame, "findOne", (filter) => {
    assert.deepEqual(filter, { _id: gameId, teacher });
    return query(game);
  });
  mock.method(QuizGame, "findById", () => { assert.ok(saved); return query(game, populations); });
  const res = response();
  await controller.updateGame({ user: { _id: teacher }, params: { id: gameId }, body: { description: "After" } }, res);
  assert.equal(res.statusCode, 200);
  assert.equal(res.body.description, "After");
  assert.deepEqual(populations, [["subjectRef", "name code"], ["questions", undefined]]);
});

test("close and archive populate subjectRef and apply their expected persisted fields", async () => {
  for (const [action, status] of [["close", "completed"], ["archive", "archived"]]) {
    const populations = [];
    const write = mock.method(QuizGame, "findOneAndUpdate", (filter, update, options) => {
      assert.deepEqual(filter, { _id: gameId, teacher });
      assert.equal(update.status, status);
      assert.equal(options.returnDocument, "after");
      if (action === "close") assert.ok(update.closedAt instanceof Date);
      else assert.ok(!("closedAt" in update));
      return query({ _id: gameId, ...update }, populations);
    });
    const res = response();
    await controller.setStatus({ user: { _id: teacher }, params: { id: gameId }, path: `/${gameId}/${action}` }, res);
    assert.equal(res.body.status, status);
    assert.deepEqual(populations, [["subjectRef", "name code"], ["questions", undefined]]);
    write.mock.restore();
  }
});
