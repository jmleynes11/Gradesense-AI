import LoadingState from "../../components/LoadingState";
import { useState } from "react";
import Panel from "../../components/Panel";
import PageHeader from "../../components/PageHeader";
import { useAsyncData } from "../../hooks/useAsyncData";
import { api } from "../../services/api";

export default function Announcements() {
  const subjects = useAsyncData(api.subjectDashboard, []);
  const [form, setForm] = useState({ subject: "", title: "", message: "" });
  const [notice, setNotice] = useState("");

  async function submit(event) {
    event.preventDefault();
    await api.sendAnnouncement(form);
    setNotice("Announcement sent.");
    setForm({ subject: "", title: "", message: "" });
  }

  if (subjects.loading || subjects.error) return <LoadingState pageTitle="Teacher Announcements" label="Loading subjects" error={subjects.error} />;
  return (
    <>
    <PageHeader title="Teacher Announcements" />
    <Panel title="New Announcement">
      {notice && <p className="mb-3 rounded bg-green-50 p-2 text-sm text-green-700">{notice}</p>}
      <form className="grid max-w-3xl gap-5" onSubmit={submit}>
        <label className="label">Subject
        <select className="field" required value={form.subject} onChange={(e) => setForm({ ...form, subject: e.target.value })}>
          <option value="">Select subject</option>
          {(subjects.data || []).map((item) => <option key={item._id} value={item._id}>{item.name}</option>)}
        </select></label>
        <label className="label">Announcement title<input className="field" placeholder="Announcement title" required value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} /></label>
        <label className="label">Message<textarea className="field" placeholder="Message" required rows="5" value={form.message} onChange={(e) => setForm({ ...form, message: e.target.value })} /></label>
        <button className="btn-primary justify-self-start px-5 py-2.5" type="submit">Send Announcement</button>
      </form>
    </Panel>
    </>
  );
}
