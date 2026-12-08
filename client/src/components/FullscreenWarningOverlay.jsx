import { useEffect, useRef, useState } from "react";

export default function FullscreenWarningOverlay({ warning, onContinue }) {
  const dialog = useRef(null);
  const [remaining, setRemaining] = useState(5);
  const [retry, setRetry] = useState(false);
  const [busy, setBusy] = useState(false);
  useEffect(() => { dialog.current.showModal(); }, []);
  useEffect(() => {
    const deadline = warning.until;
    const tick = () => setRemaining(deadline == null ? 5 : Math.max(0, Math.ceil((deadline - performance.now()) / 1000)));
    tick();
    const timer = window.setInterval(tick, 200);
    return () => window.clearInterval(timer);
  }, [warning.until]);
  async function resume() {
    if (remaining > 0 || warning.pending || busy) return;
    setBusy(true);
    const restored = await onContinue();
    if (!restored) { setRetry(true); setBusy(false); }
  }
  return <dialog ref={dialog} aria-labelledby="fullscreen-warning-title" aria-describedby="fullscreen-warning-message"
    onCancel={event => event.preventDefault()}
    className="m-auto w-[calc(100%_-_2rem)] max-w-lg rounded-xl border-2 border-[#FF6B00] bg-[#FFF3E8] p-6 shadow-xl backdrop:bg-slate-950/70">
    <h2 id="fullscreen-warning-title" className="text-xl font-black text-brand-700">FULLSCREEN WARNING</h2>
    <p className="mt-3 font-bold text-slate-950">Warning {warning.count} of 3</p>
    <p id="fullscreen-warning-message" className="mt-3 leading-7 text-slate-800">You have exited fullscreen mode. Please remain in fullscreen while taking your assessment. Repeated violations will automatically submit your assessment.</p>
    <p role="timer" aria-live="polite" className="mt-5 text-3xl font-black text-brand-700">{remaining}</p>
    {retry && <p role="alert" className="mt-3 text-sm text-red-800">Fullscreen could not be restored. Select Continue to retry.</p>}
    <button autoFocus type="button" className="btn-primary mt-5 px-5 py-3 disabled:opacity-50" disabled={remaining > 0 || warning.pending || busy} onClick={resume}>Continue</button>
  </dialog>;
}
