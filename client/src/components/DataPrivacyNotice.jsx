import { ShieldCheck } from "lucide-react";

export default function DataPrivacyNotice({ role, onClose }) {
  if (!["teacher", "student"].includes(role)) return null;

  return (
    <div className="fixed inset-0 z-50 grid place-items-center overflow-y-auto bg-slate-900/50 p-4" role="dialog" aria-modal="true" aria-labelledby="data-privacy-title">
      <div className="premium-card-elevated max-h-[calc(100dvh-2rem)] w-full max-w-lg overflow-y-auto p-5 sm:p-6">
        <div className="flex flex-col items-start gap-3 sm:flex-row">
          <div className="rounded-xl border border-brand-100 bg-brand-50 p-2.5 text-brand-700">
            <ShieldCheck size={22} aria-hidden="true" />
          </div>
          <div>
            <h2 className="text-lg font-semibold" id="data-privacy-title">Data Privacy Notice</h2>
            <p className="mt-2 text-sm leading-6 text-slate-700">
              GradeSense AI collects and processes account details, class records, assessment answers, grades, uploaded files, and feedback only for academic grading, progress tracking, report generation, and system security. Authorized school personnel may access records based on role permissions. Do not upload sensitive personal information that is not required for class assessment.
            </p>
            <p className="mt-2 text-sm leading-6 text-slate-700">
              By continuing, you acknowledge that your activity may be recorded in audit logs and that your data will be handled according to school data privacy policies.
            </p>
          </div>
        </div>
        <button className="btn-primary mt-5 w-full px-4 py-2.5 text-sm" onClick={onClose} type="button">
          I Understand
        </button>
      </div>
    </div>
  );
}
