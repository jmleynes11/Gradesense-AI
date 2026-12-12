import LoadingState from "../../components/LoadingState";
import { useEffect, useRef, useState } from "react";
import Panel from "../../components/Panel";
import PageHeader from "../../components/PageHeader";
import SimpleTable from "../../components/SimpleTable";
import { api } from "../../services/api";
import { useAsyncData } from "../../hooks/useAsyncData";
import { nameFields } from "../../services/userName";
import { useAuth } from "../../context/AuthContext";

const emptyForm = {
  firstName: "",
  lastName: "",
  email: "",
  password: "",
  role: "student",
  studentNumber: "",
  isActive: true
};
const userDeletedMessage = "User deleted.";
const userDisabledMessage = "Account disabled.";

function sortByName(users = []) {
  return [...users].sort((left, right) => String(left.name || "").localeCompare(String(right.name || ""), undefined, { sensitivity: "base" }));
}

export default function UserManagement() {
  const { user: currentUser } = useAuth();
  const { data, setData, loading, error: loadError } = useAsyncData(api.users, []);
  const [form, setForm] = useState(emptyForm);
  const [editingId, setEditingId] = useState(null);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [pendingAccountAction, setPendingAccountAction] = useState(null);
  const [deleteError, setDeleteError] = useState("");
  const deleteDialog = useRef(null);
  const deleteInFlight = useRef(false);
  const statusMessage = useRef(null);

  useEffect(() => {
    if (!deleteTarget) return;
    const dialog = deleteDialog.current;
    dialog.showModal();
    return () => dialog.close();
  }, [deleteTarget]);

  useEffect(() => {
    if (!deleteTarget && (message.startsWith(userDeletedMessage) || message === userDisabledMessage)) statusMessage.current?.focus();
  }, [deleteTarget, message]);

  function requestDelete(user) {
    setDeleteError("");
    setDeleteTarget(user);
  }

  function cancelDelete() {
    if (!deleteInFlight.current) setDeleteTarget(null);
  }

  async function confirmAccountAction(action) {
    if (!deleteTarget || deleteInFlight.current) return;
    const { _id: id } = deleteTarget;
    const disable = action === "disable";
    deleteInFlight.current = true;
    setPendingAccountAction(action);
    setDeleteError("");
    setMessage("");
    setError("");

    try {
      if (disable) {
        await setAccountActive(deleteTarget, false);
        setMessage(userDisabledMessage);
      } else {
        const result = await api.deleteUser(id);
        setData((users) => users.filter((item) => item._id !== id));
        setMessage(result.cleanupPending ? "User deleted. Some stored files still require cleanup." : userDeletedMessage);
        try {
          setData(await api.users());
        } catch {
          setError("The user was deleted, but the user list could not be refreshed.");
        }
      }
      if (editingId === id) resetForm();
      setDeleteTarget(null);
    } catch (err) {
      setDeleteError(err.message || (disable ? "The account could not be disabled." : "The user could not be deleted."));
    } finally {
      deleteInFlight.current = false;
      setPendingAccountAction(null);
    }
  }

  async function setAccountActive(user, isActive) {
    const updated = await api.updateUser(user._id, { isActive });
    setData((users) => sortByName(users.map((item) => item._id === user._id ? updated : item)));
  }

  async function toggle(user) {
    await setAccountActive(user, !user.isActive);
  }

  function edit(user) {
    setEditingId(user._id);
    setForm({
      ...nameFields(user),
      email: user.email || "",
      password: "",
      role: user.role || "student",
      subject: user.subject || "",
      studentNumber: user.studentNumber || "",
      isActive: user.isActive
    });
    setMessage("");
    setError("");
  }

  function resetForm() {
    setEditingId(null);
    setForm(emptyForm);
  }

  async function submit(event) {
    event.preventDefault();
    setMessage("");
    setError("");

    if (!form.firstName.trim() || !form.lastName.trim()) {
      setError("First name and last name are required.");
      return;
    }

    if (form.role === "student" && !form.studentNumber.trim()) {
      setError("Student Number is required for student accounts.");
      return;
    }

    try {
      const payload = { ...form, firstName: form.firstName.trim(), lastName: form.lastName.trim() };
      if (editingId && !payload.password) delete payload.password;

      if (editingId) {
        const updated = await api.updateUser(editingId, payload);
        setData((users) => sortByName(users.map((item) => item._id === editingId ? updated : item)));
        setMessage("User updated.");
      } else {
        const created = await api.createUser(payload);
        setData((users) => sortByName([created, ...users]));
        setMessage("User added.");
      }

      resetForm();
    } catch (err) {
      setError(err.message);
    }
  }

  const teacherUsers = sortByName((data || []).filter((user) => user.role === "teacher"));
  const studentUsers = sortByName((data || []).filter((user) => user.role === "student"));
  const adminUsers = sortByName((data || []).filter((user) => user.role === "admin"));
  const actionColumn = {
    key: "actions",
    label: "Actions",
    render: (row) => (
      <div className="flex flex-wrap items-center gap-2">
        <button className="btn-neutral px-3 py-2 text-xs" onClick={() => edit(row)} type="button">Edit</button>
        <button className="btn-neutral px-3 py-2 text-xs" onClick={() => toggle(row)} type="button">{row.isActive ? "Disable" : "Enable"}</button>
        {row._id !== currentUser?.id && (
          <button className="btn-neutral border-red-200 px-3 py-2 text-xs text-red-700 hover:enabled:border-red-300 hover:enabled:bg-red-50" onClick={() => requestDelete(row)} type="button">Delete</button>
        )}
      </div>
    )
  };
  const teacherColumns = [
    { key: "name", label: "Name" },
    { key: "email", label: "Email / Username" },
    { key: "subject", label: "Subject" },
    { key: "isActive", label: "Account Status", render: (row) => row.isActive ? "Active" : "Disabled" },
    actionColumn
  ];
  const studentColumns = [
    { key: "studentNumber", label: "Student Number", render: (row) => row.studentNumber || "Not set" },
    { key: "name", label: "Name" },
    { key: "email", label: "Email / Username" },
    { key: "isActive", label: "Account Status", render: (row) => row.isActive ? "Active" : "Disabled" },
    actionColumn
  ];

  if (loading || loadError) return <LoadingState pageTitle="User Management" label="Loading records" error={loadError} />;
  return (
    <>
    <PageHeader title="User Management" />
    <Panel title="Accounts">
      <form className="mb-6 grid items-end gap-4 rounded-xl border border-slate-200 bg-slate-50 p-4 sm:p-5 md:grid-cols-2 xl:grid-cols-3" onSubmit={submit}>
        <div className="md:col-span-2 xl:col-span-3">
          <h3 className="text-sm font-semibold">{editingId ? "Edit User" : "Add User"}</h3>
          {message && <p className="mt-2 rounded bg-green-50 p-2 text-sm text-green-700" ref={statusMessage} role="status" tabIndex={-1}>{message}</p>}
          {error && <p className="mt-2 rounded bg-red-50 p-2 text-sm text-red-700" role="alert">{error}</p>}
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="label">First Name<input className="field" aria-label="First Name" placeholder="First Name" name="firstName" autoComplete="given-name" value={form.firstName} onChange={(e) => setForm({ ...form, firstName: e.target.value })} required /></label>
          <label className="label">Last Name<input className="field" aria-label="Last Name" placeholder="Last Name" name="lastName" autoComplete="family-name" value={form.lastName} onChange={(e) => setForm({ ...form, lastName: e.target.value })} required /></label>
        </div>
        <label className="label">Email<input className="field" placeholder="Email" type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} required /></label>
        <label className="label">Password<input className="field" placeholder={editingId ? "New password (optional)" : "Password"} type="password" value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} required={!editingId} /></label>
        <label className="label">Role<select className="field" value={form.role} onChange={(e) => setForm({ ...form, role: e.target.value, studentNumber: e.target.value === "student" ? form.studentNumber : "" })}>
          <option value="admin">Admin</option>
          <option value="teacher">Teacher</option>
          <option value="student">Student</option>
        </select></label>
        {editingId && <label className="label">Subject<input className="field" placeholder="Subject" value={form.subject} onChange={(e) => setForm({ ...form, subject: e.target.value })} /></label>}
        {form.role === "student" && <label className="label">Student Number<input className="field" placeholder="Student Number" value={form.studentNumber} onChange={(e) => setForm({ ...form, studentNumber: e.target.value })} required /></label>}
        <label className="flex items-center gap-2 text-sm">
          <input checked={form.isActive} onChange={(e) => setForm({ ...form, isActive: e.target.checked })} type="checkbox" />
          Active account
        </label>
        <div className="flex flex-wrap gap-2 md:col-span-2">
          <button className="btn-primary px-4 py-2 text-sm" type="submit">{editingId ? "Save Changes" : "Add User"}</button>
          {editingId && <button className="btn-neutral px-3 py-2 text-sm" onClick={resetForm} type="button">Cancel Edit</button>}
        </div>
      </form>
      <div className="space-y-6">
        <section>
          <h3 className="mb-3 text-sm font-semibold text-slate-900">Teacher Users</h3>
          <SimpleTable name="Teacher users" columns={teacherColumns} rows={teacherUsers} />
        </section>
        <section>
          <h3 className="mb-3 text-sm font-semibold text-slate-900">Student Users</h3>
          <SimpleTable name="Student users" columns={studentColumns} rows={studentUsers} />
        </section>
        {adminUsers.length > 0 && (
          <section>
            <h3 className="mb-3 text-sm font-semibold text-slate-900">Administrator Users</h3>
            <SimpleTable name="Administrator users" columns={teacherColumns} rows={adminUsers} />
          </section>
        )}
      </div>
      <dialog
        aria-labelledby="delete-user-title"
        aria-describedby="disable-user-description delete-user-warning delete-user-identity"
        className="workspace-dialog"
        ref={deleteDialog}
        onCancel={(event) => { event.preventDefault(); cancelDelete(); }}
      >
        <h2 className="text-lg font-semibold" id="delete-user-title">Delete user account</h2>
        <p className="mt-2 text-sm text-slate-700" id="disable-user-description"><strong>Disable Account</strong> blocks login and preserves the account, submissions, scores, and academic history.</p>
        <p className="mt-2 text-sm text-slate-700" id="delete-user-warning"><strong>Permanently Delete</strong> removes personal account information and keeps required academic history under an anonymized identity. This action cannot be undone.</p>
        <div className="mt-4 break-words rounded-lg bg-slate-50 p-3 text-sm" id="delete-user-identity">
          <p className="font-semibold">{deleteTarget?.name}</p>
          <p className="text-slate-600">{deleteTarget?.email}</p>
        </div>
        {deleteError && <p className="mt-4 rounded bg-red-50 p-2 text-sm text-red-700" role="alert">{deleteError}</p>}
        <div className="mt-5 flex flex-wrap justify-end gap-2">
          <button className="btn-neutral disabled:opacity-50" autoFocus disabled={!!pendingAccountAction} onClick={cancelDelete} type="button">Cancel</button>
          <button className="btn-primary disabled:opacity-50" disabled={!!pendingAccountAction || deleteTarget?.isActive === false} onClick={() => confirmAccountAction("disable")} type="button">
            {pendingAccountAction === "disable" ? "Disabling…" : "Disable Account"}
          </button>
          <button className="btn-neutral border-red-700 bg-red-700 text-white hover:enabled:border-red-800 hover:enabled:bg-red-800 disabled:opacity-50" disabled={!!pendingAccountAction} onClick={() => confirmAccountAction("delete")} type="button">
            {pendingAccountAction === "delete" ? "Deleting…" : "Permanently Delete"}
          </button>
        </div>
      </dialog>
    </Panel>
    </>
  );
}
