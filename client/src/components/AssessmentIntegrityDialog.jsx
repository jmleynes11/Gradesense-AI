import { useEffect, useRef } from "react";

export default function AssessmentIntegrityDialog({ count, onClose }) {
  const dialog = useRef(null);
  useEffect(() => { if (count && !dialog.current.open) dialog.current.showModal(); }, [count]);
  return <dialog ref={dialog} aria-labelledby="assessment-warning-title" aria-describedby="assessment-warning-message"
    className="m-auto w-[calc(100%_-_2rem)] max-w-lg rounded-xl border border-[#FFD0A8] bg-white p-6 shadow-xl backdrop:bg-slate-950/50"
    onCancel={(event) => { event.preventDefault(); dialog.current.close(); onClose(); }}>
    <h2 id="assessment-warning-title" className="text-xl font-bold text-brand-700">{count === 2 ? "Final Warning" : "Assessment Warning"}</h2>
    <p id="assessment-warning-message" className="mt-4 leading-6 text-slate-700">{count === 2
      ? "Final Warning: You have left the assessment page again. One more violation will automatically submit your assessment."
      : "Warning: You have left the assessment page. Please return immediately. This activity is being recorded."}</p>
    <button autoFocus className="btn-primary mt-6 px-4 py-2" type="button" onClick={() => { dialog.current.close(); onClose(); }}>Return to Assessment</button>
  </dialog>;
}
