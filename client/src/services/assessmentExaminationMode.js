// Owns presentation and departure listeners only. Timing and submission remain
// in the existing assessment session and AssessmentAttemptMonitor.
export class AssessmentExaminationMode {
  constructor({ page = document, browser = window, onUnavailable = () => {} } = {}) {
    Object.assign(this, { page, browser, onUnavailable });
    this.target = page.documentElement;
    this.onFullscreen = () => {
      if (page.fullscreenElement === this.target) this.entered = true;
      else if (this.entered) {
        this.entered = false;
        if (this.active) this.onFullscreenExit();
        else this.pendingFullscreenExit = true;
      }
    };
    this.onBack = () => this.leave();
  }
  request() {
    // Call synchronously from the Start button, before the first API await.
    this.page.addEventListener("fullscreenchange", this.onFullscreen);
    if (this.page.fullscreenElement === this.target) { this.entered = true; return Promise.resolve(true); }
    try {
      if (!this.target?.requestFullscreen) { this.onUnavailable(); return Promise.resolve(false); }
      return Promise.resolve(this.target.requestFullscreen()).then(() => {
        if (this.stopped) {
          if (this.page.fullscreenElement === this.target) void this.exit();
        } else this.onFullscreen();
        return !this.stopped && this.page.fullscreenElement === this.target;
      }).catch(() => { if (!this.stopped) this.onUnavailable(); return false; });
    } catch { this.onUnavailable(); return Promise.resolve(false); }
  }
  activate(onDeparture, onFullscreenExit = onDeparture) {
    if (this.stopped) return;
    this.onDeparture = onDeparture;
    this.onFullscreenExit = onFullscreenExit;
    if (this.active) return;
    this.active = true;
    this.shell = this.page.querySelector?.("[data-student-dashboard]");
    this.shell?.setAttribute("data-examination-active", "true");
    this.browser.addEventListener("popstate", this.onBack);
    if (this.pendingDeparture) this.leave();
    if (this.pendingFullscreenExit) { this.pendingFullscreenExit = false; this.onFullscreenExit(); }
  }
  leave() {
    if (this.stopped || this.triggered) return;
    if (!this.active) { this.pendingDeparture = true; return; }
    this.triggered = true;
    this.onDeparture();
  }
  async exit() {
    try { await this.page.exitFullscreen?.(); } catch { /* Layout restoration does not require native fullscreen support. */ }
  }
  stop() {
    if (this.stopped) return;
    this.stopped = true;
    this.active = false;
    this.page.removeEventListener("fullscreenchange", this.onFullscreen);
    this.browser.removeEventListener("popstate", this.onBack);
    this.shell?.removeAttribute("data-examination-active");
    if (this.entered && this.page.fullscreenElement === this.target) void this.exit();
  }
}
