const { test } = require("node:test");
const assert = require("node:assert/strict");

async function fixture(options = {}) {
  const { AssessmentAttemptMonitor } = await import("../../client/src/services/assessmentAttemptMonitor.js");
  const storageMap = options.storageMap || new Map();
  const storage = { getItem: key => storageMap.get(key), setItem: (key, value) => storageMap.set(key, value), removeItem: key => storageMap.delete(key) };
  const listeners = new Map(), intervals = new Set(), timeouts = new Set();
  const page = { visibilityState: "visible", addEventListener: (event, listener) => listeners.set(event, listener), removeEventListener: event => listeners.delete(event) };
  const browser = { addEventListener: page.addEventListener, removeEventListener: page.removeEventListener,
    setInterval: callback => { intervals.add(callback); return callback; }, clearInterval: callback => intervals.delete(callback),
    setTimeout: callback => { timeouts.add(callback); return callback; }, clearTimeout: callback => timeouts.delete(callback) };
  let elapsed = 0, online = true, serial = 0, lostSave = false, lostViolation = false, saves = 0;
  const initial = { _id: "attempt", status: "active", serverNow: "2026-11-01T10:00:00Z", expiresAt: "2026-11-01T10:30:00Z", draftRevision: 0, violationCount: 0, draftAnswers: [], ...options.attempt };
  let saved = structuredClone(initial);
  const recorded = [], warnings = [], results = [], errors = [], states = [], locks = [];
  function checkOnline() { if (!online) throw new Error("Offline"); }
  const api = options.api || {
    async assessmentAttempt() {
      checkOnline();
      saved.serverNow = new Date(Date.parse(initial.serverNow) + elapsed).toISOString();
      if (elapsed >= 1800000 && saved.status === "active") Object.assign(saved, { status: "submitted", submissionReason: "time_expired", submissionId: "submission" });
      return structuredClone(saved);
    },
    async saveAssessmentDraft(id, body) {
      checkOnline();
      if (body.saveId !== saved.lastDraftSaveId) {
        assert.equal(body.draftRevision, saved.draftRevision);
        Object.assign(saved, { draftAnswers: body.answers, draftRevision: saved.draftRevision + 1, lastDraftSaveId: body.saveId });
        saves++;
      }
      if (lostSave) { lostSave = false; throw new Error("Save response lost"); }
      return this.assessmentAttempt();
    },
    async recordAssessmentViolation(id, body) {
      checkOnline();
      if (!recorded.some(event => event.eventId === body.eventId)) {
        const field = body.kind === "fullscreen" ? "fullscreenExitCount" : "violationCount";
        assert.equal(body.expectedCount, saved[field] || 0);
        if (body.answers) saved.draftAnswers = body.answers;
        recorded.push(body);
        saved[field] = (saved[field] || 0) + 1;
        if (body.kind === "fullscreen") saved.fullscreenWarningUntil = new Date(Date.parse(initial.serverNow) + elapsed + 5000).toISOString();
        if ((body.kind === "fullscreen" && saved.fullscreenExitCount === 3) || saved.violationCount === 1) Object.assign(saved, { status: "submitted", submissionId: "submission", submissionReason: body.kind === "fullscreen" ? "fullscreen_limit" : "tab_switch_limit" });
      }
      if (lostViolation) { lostViolation = false; throw new Error("Violation response lost"); }
      return this.assessmentAttempt();
    },
    async submission() { checkOnline(); return { _id: "submission", status: "graded", submissionReason: saved.submissionReason, answers: saved.draftAnswers }; },
  };
  const monitor = new AssessmentAttemptMonitor({ api, attempt: initial, assessmentId: "assessment", answers: options.answers || {}, storage, page, browser,
    now: () => elapsed, eventId: () => `departure-or-save-${++serial}`, onState: state => states.push(state),
    onWarning: count => warnings.push(count), onLocked: locked => locks.push(locked), onSubmitted: result => results.push(result), onError: error => errors.push(error) });
  return { monitor, api, page, storageMap, listeners, intervals, recorded, warnings, results, errors, states, locks,
    get saved() { return saved; }, get saves() { return saves; },
    offline(value) { online = !value; }, loseSave() { lostSave = true; }, loseViolation() { lostViolation = true; }, elapsed(value) { elapsed = value; },
    async visibility(state) { page.visibilityState = state; listeners.get("visibilitychange")?.(); await monitor.flush(); },
    async depart() { await this.visibility("hidden"); await this.visibility("visible"); } };
}

test("monitor starts only when attached to a started attempt and removes every listener on stop", async () => {
  const f = await fixture();
  assert.equal(f.listeners.size, 0);
  f.monitor.start(); await f.monitor.flush();
  assert.equal(f.listeners.has("visibilitychange"), true);
  f.monitor.stop();
  assert.equal(f.listeners.size, 0);
  assert.equal(f.intervals.size, 0);
});




test("lost responses retry the same draft and departure IDs without duplicates", async () => {
  const f = await fixture();
  f.monitor.start(); await f.monitor.flush();
  f.monitor.updateAnswers({ question: "saved once" });
  f.loseSave();
  assert.equal(await f.monitor.flush(), false);
  await f.monitor.flush();
  assert.equal(f.saves, 1);
  f.loseViolation();
  await f.depart(); await f.monitor.flush();
  assert.equal(f.recorded.length, 1);
  assert.equal(f.saved.violationCount, 1);
  f.monitor.stop();
});

test("overlapping retries share one in-flight request and still save edits made during synchronization", async () => {
  const f = await fixture();
  f.monitor.start(); await f.monitor.flush();
  const save = f.api.saveAssessmentDraft.bind(f.api);
  let release, calls = 0;
  f.api.saveAssessmentDraft = async (...args) => {
    calls++;
    if (calls === 1) await new Promise(resolve => { release = resolve; });
    return save(...args);
  };
  f.monitor.updateAnswers({ question: "first edit" });
  const first = f.monitor.flush();
  const duplicate = f.monitor.flush();
  f.monitor.updateAnswers({ question: "latest edit" });
  assert.equal(calls, 1);
  release();
  await Promise.all([first, duplicate]);
  assert.equal(calls, 2);
  assert.deepEqual(f.saved.draftAnswers, [{ question: "question", answer: "latest edit" }]);
  f.monitor.stop();
});


test("background throttling does not pause the countdown and expiry skips departure recording", async () => {
  const f = await fixture();
  f.monitor.start(); await f.monitor.flush();
  f.elapsed(65000);
  assert.equal(f.monitor.remaining(), 1735000);
  f.elapsed(1800001);
  await f.visibility("visible");
  assert.equal(f.recorded.length, 0);
  assert.equal(f.results[0].submissionReason, "time_expired");
  f.monitor.stop();
});

test("first hidden transition finalizes current answers without waiting for return",async()=>{
 const f=await fixture();f.monitor.start();await f.monitor.flush(); f.monitor.updateAnswers({question:"current"});
 await f.visibility("hidden"); assert.equal(f.results.length,1); assert.equal(f.recorded.length,1);
 assert.deepEqual(f.results[0].answers,[{question:"question",answer:"current"}]);
 await f.visibility("hidden");await f.visibility("visible");assert.equal(f.recorded.length,1);f.monitor.stop();
});
test("page navigation sends an authenticated atomic departure snapshot",async()=>{
 const f=await fixture();f.monitor.start();await f.monitor.flush();let payload;
 f.api.recordAssessmentViolation=async(id,body)=>{payload=body;return {...f.saved,status:"submitted",submissionId:"submission"};};
 f.monitor.updateAnswers({question:"leaving"});f.monitor.stop();await Promise.resolve();
 assert.equal(payload.attemptId,"attempt");assert.deepEqual(payload.answers,[{question:"question",answer:"leaving"}]);
});

test("fullscreen events warn twice and finalize third without altering the tab departure counter",async()=>{
 const f=await fixture();f.monitor.start();await f.monitor.flush();
 f.monitor.updateAnswers({question:"latest fullscreen answer"});
 for(let i=1;i<=3;i++){f.monitor.fullscreenExit();await f.monitor.flush();assert.equal(f.saved.fullscreenExitCount,i);assert.equal(f.saved.violationCount,0);if(i<3)assert.equal(f.results.length,0);}
 assert.equal(f.warnings.length,2);assert.equal(f.results.length,1);assert.equal(f.results[0].submissionReason,"fullscreen_limit");
 assert.equal(f.results[0].answers[0].answer,"latest fullscreen answer");f.monitor.stop();
});
