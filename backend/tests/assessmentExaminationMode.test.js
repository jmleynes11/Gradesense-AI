const { test } = require("node:test");
const assert = require("node:assert/strict");

async function fixture({ denied = false, unsupported = false } = {}) {
  const { AssessmentExaminationMode } = await import("../../client/src/services/assessmentExaminationMode.js");
  const pageListeners = new Map(), browserListeners = new Map(), attributes = new Map();
  let fullscreenExits = 0, departures = 0, unavailable = 0, requests = 0, exits = 0;
  const shell = { setAttribute: (key, value) => attributes.set(key, value), removeAttribute: key => attributes.delete(key) };
  const page = { fullscreenElement: null, documentElement: {},
    querySelector: selector => { assert.equal(selector, "[data-student-dashboard]"); return shell; },
    addEventListener: (name, listener) => pageListeners.set(name, listener), removeEventListener: name => pageListeners.delete(name),
    async exitFullscreen() { exits++; page.fullscreenElement = null; pageListeners.get("fullscreenchange")?.(); },
  };
  if (!unsupported) page.documentElement.requestFullscreen = () => {
    requests++;
    if (denied) return Promise.reject(new Error("Permission denied"));
    page.fullscreenElement = page.documentElement;
    pageListeners.get("fullscreenchange")?.();
    return Promise.resolve();
  };
  const browser = { addEventListener: (name, listener) => browserListeners.set(name, listener), removeEventListener: name => browserListeners.delete(name) };
  const mode = new AssessmentExaminationMode({ page, browser, onUnavailable: () => unavailable++ });
  return { mode, page, attributes, pageListeners, browserListeners,
    activate() { mode.activate(() => departures++, () => fullscreenExits++); },
    get fullscreenExits() { return fullscreenExits; }, get departures() { return departures; }, get requests() { return requests; }, get exits() { return exits; }, get unavailable() { return unavailable; } };
}

test("request is synchronous with Start; focus layout begins only with an active attempt", async () => {
  const f = await fixture();
  assert.equal(f.requests, 0); assert.equal(f.attributes.size, 0);
  f.mode.request(); assert.equal(f.requests, 1); assert.equal(f.attributes.size, 0);
  f.activate(); assert.equal(f.attributes.get("data-examination-active"), "true");
  assert.equal(f.departures, 0);
  f.mode.stop(); assert.equal(f.attributes.size, 0); assert.equal(f.exits, 1);
  assert.equal(f.departures, 0); assert.equal(f.pageListeners.size, 0); assert.equal(f.browserListeners.size, 0);
});

test("fullscreen exit and back events share one departure and successful cleanup cannot submit", async () => {
  const f = await fixture(); f.mode.request(); f.activate();
  f.page.fullscreenElement = null; f.pageListeners.get("fullscreenchange")();
  f.browserListeners.get("popstate")(); f.pageListeners.get("fullscreenchange")();
  assert.equal(f.departures, 1);
  f.mode.stop(); assert.equal(f.departures, 1);
});

test("exiting while the start API is pending is enforced only after activation", async () => {
  const f = await fixture(); f.mode.request();
  f.page.fullscreenElement = null; f.pageListeners.get("fullscreenchange")();
  assert.equal(f.fullscreenExits, 0);
  f.activate(); assert.equal(f.fullscreenExits, 1); f.mode.stop();
});

test("denied or unsupported fullscreen retains focus layout without recording a departure", async () => {
  for (const options of [{ denied: true }, { unsupported: true }]) {
    const f = await fixture(options); f.mode.request(); await Promise.resolve(); await Promise.resolve(); f.activate();
    assert.equal(f.unavailable, 1); assert.equal(f.attributes.size, 1); assert.equal(f.departures, 0);
    f.mode.stop(); assert.equal(f.exits, 0);
  }
});

test("a failed Start restores presentation and pending fullscreen does not trigger submission", async () => {
  const f = await fixture(); f.mode.request(); f.mode.stop(); await Promise.resolve();
  assert.equal(f.departures, 0); assert.equal(f.attributes.size, 0); assert.equal(f.page.fullscreenElement, null);
});

test("duplicate fullscreen exit events count once until fullscreen is entered again",async()=>{
 const f=await fixture(); f.mode.request();f.activate();
 f.page.fullscreenElement=null;f.pageListeners.get("fullscreenchange")();f.pageListeners.get("fullscreenchange")();
 assert.equal(f.fullscreenExits,1);assert.equal(f.departures,0);
 await f.mode.request();f.page.fullscreenElement=null;f.pageListeners.get("fullscreenchange")();
 assert.equal(f.fullscreenExits,2);assert.equal(f.departures,0);f.mode.stop();
});
