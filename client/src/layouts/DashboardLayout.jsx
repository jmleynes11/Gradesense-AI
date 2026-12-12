import { BarChart3, BookOpen, Bot, ChevronDown, ClipboardList, Gamepad2, LayoutDashboard, LogOut, Menu, Settings, Shield, Trophy, Users, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { useAuth } from "../context/AuthContext";
import NotificationCenter from "../components/NotificationCenter";
import BrandLogo from "../components/BrandLogo";
import UserAvatar from "../components/UserAvatar";
import ProfilePhotoPreview from "../components/ProfilePhotoPreview";
import ModalDialog from "../components/ModalDialog";
import { api } from "../services/api";

const nav = {
  admin: [["Dashboard", LayoutDashboard], ["Users", Users], ["Audit Logs", Shield]],
  teacher: [["Dashboard", LayoutDashboard], ["Subjects", BookOpen], ["Assessments", ClipboardList], ["AI Quiz Generator", Bot], ["Quiz Game", Gamepad2], ["Analytics", BarChart3], ["Announcements", ClipboardList], ["Settings", Settings]],
  student: [["Dashboard", LayoutDashboard], ["My Subjects", BookOpen], ["My Assessments", ClipboardList], ["Quiz Games", Gamepad2], ["Grades & Feedback", BookOpen], ["Leaderboard", Trophy], ["Settings", Settings]]
};

export default function DashboardLayout({ active, setActive, onNotificationNavigate, children }) {
  const { user, logout, updateUser } = useAuth();
  const [open, setOpen] = useState(false);
  const [profileMenuOpen, setProfileMenuOpen] = useState(false);
  const [photoPreviewOpen, setPhotoPreviewOpen] = useState(false);
  const drawerTrigger = useRef(null);
  const accountTrigger = useRef(null);
  const accountRoot = useRef(null);
  const photoReturnFocus = useRef(null);
  const main = useRef(null);
  const photoInputRef = useRef(null);
  const [selectedPhoto, setSelectedPhoto] = useState(null);
  const [photoPreview, setPhotoPreview] = useState("");
  const [photoSaving, setPhotoSaving] = useState(false);
  const [photoError, setPhotoError] = useState("");
  const items = nav[user.role] || nav.student;

  useEffect(() => {
    if (!open) return;
    const desktop = window.matchMedia("(min-width: 1024px)");
    const closeAtDesktop = () => { if (desktop.matches) setOpen(false); };
    closeAtDesktop();
    desktop.addEventListener("change", closeAtDesktop);
    return () => desktop.removeEventListener("change", closeAtDesktop);
  }, [open]);

  useEffect(() => {
    if (!profileMenuOpen) return;
    function closeOutside(event) {
      if (!accountRoot.current?.contains(event.target)) setProfileMenuOpen(false);
    }
    document.addEventListener("pointerdown", closeOutside);
    return () => document.removeEventListener("pointerdown", closeOutside);
  }, [profileMenuOpen]);

  useEffect(() => {
    if (!selectedPhoto) {
      setPhotoPreview("");
      return;
    }
    const url = URL.createObjectURL(selectedPhoto);
    setPhotoPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [selectedPhoto]);

  function choosePhoto(event) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file || photoSaving) return;
    setPhotoError("");
    if (!["image/jpeg", "image/png", "image/webp"].includes(file.type)) {
      setPhotoError("Choose a JPG, JPEG, PNG, or WEBP image.");
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      setPhotoError("Profile photos must be 5 MB or smaller.");
      return;
    }
    setSelectedPhoto(file);
  }

  async function savePhoto() {
    if (!selectedPhoto || photoSaving) return;
    setPhotoSaving(true);
    setPhotoError("");
    try {
      const data = await api.updateProfileImage(selectedPhoto);
      updateUser(data.user);
      setSelectedPhoto(null);
    } catch (error) {
      setPhotoError(error.message || "Profile photo could not be saved.");
    } finally {
      setPhotoSaving(false);
    }
  }

  function select(label) {
    setActive(label);
    setOpen(false);
  }

  function closeAccountMenu() {
    accountTrigger.current?.focus();
    setProfileMenuOpen(false);
  }

  function openPhotoPreview(trigger) {
    photoReturnFocus.current = trigger;
    setPhotoPreviewOpen(true);
  }

  const sidebar = (mobile = false) => (
    <aside className="workspace-sidebar flex h-full min-h-0 flex-col border-r border-slate-200">
      <div className="flex min-h-24 items-center justify-between gap-2 border-b border-slate-100 px-5 py-5">
        <div className="min-w-0 flex-1">
          <BrandLogo variant="compact" className="h-auto w-full max-w-[204px]" />
        </div>
        {mobile && <button className="workspace-icon-button" data-dialog-initial-focus onClick={() => setOpen(false)} type="button" aria-label="Close navigation">
          <X size={18} />
        </button>}
      </div>

      <nav aria-label="Primary navigation" className="min-h-0 flex-1 space-y-1.5 overflow-y-auto px-4 py-6">
        {items.map(([label, Icon]) => {
          const selected = active === label;
          return (
            <button
              className="workspace-nav-item flex w-full items-center gap-3 rounded-xl px-3.5 py-3 text-left text-sm font-medium transition-colors"
              aria-current={selected ? "page" : undefined}
              key={label}
              onClick={() => select(label)}
              type="button"
            >
              <Icon className={selected ? "text-brand-700" : "text-slate-600"} size={19} aria-hidden="true" />
              {label === "Settings" ? "My Profile" : label}
            </button>
          );
        })}
      </nav>

      <div className="shrink-0 border-t border-slate-100 p-4">
        <button className="mb-3 flex w-full items-center gap-3 rounded-xl border border-slate-200 bg-slate-50/70 p-3 text-left transition-colors hover:bg-slate-100" onClick={() => select("Settings")} type="button">
          <UserAvatar user={user} className="h-10 w-10" />
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-semibold text-slate-900">{user?.name || user?.email}</p>
            <p className="text-xs capitalize text-slate-500">{user?.role}</p>
          </div>
        </button>
        <button className="btn-neutral flex w-full items-center justify-center gap-2 px-3 py-2 text-sm" onClick={logout} type="button">
          <LogOut size={16} />
          Logout
        </button>
      </div>
    </aside>
  );

  return (
    <div className="app-shell lg:flex" data-student-dashboard={user.role === "student" ? "true" : undefined}>
      <a className="workspace-skip-link" data-exam-navigation href="#workspace-main" onClick={(event) => { event.preventDefault(); main.current?.focus(); }}>Skip to main content</a>
      <div data-exam-navigation className="hidden lg:fixed lg:inset-y-0 lg:z-40 lg:block lg:w-[var(--workspace-sidebar-width)]">{sidebar()}</div>
      <ModalDialog aria-label="Navigation" className="workspace-drawer" data-exam-navigation id="workspace-navigation" open={open} onDismiss={() => setOpen(false)} dismissOnBackdrop returnFocusRef={drawerTrigger} fallbackFocusRef={main}>
        {sidebar(true)}
      </ModalDialog>

      <div data-exam-content className="min-w-0 flex-1 lg:pl-[var(--workspace-sidebar-width)]">
        <header data-exam-navigation className="sticky top-0 z-30 border-b border-slate-200 bg-white/95 backdrop-blur">
          <div className="workspace-content flex min-h-[4.5rem] items-center gap-3 py-2">
            <button className="workspace-icon-button lg:hidden" ref={drawerTrigger} onClick={() => setOpen(true)} type="button" aria-label="Open navigation" aria-haspopup="dialog" aria-controls="workspace-navigation" aria-expanded={open}>
              <Menu size={19} />
            </button>
            <div className="min-w-0 flex-1">
              <p className="hidden text-[11px] font-medium text-slate-500 sm:block">GradeSense AI <span aria-hidden="true" className="mx-1.5 text-slate-300">/</span> <span className="text-brand-700">{active}</span></p>
              <p id="workspace-page-label" className="truncate text-base font-semibold text-slate-900">{active}</p>
            </div>
            <NotificationCenter key={user.id} onNavigate={onNotificationNavigate} />
            <div className="relative shrink-0" ref={accountRoot}
              onKeyDown={(event) => { if (profileMenuOpen && event.key === "Escape") { event.preventDefault(); event.stopPropagation(); closeAccountMenu(); } }}
              onBlur={(event) => { if (event.relatedTarget && !event.currentTarget.contains(event.relatedTarget)) setProfileMenuOpen(false); }}>
              <input ref={photoInputRef} className="hidden" type="file" accept="image/jpeg,image/png,image/webp" onChange={choosePhoto} />
              {user.role === "student" ? <div className="flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2 py-1 text-left md:gap-3 md:px-3">
                <button aria-label="Preview profile picture" title="Preview profile picture" className="shrink-0 cursor-pointer rounded-full transition hover:opacity-80" onClick={(event) => openPhotoPreview(event.currentTarget)} type="button"><UserAvatar user={user} className="h-8 w-8" textClassName="text-xs" /></button>
                <button className="workspace-account-toggle max-w-40" ref={accountTrigger} onClick={() => setProfileMenuOpen((isOpen) => !isOpen)} type="button" aria-label="Open account menu" aria-expanded={profileMenuOpen} aria-controls="workspace-account-actions">
                  <span className="hidden min-w-0 md:block"><span className="block truncate text-sm font-bold text-slate-950">{user?.name || user?.email}</span><span className="block text-xs capitalize text-slate-600">{user?.role}</span></span>
                  <ChevronDown size={16} aria-hidden="true" />
                </button>
              </div> : <button className="workspace-account-toggle rounded-lg border border-slate-200 bg-white px-2 md:px-3" ref={accountTrigger} onClick={() => setProfileMenuOpen((isOpen) => !isOpen)} type="button" aria-label="Open account menu" aria-expanded={profileMenuOpen} aria-controls="workspace-account-actions">
                <UserAvatar user={user} className="h-8 w-8" textClassName="text-xs" />
                <div className="hidden max-w-40 md:block">
                  <p className="truncate text-sm font-bold text-slate-950">{user?.name || user?.email}</p>
                  <p className="text-xs capitalize text-slate-500">{user?.role}</p>
                </div>
                <ChevronDown size={16} aria-hidden="true" />
              </button>}
              {profileMenuOpen && (
                <div className="premium-card-elevated workspace-account-actions absolute right-0 top-[calc(100%+0.5rem)] z-50 max-h-[calc(100dvh-5rem)] w-[min(18rem,calc(100vw-2rem))] overflow-y-auto py-2" id="workspace-account-actions" role="group" aria-label="Account actions">
                  <div className="flex items-center gap-3 border-b border-slate-100 px-4 py-3">
                    <button aria-label={user.role === "student" ? "Preview profile picture" : "Change profile photo"} title={user.role === "student" ? "Preview profile picture" : "Change profile photo"} className="shrink-0 cursor-pointer rounded-full transition hover:opacity-80 disabled:cursor-wait" disabled={photoSaving} onClick={() => {
                      if (user.role !== "student") { photoInputRef.current?.click(); return; }
                      closeAccountMenu();
                      openPhotoPreview(accountTrigger.current);
                    }} type="button">
                      {photoPreview ? <img className="h-11 w-11 rounded-full object-cover" src={photoPreview} alt="Selected profile photo preview" /> : <UserAvatar user={user} className="h-11 w-11" />}
                    </button>
                    <div className="min-w-0">
                      <p className="truncate text-sm font-black text-slate-950">{user?.name || user?.email}</p>
                      <p className="truncate text-xs text-slate-500">{user?.email}</p>
                      {user?.role === "student" && <p className="truncate text-xs text-slate-500">Student Number: {user?.studentNumber || "Not available"}</p>}
                    </div>
                  </div>
                  {selectedPhoto && <div className="flex gap-2 px-4 py-3"><button className="btn-primary px-3 py-2 text-sm" disabled={photoSaving} onClick={savePhoto} type="button">{photoSaving ? "Saving..." : "Save Photo"}</button><button className="btn-neutral px-3 py-2 text-sm" disabled={photoSaving} onClick={() => { setSelectedPhoto(null); setPhotoError(""); }} type="button">Cancel</button></div>}
                  {photoError && <p className="px-4 py-2 text-xs text-red-700" role="alert">{photoError}</p>}
                  <button className="w-full px-4 py-2.5 text-left text-sm font-semibold text-slate-700 hover:bg-slate-50" type="button" onClick={() => { select("Settings"); closeAccountMenu(); }}>Account Settings</button>
                  <div className="my-2 border-t border-slate-100" />
                  <button className="flex w-full items-center gap-2 px-4 py-2.5 text-left text-sm font-semibold text-red-600 hover:bg-red-50" type="button" onClick={logout}><LogOut size={16} />Sign out</button>
                </div>
              )}
              </div>
            </div>
        </header>
        <main className="workspace-content min-w-0 py-6 xl:py-8" id="workspace-main" ref={main} tabIndex={-1}>{children}</main>
      </div>
      {user.role === "student" && photoPreviewOpen && <ProfilePhotoPreview key={user.id} returnFocusRef={photoReturnFocus} onClose={() => setPhotoPreviewOpen(false)} />}
    </div>
  );
}
