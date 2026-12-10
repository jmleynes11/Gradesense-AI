const activeMonitors = new Map();
// Visibility measures page inactivity. It cannot identify why a page was hidden.
export class AssessmentAttemptMonitor {
  constructor({ api, assessmentId, attempt, answers, onState, onWarning, onLocked, onSubmitted, onError,
    storage = { getItem: key => window.localStorage.getItem(key), setItem: (key, value) => window.localStorage.setItem(key, value), removeItem: key => window.localStorage.removeItem(key) },
    page = document, browser = window, now = () => performance.now(),
    eventId = () => globalThis.crypto?.randomUUID?.() || `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}-${Math.random().toString(36).slice(2)}` }) {
    Object.assign(this, { api, assessmentId, attempt, onState, onWarning, onLocked, onSubmitted, onError,
      storage, page, browser, now, eventId });
    this.key = `gradesense-assessment-sync:${attempt._id}`;
    this.answers = answers;
    this.events = [];
    this.dirty = JSON.stringify(answers) !== JSON.stringify(Object.fromEntries((attempt.draftAnswers || []).map(item => [String(item.question), item.answer])));
    this.disposed = false;
    this.anchor = { server: +new Date(attempt.serverNow), monotonic: now() };
    try {
      const cached = JSON.parse(storage.getItem(this.key) || "null");
      if (cached) {
        this.events = cached.events || [];
        this.pendingSave = cached.conflicted ? null : cached.pendingSave;
        // A saved request may have committed before its response was lost.
        if (!cached.conflicted && (cached.revision === (attempt.draftRevision || 0) || this.pendingSave)) {
          this.answers = cached.answers || answers;
          this.dirty = cached.dirty || !!this.pendingSave;
        }
      }
    } catch { /* Server state remains authoritative when local storage is unavailable. */ }
    this.revision = attempt.draftRevision || 0;
    this.hidden = page.visibilityState === "hidden";
    this.depart = () => {
      if (this.completed || this.locked || this.remaining() <= 0) return;
      if (!this.events.some(event => event.kind !== "fullscreen")) this.events.push({ eventId: eventId(), kind: "tab_hidden" });
      this.onLocked(true);
      this.persist();
      void this.flush();
    };
    this.fullscreenExit = () => {
      if (this.completed || this.locked || this.remaining() <= 0) return;
      this.events.push({ eventId: eventId(), kind: "fullscreen" });
      this.persist();
      void this.flush();
    };
    this.onVisibility = () => {
      const hidden = page.visibilityState === "hidden";
      if (hidden === this.hidden) return;
      this.hidden = hidden;
      if (hidden) this.depart();
      else void this.flush();
    };
    this.onPageHide = () => this.depart();
    this.onReconnect = () => { void this.flush(); };
  }

  remaining() { return +new Date(this.attempt.expiresAt) - this.anchor.server - (this.now() - this.anchor.monotonic); }
  get locked() { return ["submitting", "submitted"].includes(this.attempt.status) || (this.attempt.violationCount || 0) >= 1 || (this.attempt.fullscreenExitCount || 0) >= 3; }
  persist() {
    if (this.completed) return;
    try { this.storage.setItem(this.key, JSON.stringify({ answers: this.answers, revision: this.revision,
      dirty: this.dirty, events: this.events, pendingSave: this.pendingSave, conflicted: this.conflicted })); } catch { /* Saving to the server still works. */ }
  }
  updateAnswers(answers) {
    if (this.locked || this.remaining() <= 0) return;
    this.answers = answers;
    this.dirty = true;
    this.persist();
    // Coalesce typing while ensuring radio/choice and text drafts save promptly.
    this.browser.clearTimeout(this.saveTimer);
    this.saveTimer = this.browser.setTimeout(() => { void this.flush(); }, 300);
  }
  async accept(state) {
    this.attempt = state;
    this.revision = state.draftRevision || 0;
    this.anchor = { server: +new Date(state.serverNow), monotonic: this.now() };
    if (this.disposed) return;
    this.onState(state);
    if (this.locked) this.onLocked(true);
    if (state.submissionId) {
      const submission = await this.api.submission(state.submissionId);
      if (this.disposed) return;
      try { this.storage.removeItem(this.key); } catch { /* Server has already locked the attempt. */ }
      this.completed = true;
      this.onSubmitted(submission);
    }
  }
  async flush() {
    if (this.disposed || this.completed) return false;
    if (this.inFlight) { this.needsSync = true; return this.inFlight; }
    this.inFlight = (async () => {
      let success;
      do {
        this.needsSync = false;
        success = await this.synchronize();
      } while (success && this.needsSync && !this.disposed && !this.completed);
      return success;
    })();
    try { return await this.inFlight; } finally { this.inFlight = null; }
  }
  async synchronize() {
    try {
      if (this.conflicted) {
        await this.accept(await this.api.assessmentAttempt(this.assessmentId, this.attempt._id));
        if (!this.completed) this.onError("Saved answers changed in another assessment window. Reload this page to resume the saved attempt. Your unsynchronized draft is retained locally.");
        return this.completed || false;
      }
      while (((this.dirty && !this.events.length) || this.pendingSave) && !this.locked) {
        this.pendingSave ||= { attemptId: this.attempt._id, saveId: this.eventId(), draftRevision: this.revision,
          answers: Object.entries(this.answers).map(([question, answer]) => ({ question, answer })) };
        this.persist();
        const sent = this.pendingSave;
        const state = await this.api.saveAssessmentDraft(this.assessmentId, sent);
        await this.accept(state);
        this.pendingSave = null;
        this.dirty = JSON.stringify(Object.fromEntries(sent.answers.map(item => [item.question, item.answer]))) !== JSON.stringify(this.answers);
        this.persist();
      }
      while (this.events.length && !this.locked && !this.disposed) {
        const event = this.events[0];
        event.expectedCount ??= this.attempt[event.kind === "fullscreen" ? "fullscreenExitCount" : "violationCount"] || 0;
        this.persist();
        const sentAnswers = JSON.stringify(this.answers);
        const state = await this.api.recordAssessmentViolation(this.assessmentId, { ...event, attemptId: this.attempt._id, draftRevision: this.revision,
          answers: Object.entries(this.answers).map(([question, answer]) => ({ question, answer })) });
        if (this.disposed) return false;
        await this.accept(state);
        this.events.shift();
        this.dirty = sentAnswers !== JSON.stringify(this.answers);
        this.persist();
        if (event.kind === "fullscreen" && !state.submissionId) this.onWarning(state);

      }
      if (!this.completed && !this.disposed) await this.accept(await this.api.assessmentAttempt(this.assessmentId, this.attempt._id));
      return true;
    } catch (error) {
      if (this.disposed) return false;
      if (["DRAFT_CONFLICT", "VIOLATION_CONFLICT", "ATTEMPT_CHANGED"].includes(error.code)) {
        if (error.code === "DRAFT_CONFLICT") this.conflicted = true;
        // Preserve unsynced local data rather than overwriting a different page's
        // saved work. The next sync rechecks whether a submission already exists.
        try {
          const state = await this.api.assessmentAttempt(this.assessmentId, this.attempt._id);
          await this.accept(state);
          if (error.code === "VIOLATION_CONFLICT") {
            // Another page recorded a departure; rebase unsent events only.
            for (const event of this.events) delete event.expectedCount;
            this.persist();
          }
        } catch { /* The same queue will be retried after connectivity returns. */ }
      }
      this.onError(error.code === "DRAFT_CONFLICT"
        ? "Saved answers changed in another assessment window. Reload this page to resume the saved attempt. Your unsynchronized draft is retained locally."
        : error.status === 400 ? error.message : "Answers or activity could not be synchronized. Keep this page open; synchronization will retry automatically.");
      this.persist();
      return false;
    }
  }
  start() {
    activeMonitors.set(this.key, this);
    this.page.addEventListener("visibilitychange", this.onVisibility);
    this.browser.addEventListener("pagehide", this.onPageHide);
    this.browser.addEventListener("online", this.onReconnect);
    this.browser.addEventListener("pageshow", this.onReconnect);
    this.timer = this.browser.setInterval(this.onReconnect, 5000);
    void this.flush();
  }
  stop() {
    this.disposed = true;
    // React effect replays replace this instance before the microtask runs.
    // Actual navigation away sends a single durable, owner-validated request.
    Promise.resolve().then(() => {
      if (activeMonitors.get(this.key) !== this) return;
      activeMonitors.delete(this.key);
      if (this.completed || this.locked || this.remaining() <= 0) return;
      const departure = this.events.find(event => event.kind !== "fullscreen") || { eventId: this.eventId(), kind: "tab_hidden" };
      if (!this.events.includes(departure)) this.events.push(departure);
      this.persist();
      void this.api.recordAssessmentViolation(this.assessmentId, {
        ...departure, attemptId: this.attempt._id, expectedCount: this.attempt.violationCount || 0,
        draftRevision: this.revision, answers: Object.entries(this.answers).map(([question, answer]) => ({ question, answer })),
      }).catch(() => {});
    });
    this.persist();
    this.page.removeEventListener("visibilitychange", this.onVisibility);
    this.browser.removeEventListener("pagehide", this.onPageHide);
    this.browser.removeEventListener("online", this.onReconnect);
    this.browser.removeEventListener("pageshow", this.onReconnect);
    this.browser.clearInterval(this.timer);
    this.browser.clearTimeout(this.saveTimer);
  }
}
