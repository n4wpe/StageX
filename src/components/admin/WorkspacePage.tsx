import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  Cloud,
  CloudDownload,
  CloudUpload,
  Copy,
  Crown,
  Eye,
  EyeOff,
  FileAudio,
  FileImage,
  FileText,
  Film,
  FolderSync,
  HardDriveDownload,
  KeyRound,
  Loader2,
  LogOut,
  Mail,
  MailCheck,
  Pencil,
  Plus,
  RefreshCw,
  Settings,
  Trash2,
  Upload,
  UserMinus,
  Users,
  X,
} from 'lucide-react';
import { useTeamWorkspace } from '../../context/TeamWorkspaceContext';
import { formatFileSize } from '../../utils/workspaceFileSync';

const ACTIVE_CREW_WINDOW_MS = 10 * 60 * 1000;

function formatRelativeTime(ms: number | null): string {
  if (!ms) return 'Never';
  const diffSec = Math.max(0, Math.floor((Date.now() - ms) / 1000));
  if (diffSec < 15) return 'Just now';
  if (diffSec < 60) return `${diffSec}s ago`;
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  return new Date(ms).toLocaleDateString();
}

function roleLabel(role: 'owner' | 'editor' | 'viewer' | null): string {
  if (role === 'owner') return 'Owner';
  if (role === 'editor') return 'Editor';
  if (role === 'viewer') return 'Viewer';
  return 'Member';
}

function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'P';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
}

export function WorkspacePage() {
  const {
    isCloudConfigured,
    missingConfigKeys,
    authReady,
    user,
    isEmailVerified,
    isSigningIn,
    isBusy,
    feedback,
    clearFeedback,
    workspaces,
    activeWorkspaceId,
    activeWorkspace,
    activeRole,
    members,
    activeCrewCount,
    pendingInvites,
    incomingInvites,
    cloudState,
    cloudFiles,
    cloudFilesRulesPending,
    firebaseProjectId,
    fileSyncProgress,
    autoSyncEnabled,
    setAutoSyncEnabled,
    lastSyncedAtMs,
    hasUnsavedLocalChanges,
    signInWithGoogle,
    signInWithEmail,
    signUpWithEmail,
    resendVerificationEmail,
    resendCooldownSec,
    refreshEmailVerification,
    sendPasswordReset,
    hasPasswordProvider,
    updateAccountDisplayName,
    changeAccountPassword,
    signOutWorkspace,
    refreshWorkspaces,
    selectWorkspace,
    createWorkspace,
    joinWorkspaceByInviteCode,
    sendEmailInvite,
    updatePendingInviteRole,
    cancelPendingInvite,
    acceptIncomingInvite,
    declineIncomingInvite,
    updateWorkspaceMeta,
    rotateInviteCode,
    updateMemberRole,
    transferOwnership,
    removeMember,
    leaveWorkspace,
    deleteWorkspace,
    pushConflict,
    resolvePushConflict,
    pushLocalStateToCloud,
    pullCloudStateToLocal,
    syncWorkspaceFilesOnly,
    uploadExtraFilesToCloud,
    deleteCloudFile,
  } = useTeamWorkspace();

  // Auth form state
  const [authMode, setAuthMode] = useState<'signin' | 'signup'>('signin');
  const [emailInput, setEmailInput] = useState('');
  const [passwordInput, setPasswordInput] = useState('');
  const [confirmPasswordInput, setConfirmPasswordInput] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [localAuthError, setLocalAuthError] = useState<string | null>(null);
  const [displayNameInput, setDisplayNameInput] = useState('');

  // Account settings modal state
  const [accountOpen, setAccountOpen] = useState(false);
  const [accountNameInput, setAccountNameInput] = useState('');
  const [currentPwdInput, setCurrentPwdInput] = useState('');
  const [newPwdInput, setNewPwdInput] = useState('');
  const [confirmNewPwdInput, setConfirmNewPwdInput] = useState('');
  const [accountLocalError, setAccountLocalError] = useState<string | null>(null);

  // Transfer host confirmation modal
  const [pendingTransferMember, setPendingTransferMember] = useState<{ uid: string; name: string } | null>(null);

  // Room UI state
  const [showCreateForm, setShowCreateForm] = useState(false);
  const [newName, setNewName] = useState('');
  const [newDesc, setNewDesc] = useState('');
  const [joinCode, setJoinCode] = useState('');
  const [inviteEmail, setInviteEmail] = useState('');
  const [inviteRole, setInviteRole] = useState<'editor' | 'viewer'>('editor');
  const [copiedInvite, setCopiedInvite] = useState(false);
  const [editingMeta, setEditingMeta] = useState(false);
  const [editName, setEditName] = useState('');
  const [editDesc, setEditDesc] = useState('');
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [confirmLeave, setConfirmLeave] = useState(false);

  // Simple "Want to save your changes?" modal for room switching
  const [pendingSwitchRoomId, setPendingSwitchRoomId] = useState<string | null>(null);

  // Cloud Files UI state
  const [fileFilter, setFileFilter] = useState<'all' | 'image' | 'audio' | 'other'>('all');
  const [copiedFilePath, setCopiedFilePath] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const fileCounts = useMemo(() => {
    let image = 0;
    let audio = 0;
    let other = 0;
    let totalBytes = 0;
    for (const f of cloudFiles) {
      totalBytes += f.sizeBytes;
      if (f.kind === 'image') image += 1;
      else if (f.kind === 'audio') audio += 1;
      else other += 1;
    }
    return { all: cloudFiles.length, image, audio, other, totalBytes };
  }, [cloudFiles]);

  const filteredCloudFiles = useMemo(() => {
    if (fileFilter === 'all') return cloudFiles;
    if (fileFilter === 'image') return cloudFiles.filter((f) => f.kind === 'image');
    if (fileFilter === 'audio') return cloudFiles.filter((f) => f.kind === 'audio');
    return cloudFiles.filter((f) => f.kind !== 'image' && f.kind !== 'audio');
  }, [cloudFiles, fileFilter]);

  useEffect(() => {
    setConfirmDelete(false);
    setConfirmLeave(false);
    setEditingMeta(false);
    setPendingTransferMember(null);
    setFileFilter('all');
  }, [activeWorkspaceId]);

  useEffect(() => {
    if (!feedback || feedback.kind === 'err') return undefined;
    const id = window.setTimeout(() => clearFeedback(), 5000);
    return () => window.clearTimeout(id);
  }, [feedback, clearFeedback]);

  const handleOpenAccountModal = () => {
    setAccountNameInput(user?.displayName || user?.email?.split('@')[0] || '');
    setCurrentPwdInput('');
    setNewPwdInput('');
    setConfirmNewPwdInput('');
    setAccountLocalError(null);
    setAccountOpen(true);
  };

  const handleSaveAccountName = async (e: React.FormEvent) => {
    e.preventDefault();
    setAccountLocalError(null);
    const ok = await updateAccountDisplayName(accountNameInput);
    if (ok) {
      setAccountOpen(false);
    }
  };

  const handleSaveAccountPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setAccountLocalError(null);
    if (newPwdInput !== confirmNewPwdInput) {
      setAccountLocalError('New passwords do not match.');
      return;
    }
    const ok = await changeAccountPassword(currentPwdInput, newPwdInput);
    if (ok) {
      setCurrentPwdInput('');
      setNewPwdInput('');
      setConfirmNewPwdInput('');
      setAccountOpen(false);
    }
  };

  const handleAuthSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLocalAuthError(null);
    if (authMode === 'signup') {
      if (passwordInput !== confirmPasswordInput) {
        setLocalAuthError('Passwords do not match.');
        return;
      }
      const ok = await signUpWithEmail({
        email: emailInput,
        password: passwordInput,
        displayName: displayNameInput,
      });
      if (ok) {
        setPasswordInput('');
        setConfirmPasswordInput('');
      }
    } else {
      const ok = await signInWithEmail(emailInput, passwordInput);
      if (ok) {
        setPasswordInput('');
      }
    }
  };

  const handleRequestRoomSwitch = (targetId: string) => {
    if (targetId === activeWorkspaceId) return;
    if (activeWorkspaceId && activeRole !== 'viewer' && hasUnsavedLocalChanges()) {
      setPendingSwitchRoomId(targetId);
      return;
    }
    void selectWorkspace(targetId, { loadTarget: true });
  };

  const handleConfirmSwitch = async (saveFirst: boolean) => {
    const targetId = pendingSwitchRoomId;
    setPendingSwitchRoomId(null);
    if (!targetId) return;
    clearFeedback();
    await selectWorkspace(targetId, { saveCurrentFirst: saveFirst, loadTarget: true });
  };

  const handleCopyInvite = async () => {
    if (!activeWorkspace?.inviteCode) return;
    try {
      await navigator.clipboard.writeText(activeWorkspace.inviteCode);
      setCopiedInvite(true);
      window.setTimeout(() => setCopiedInvite(false), 1800);
    } catch {
      // ignore clipboard errors
    }
  };

  const handleCreateSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const ok = await createWorkspace({ name: newName, description: newDesc });
    if (ok) {
      setNewName('');
      setNewDesc('');
      setShowCreateForm(false);
    }
  };

  const handleJoinSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const ok = await joinWorkspaceByInviteCode(joinCode);
    if (ok) {
      setJoinCode('');
    }
  };

  const handleSendInviteSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const ok = await sendEmailInvite({ email: inviteEmail, role: inviteRole });
    if (ok) {
      setInviteEmail('');
    }
  };

  const handleSaveMeta = async (e: React.FormEvent) => {
    e.preventDefault();
    const ok = await updateWorkspaceMeta({ name: editName, description: editDesc });
    if (ok) setEditingMeta(false);
  };

  const handleCopyFilePath = async (uploadPath: string) => {
    try {
      await navigator.clipboard.writeText(uploadPath);
      setCopiedFilePath(uploadPath);
      window.setTimeout(() => {
        setCopiedFilePath((prev) => (prev === uploadPath ? null : prev));
      }, 1800);
    } catch {
      // ignore clipboard errors
    }
  };

  const handleUploadFilesSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const selected = e.target.files ? Array.from(e.target.files) : [];
    e.target.value = '';
    if (selected.length === 0) return;
    await uploadExtraFilesToCloud(selected);
  };

  // 1) Signed-out view (Email/Password + Google)
  if (!user) {
    return (
      <div className="min-h-screen bg-[#FAFAFA] text-[#0F172A] px-6 py-8 lg:px-10">
        <div className="max-w-[1120px] mx-auto">
          <div className="mb-8">
            <div className="text-xs font-medium text-slate-500">Workspace</div>
            <h1 className="text-[28px] font-bold tracking-tight text-[#0F172A] mt-0.5 leading-tight">
              Team Workspace
            </h1>
            <p className="text-sm text-slate-500 mt-1.5">
              Configure and share broadcast materials with your team through optional sign-in.
            </p>
          </div>

          <div className="bg-white border border-slate-200 rounded-2xl px-6 sm:px-12 py-12 flex flex-col items-center text-center">
            <div className="w-16 h-16 rounded-2xl bg-[#E8F1EF] border border-[#D4E6E2] flex items-center justify-center mb-5">
              <Users className="w-7 h-7 text-[#1E6055]" strokeWidth={1.85} />
            </div>

            <h2 className="text-[22px] font-bold tracking-tight text-[#0F172A]">
              Let the team use the same workstation
            </h2>
            <p className="text-sm text-slate-500 mt-2.5 max-w-md leading-relaxed">
              Every account gets a personal room. Invite teammates by email or code to share match
              setup, HUD canvas settings, and broadcast materials.
            </p>

            {/* Email / Password Form */}
            <div className="w-full max-w-sm mt-7 text-left">
              <div className="grid grid-cols-2 gap-1 p-1 rounded-lg bg-slate-100 border border-slate-200 mb-4">
                <button
                  type="button"
                  onClick={() => {
                    setAuthMode('signin');
                    setLocalAuthError(null);
                    clearFeedback();
                  }}
                  className={`py-1.5 rounded-md text-xs font-semibold transition-colors cursor-pointer ${
                    authMode === 'signin'
                      ? 'bg-white text-[#0F172A] shadow-xs'
                      : 'text-slate-600 hover:text-[#0F172A]'
                  }`}
                >
                  Sign In
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setAuthMode('signup');
                    setLocalAuthError(null);
                    clearFeedback();
                  }}
                  className={`py-1.5 rounded-md text-xs font-semibold transition-colors cursor-pointer ${
                    authMode === 'signup'
                      ? 'bg-white text-[#0F172A] shadow-xs'
                      : 'text-slate-600 hover:text-[#0F172A]'
                  }`}
                >
                  Create Account
                </button>
              </div>

              <form onSubmit={(e) => void handleAuthSubmit(e)} className="space-y-3">
                {authMode === 'signup' && (
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                      Display Name
                    </label>
                    <input
                      type="text"
                      value={displayNameInput}
                      onChange={(e) => setDisplayNameInput(e.target.value)}
                      maxLength={80}
                      placeholder="Alex (Producer)"
                      disabled={!isCloudConfigured}
                      required
                      className="w-full px-3 py-2 rounded-lg border border-slate-200 text-xs text-[#0F172A] focus:outline-none focus:border-[#1F6A5E] disabled:bg-slate-50"
                    />
                  </div>
                )}

                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                    Email
                  </label>
                  <input
                    type="email"
                    value={emailInput}
                    onChange={(e) => setEmailInput(e.target.value)}
                    placeholder="you@example.com"
                    disabled={!isCloudConfigured}
                    required
                    className="w-full px-3 py-2 rounded-lg border border-slate-200 text-xs text-[#0F172A] focus:outline-none focus:border-[#1F6A5E] disabled:bg-slate-50"
                  />
                </div>

                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="text-[11px] font-semibold text-slate-600">Password</label>
                    {authMode === 'signin' && (
                      <button
                        type="button"
                        disabled={!isCloudConfigured || isBusy}
                        onClick={() => void sendPasswordReset(emailInput)}
                        className="text-[11px] font-medium text-[#1F6A5E] hover:underline cursor-pointer disabled:opacity-50"
                      >
                        Forgot password?
                      </button>
                    )}
                  </div>
                  <div className="relative">
                    <input
                      type={showPassword ? 'text' : 'password'}
                      value={passwordInput}
                      onChange={(e) => {
                        setPasswordInput(e.target.value);
                        if (localAuthError) setLocalAuthError(null);
                      }}
                      placeholder="At least 6 characters"
                      disabled={!isCloudConfigured}
                      required
                      minLength={6}
                      className="w-full px-3 py-2 pr-9 rounded-lg border border-slate-200 text-xs text-[#0F172A] focus:outline-none focus:border-[#1F6A5E] disabled:bg-slate-50"
                    />
                    <button
                      type="button"
                      aria-label={showPassword ? 'Hide password' : 'Show password'}
                      onClick={() => setShowPassword((prev) => !prev)}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 cursor-pointer"
                    >
                      {showPassword ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                    </button>
                  </div>
                </div>

                {authMode === 'signup' && (
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                      Confirm Password
                    </label>
                    <input
                      type={showPassword ? 'text' : 'password'}
                      value={confirmPasswordInput}
                      onChange={(e) => {
                        setConfirmPasswordInput(e.target.value);
                        if (localAuthError) setLocalAuthError(null);
                      }}
                      placeholder="Repeat your password"
                      disabled={!isCloudConfigured}
                      required
                      minLength={6}
                      className="w-full px-3 py-2 rounded-lg border border-slate-200 text-xs text-[#0F172A] focus:outline-none focus:border-[#1F6A5E] disabled:bg-slate-50"
                    />
                  </div>
                )}

                {localAuthError && (
                  <p className="text-[11px] font-medium text-rose-600">{localAuthError}</p>
                )}

                <button
                  type="submit"
                  data-testid="workspace-email-submit-btn"
                  disabled={!authReady || isSigningIn || !isCloudConfigured}
                  className="w-full inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-lg bg-[#1F6A5E] hover:bg-[#19574D] text-white text-sm font-semibold whitespace-nowrap shrink-0 transition-colors cursor-pointer disabled:opacity-60"
                >
                  {isSigningIn ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <Mail className="w-4 h-4" />
                  )}
                  <span>
                    {!isCloudConfigured
                      ? 'Cloud Sync Unavailable'
                      : authMode === 'signup'
                      ? 'Create Account & Verify Email'
                      : 'Sign In with Email'}
                  </span>
                </button>
              </form>

              <div className="relative my-4 flex items-center">
                <div className="flex-1 border-t border-slate-200" />
                <span className="px-3 text-[11px] text-slate-400">or</span>
                <div className="flex-1 border-t border-slate-200" />
              </div>

              <button
                type="button"
                data-testid="workspace-login-btn"
                disabled={!authReady || isSigningIn || !isCloudConfigured}
                onClick={() => void signInWithGoogle()}
                className="w-full inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-[#0F172A] text-sm font-semibold whitespace-nowrap shrink-0 transition-colors cursor-pointer disabled:opacity-60"
              >
                <Cloud className="w-4 h-4 text-[#1E6055]" />
                <span>Continue with Google</span>
              </button>
              <p className="mt-2 text-[11px] text-slate-400 text-center">
                If Google popups are blocked or unavailable on your network, use Email &amp; Password above.
              </p>
            </div>

            {!isCloudConfigured && (
              <div className="mt-4 text-xs text-slate-500 max-w-md space-y-1">
                <p>
                  Cloud Sync is not configured in this build. Local production works normally
                  without login.
                </p>
                {missingConfigKeys.length > 0 && (
                  <p className="text-[11px] font-mono text-slate-400 break-words">
                    Missing build keys: {missingConfigKeys.join(', ')}
                  </p>
                )}
              </div>
            )}

            {feedback && (
              <div
                role="status"
                className={`mt-4 text-xs font-medium px-3 py-2 rounded-md border max-w-md ${
                  feedback.kind === 'err'
                    ? 'bg-rose-50 border-rose-200 text-rose-700'
                    : feedback.kind === 'ok'
                    ? 'bg-emerald-50 border-emerald-200 text-emerald-700'
                    : 'bg-slate-50 border-slate-200 text-slate-700'
                }`}
              >
                {feedback.text}
              </div>
            )}

            <div className="w-full border-t border-slate-200/90 mt-12 pt-8 grid grid-cols-1 md:grid-cols-3 gap-6">
              <div>
                <h3 className="text-sm font-semibold text-[#0F172A]">Match Setup</h3>
                <p className="text-xs text-slate-500 mt-1.5 leading-relaxed">
                  Prepare once, team uses together.
                </p>
              </div>
              <div>
                <h3 className="text-sm font-semibold text-[#0F172A]">Branding &amp; Assets</h3>
                <p className="text-xs text-slate-500 mt-1.5 leading-relaxed">
                  Members run consistent broadcasts.
                </p>
              </div>
              <div>
                <h3 className="text-sm font-semibold text-[#0F172A]">Local Independence</h3>
                <p className="text-xs text-slate-500 mt-1.5 leading-relaxed">
                  Local production completes without login.
                </p>
              </div>
            </div>
          </div>

          <p className="text-xs text-slate-500 text-center mt-5">
            Login is only for cloud sync and teamwork.
          </p>
        </div>
      </div>
    );
  }

  // 2) Mandatory Email Verification Gate
  if (!isEmailVerified) {
    return (
      <div className="min-h-screen bg-[#FAFAFA] text-[#0F172A] px-6 py-8 lg:px-10">
        <div className="max-w-[720px] mx-auto">
          <div className="mb-8">
            <div className="text-xs font-medium text-slate-500">Workspace</div>
            <h1 className="text-[28px] font-bold tracking-tight text-[#0F172A] mt-0.5 leading-tight">
              Verify your email
            </h1>
          </div>

          <div className="bg-white border border-slate-200 rounded-2xl px-8 py-12 flex flex-col items-center text-center">
            <div className="w-16 h-16 rounded-2xl bg-[#E8F1EF] border border-[#D4E6E2] flex items-center justify-center mb-5">
              <MailCheck className="w-7 h-7 text-[#1E6055]" />
            </div>
            <h2 className="text-xl font-bold text-[#0F172A]">Check your inbox</h2>
            <p className="text-sm text-slate-500 mt-2.5 max-w-md leading-relaxed">
              We require a verified email address to protect team rooms and email invites. Open the
              verification link sent to{' '}
              <span className="font-semibold text-[#0F172A]">{user.email}</span> — this page will
              unlock automatically as soon as you verify.
            </p>
            <p className="mt-2.5 inline-flex items-center gap-1.5 text-xs font-medium text-[#1E6055]">
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
              <span>Waiting for verification...</span>
            </p>

            {feedback && (
              <div
                role="status"
                className={`mt-5 text-xs font-medium px-3 py-2 rounded-md border max-w-md ${
                  feedback.kind === 'err'
                    ? 'bg-rose-50 border-rose-200 text-rose-700'
                    : feedback.kind === 'ok'
                    ? 'bg-emerald-50 border-emerald-200 text-emerald-700'
                    : 'bg-sky-50 border-sky-200 text-sky-700'
                }`}
              >
                {feedback.text}
              </div>
            )}

            <div className="flex flex-wrap items-center justify-center gap-2.5 mt-7">
              <button
                type="button"
                disabled={isBusy}
                onClick={() => void refreshEmailVerification()}
                className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-[#1F6A5E] hover:bg-[#19574D] text-white text-sm font-semibold whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-60"
              >
                {isBusy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Check className="w-4 h-4" />}
                <span>I&apos;ve Verified — Continue</span>
              </button>
              <button
                type="button"
                disabled={isBusy || resendCooldownSec > 0}
                onClick={() => void resendVerificationEmail()}
                className="px-4 py-2.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-60 tabular-nums"
              >
                {resendCooldownSec > 0 ? `Resend in ${resendCooldownSec}s` : 'Resend Email'}
              </button>
              <button
                type="button"
                onClick={() => void signOutWorkspace()}
                className="px-4 py-2.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-600 whitespace-nowrap shrink-0 cursor-pointer"
              >
                Sign Out
              </button>
            </div>
          </div>
        </div>
      </div>
    );
  }

  // 3) Verified Signed-In Workspace View
  const isOwner = activeRole === 'owner';
  const canEdit = activeRole === 'owner' || activeRole === 'editor';
  const userLabel = user.displayName || user.email?.split('@')[0] || 'Producer';
  const nowMs = Date.now();

  const hasUnsavedNow = Boolean(activeWorkspace && canEdit && hasUnsavedLocalChanges());

  return (
    <div className="min-h-screen bg-[#FAFAFA] text-[#0F172A] px-6 py-8 lg:px-10">
      <div className="max-w-[1200px] mx-auto space-y-6">
        {/* Header */}
        <div className="flex flex-col sm:flex-row sm:items-end sm:justify-between gap-4">
          <div>
            <div className="flex items-center gap-2 text-xs font-medium text-slate-500">
              <span>Workspace</span>
              {activeWorkspace && (
                <>
                  <span>·</span>
                  <span className="text-[#0F172A] font-semibold truncate max-w-[220px]">
                    {activeWorkspace.name}
                  </span>
                  {hasUnsavedNow && (
                    <span className="inline-flex items-center gap-1 text-amber-700 font-medium">
                      <span className="w-1.5 h-1.5 rounded-full bg-amber-500" />
                      Unsaved changes
                    </span>
                  )}
                </>
              )}
            </div>
            <h1 className="text-[28px] font-bold tracking-tight text-[#0F172A] mt-0.5 leading-tight">
              Team Workspace
            </h1>
            <p className="text-sm text-slate-500 mt-1">
              Work in one active room at a time. Switch freely between your hosted and joined rooms.
            </p>
          </div>

          <div className="flex items-center gap-2.5 self-start sm:self-auto">
            <div className="flex items-center gap-2.5 pr-3 border-r border-slate-200">
              {user.photoURL ? (
                <img
                  src={user.photoURL}
                  alt={userLabel}
                  referrerPolicy="no-referrer"
                  className="w-8 h-8 rounded-full object-cover border border-slate-200"
                />
              ) : (
                <div className="w-8 h-8 rounded-full bg-[#E8F1EF] text-[#1E6055] text-xs font-bold flex items-center justify-center border border-[#D4E6E2]">
                  {initials(userLabel)}
                </div>
              )}
              <div className="min-w-0">
                <div className="text-xs font-semibold text-[#0F172A] truncate max-w-[160px]">
                  {userLabel}
                </div>
                <div className="text-[11px] text-slate-500 truncate max-w-[180px]">
                  {user.email}
                </div>
              </div>
            </div>

            <button
              type="button"
              onClick={handleOpenAccountModal}
              title="Account settings"
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 whitespace-nowrap shrink-0 transition-colors cursor-pointer"
            >
              <Settings className="w-3.5 h-3.5" />
              <span>Account</span>
            </button>

            <button
              type="button"
              data-testid="workspace-signout-btn"
              onClick={() => void signOutWorkspace()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 whitespace-nowrap shrink-0 transition-colors cursor-pointer"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span>Sign Out</span>
            </button>
          </div>
        </div>

        {/* Feedback */}
        {feedback && (
          <div
            role="status"
            aria-live="polite"
            className={`flex items-center justify-between gap-3 px-4 py-2.5 rounded-lg border text-xs font-medium ${
              feedback.kind === 'err'
                ? 'bg-rose-50 border-rose-200 text-rose-800'
                : feedback.kind === 'ok'
                ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                : 'bg-sky-50 border-sky-200 text-sky-800'
            }`}
          >
            <span>{feedback.text}</span>
            <button
              type="button"
              onClick={clearFeedback}
              aria-label="Dismiss message"
              className="opacity-70 hover:opacity-100 cursor-pointer shrink-0"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {/* Incoming Email Invites Inbox */}
        {incomingInvites.length > 0 && (
          <div className="bg-white border border-[#BFD7D2] rounded-xl overflow-hidden">
            <div className="px-5 py-3 bg-[#F2F7F6] border-b border-[#D4E6E2] flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Mail className="w-4 h-4 text-[#1E6055]" />
                <h2 className="text-xs font-semibold text-[#144C43] uppercase tracking-wider">
                  Pending Invites
                </h2>
              </div>
              <span className="text-[11px] font-semibold text-[#1E6055] tabular-nums">
                {incomingInvites.length}
              </span>
            </div>
            <div className="divide-y divide-slate-100">
              {incomingInvites.map((inv) => (
                <div
                  key={inv.workspaceId}
                  className="px-5 py-3.5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3"
                >
                  <div>
                    <div className="text-sm font-semibold text-[#0F172A]">{inv.workspaceName}</div>
                    <div className="text-xs text-slate-500 mt-0.5 tabular-nums">
                      Invited by {inv.ownerDisplayName} · Role {roleLabel(inv.role)} ·{' '}
                      {formatRelativeTime(inv.createdAtMs)}
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => void acceptIncomingInvite(inv)}
                      className="px-4 py-1.5 rounded-lg bg-[#1F6A5E] hover:bg-[#19574D] text-white text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
                    >
                      Accept
                    </button>
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => void declineIncomingInvite(inv)}
                      className="px-3 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-600 whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
                    >
                      Decline
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Action Strip */}
        <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              data-testid="workspace-open-create-btn"
              onClick={() => setShowCreateForm((prev) => !prev)}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#1F6A5E] hover:bg-[#19574D] text-white text-xs font-semibold whitespace-nowrap shrink-0 transition-colors cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Create Room</span>
            </button>
            <button
              type="button"
              disabled={isBusy}
              onClick={() => void refreshWorkspaces()}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 whitespace-nowrap shrink-0 transition-colors cursor-pointer disabled:opacity-60"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isBusy ? 'animate-spin' : ''}`} />
              <span>Refresh</span>
            </button>
          </div>

          <form onSubmit={(e) => void handleJoinSubmit(e)} className="flex items-center gap-2">
            <input
              type="text"
              data-testid="workspace-join-code-input"
              value={joinCode}
              onChange={(e) => setJoinCode(e.target.value)}
              placeholder="Or join with code (e.g. SX-...)"
              aria-label="Room invite code"
              className="w-56 sm:w-64 px-3 py-2 rounded-lg border border-slate-200 bg-slate-50 focus:bg-white text-xs text-[#0F172A] placeholder:text-slate-400 focus:outline-none focus:border-[#1F6A5E]"
            />
            <button
              type="submit"
              data-testid="workspace-join-btn"
              disabled={isBusy || !joinCode.trim()}
              className="px-4 py-2 rounded-lg bg-[#0F172A] hover:bg-slate-800 text-white text-xs font-semibold whitespace-nowrap shrink-0 transition-colors cursor-pointer disabled:opacity-50"
            >
              Join Code
            </button>
          </form>
        </div>

        {/* Inline Create Room Panel */}
        {showCreateForm && (
          <form
            onSubmit={(e) => void handleCreateSubmit(e)}
            className="bg-white border border-slate-200 rounded-xl p-5 grid grid-cols-1 md:grid-cols-12 gap-3 items-end"
          >
            <div className="md:col-span-4">
              <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                Room Name
              </label>
              <input
                type="text"
                data-testid="workspace-create-name-input"
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                maxLength={80}
                placeholder="Spring Major Broadcast"
                className="w-full px-3 py-2 rounded-lg border border-slate-200 text-xs text-[#0F172A] focus:outline-none focus:border-[#1F6A5E]"
                required
              />
            </div>
            <div className="md:col-span-5">
              <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                Notes (optional)
              </label>
              <input
                type="text"
                value={newDesc}
                onChange={(e) => setNewDesc(e.target.value)}
                maxLength={240}
                placeholder="Main stage A & B crew"
                className="w-full px-3 py-2 rounded-lg border border-slate-200 text-xs text-[#0F172A] focus:outline-none focus:border-[#1F6A5E]"
              />
            </div>
            <div className="md:col-span-3 flex items-center gap-2 justify-end">
              <button
                type="button"
                onClick={() => setShowCreateForm(false)}
                className="px-3 py-2 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-600 whitespace-nowrap shrink-0 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                data-testid="workspace-create-submit-btn"
                disabled={isBusy || !newName.trim()}
                className="px-4 py-2 rounded-lg bg-[#1F6A5E] hover:bg-[#19574D] text-white text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
              >
                Create
              </button>
            </div>
          </form>
        )}

        {/* Main Split Layout */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
          {/* Rooms List */}
          <div className="lg:col-span-4 bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="px-4 py-3 border-b border-slate-200 flex items-center justify-between">
              <h2 className="text-xs font-semibold text-[#0F172A] uppercase tracking-wider">
                Your Rooms
              </h2>
              <span className="text-[11px] font-medium text-slate-500 tabular-nums">
                {workspaces.length}
              </span>
            </div>

            {workspaces.length === 0 ? (
              <div className="px-5 py-10 text-center">
                <p className="text-sm font-medium text-slate-700">No rooms yet</p>
                <p className="text-xs text-slate-500 mt-1">
                  Create a room or accept an invite above.
                </p>
              </div>
            ) : (
              <div className="divide-y divide-slate-100">
                {workspaces.map((ws) => {
                  const selected = ws.workspaceId === activeWorkspaceId;
                  return (
                    <button
                      key={ws.workspaceId}
                      type="button"
                      onClick={() => handleRequestRoomSwitch(ws.workspaceId)}
                      className={`w-full text-left px-4 py-3.5 transition-colors cursor-pointer ${
                        selected ? 'bg-[#F2F7F6]' : 'hover:bg-slate-50'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span
                          className={`text-sm font-semibold truncate ${
                            selected ? 'text-[#144C43]' : 'text-[#0F172A]'
                          }`}
                        >
                          {ws.name}
                        </span>
                        <span className="text-[11px] font-medium text-slate-500 shrink-0">
                          {selected ? 'Active' : roleLabel(ws.role)}
                        </span>
                      </div>
                      <div className="text-[11px] text-slate-500 mt-1 truncate">
                        {roleLabel(ws.role)} · Host {ws.ownerDisplayName}
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {/* Active Room Detail */}
          <div className="lg:col-span-8 space-y-5">
            {!activeWorkspace ? (
              <div className="bg-white border border-slate-200 rounded-xl px-6 py-14 text-center">
                <Users className="w-7 h-7 text-slate-300 mx-auto mb-3" />
                <h2 className="text-base font-semibold text-[#0F172A]">Select a room</h2>
                <p className="text-xs text-slate-500 mt-1">
                  Choose a room on the left to sync configurations and manage crew access.
                </p>
              </div>
            ) : (
              <>
                {/* Room Overview & Sync Controls */}
                <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-5">
                  <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-3">
                    {!editingMeta ? (
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <h2 className="text-xl font-bold tracking-tight text-[#0F172A] truncate">
                            {activeWorkspace.name}
                          </h2>
                          {isOwner && (
                            <button
                              type="button"
                              aria-label="Edit room name"
                              onClick={() => {
                                setEditName(activeWorkspace.name);
                                setEditDesc(activeWorkspace.description);
                                setEditingMeta(true);
                              }}
                              className="p-1 rounded text-slate-400 hover:text-[#0F172A] hover:bg-slate-100 cursor-pointer"
                            >
                              <Pencil className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                        {activeWorkspace.description ? (
                          <p className="text-xs text-slate-500 mt-1">{activeWorkspace.description}</p>
                        ) : (
                          <p className="text-xs text-slate-400 mt-1">No notes added.</p>
                        )}
                        <div className="text-[11px] text-slate-500 mt-2 tabular-nums">
                          {roleLabel(activeRole)} · Host {activeWorkspace.ownerDisplayName} · Active
                          crew: {activeCrewCount}/{members.length}
                        </div>
                      </div>
                    ) : (
                      <form onSubmit={(e) => void handleSaveMeta(e)} className="w-full space-y-2">
                        <input
                          type="text"
                          value={editName}
                          onChange={(e) => setEditName(e.target.value)}
                          maxLength={80}
                          required
                          className="w-full px-3 py-1.5 rounded-lg border border-slate-200 text-sm font-semibold text-[#0F172A] focus:outline-none focus:border-[#1F6A5E]"
                        />
                        <input
                          type="text"
                          value={editDesc}
                          onChange={(e) => setEditDesc(e.target.value)}
                          maxLength={240}
                          placeholder="Room notes"
                          className="w-full px-3 py-1.5 rounded-lg border border-slate-200 text-xs text-slate-700 focus:outline-none focus:border-[#1F6A5E]"
                        />
                        <div className="flex items-center gap-2">
                          <button
                            type="submit"
                            disabled={isBusy || !editName.trim()}
                            className="px-3 py-1.5 rounded-lg bg-[#1F6A5E] text-white text-xs font-semibold cursor-pointer disabled:opacity-50"
                          >
                            Save
                          </button>
                          <button
                            type="button"
                            onClick={() => setEditingMeta(false)}
                            className="px-3 py-1.5 rounded-lg border border-slate-200 text-xs font-semibold text-slate-600 cursor-pointer"
                          >
                            Cancel
                          </button>
                        </div>
                      </form>
                    )}

                    <label className="inline-flex items-center gap-2.5 shrink-0 cursor-pointer select-none">
                      <span className="text-xs font-medium text-slate-700 whitespace-nowrap">
                        Live Auto-Sync
                      </span>
                      <input
                        type="checkbox"
                        checked={autoSyncEnabled}
                        onChange={(e) => setAutoSyncEnabled(e.target.checked)}
                        className="sr-only peer"
                      />
                      <span className="w-9 h-5 bg-slate-200 rounded-full relative transition-colors peer-checked:bg-[#1F6A5E] after:content-[''] after:absolute after:top-0.5 after:left-0.5 after:w-4 after:h-4 after:bg-white after:rounded-full after:transition-transform peer-checked:after:translate-x-4" />
                    </label>
                  </div>

                  {/* Cloud State Summary */}
                  <div className="border-t border-slate-100 pt-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
                    <div>
                      <div className="text-xs font-semibold text-[#0F172A]">
                        Shared Broadcast State
                      </div>
                      {cloudState ? (
                        <div className="text-xs text-slate-500 mt-1 tabular-nums">
                          {cloudState.teamCount} teams · {cloudState.playerCount} players ·{' '}
                          {cloudState.fixtureCount} fixtures ·{' '}
                          {cloudFiles.length > 0 ? cloudFiles.length : cloudState.syncedFileCount}{' '}
                          files · Scene {cloudState.activeScene} · Updated by{' '}
                          {cloudState.updatedByName} {formatRelativeTime(cloudState.updatedAtMs)}
                        </div>
                      ) : (
                        <div className="text-xs text-slate-400 mt-1">
                          No cloud snapshot saved yet. Click Push to Cloud to upload your setup and
                          media files.
                        </div>
                      )}
                      {lastSyncedAtMs && (
                        <div className="text-[11px] text-slate-400 mt-0.5 tabular-nums">
                          Last synced on this device {formatRelativeTime(lastSyncedAtMs)}
                        </div>
                      )}
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        data-testid="workspace-push-btn"
                        disabled={isBusy || !canEdit}
                        title={
                          canEdit
                            ? 'Save local tournament, rosters, branding, audio rules, and uploaded media files to this room'
                            : 'Viewers cannot push updates'
                        }
                        onClick={() => void pushLocalStateToCloud()}
                        className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#1F6A5E] hover:bg-[#19574D] text-white text-xs font-semibold whitespace-nowrap shrink-0 transition-colors cursor-pointer disabled:opacity-50"
                      >
                        <CloudUpload className="w-3.5 h-3.5" />
                        <span>Push to Cloud</span>
                      </button>
                      <button
                        type="button"
                        data-testid="workspace-pull-btn"
                        disabled={isBusy || !cloudState}
                        onClick={() => void pullCloudStateToLocal(false)}
                        className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-[#0F172A] whitespace-nowrap shrink-0 transition-colors cursor-pointer disabled:opacity-50"
                      >
                        <CloudDownload className="w-3.5 h-3.5" />
                        <span>Pull to Local</span>
                      </button>
                    </div>
                  </div>

                  {fileSyncProgress && (
                    <div
                      data-testid="workspace-file-sync-progress"
                      className="rounded-lg border border-[#D4E6E2] bg-[#F2F8F6] px-3.5 py-2.5 space-y-1.5"
                    >
                      <div className="flex items-center justify-between gap-2 text-xs">
                        <div className="flex items-center gap-2 min-w-0 font-medium text-[#1E6055]">
                          <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
                          <span className="truncate">
                            {fileSyncProgress.phase === 'uploading'
                              ? 'Uploading'
                              : fileSyncProgress.phase === 'downloading'
                                ? 'Downloading'
                                : 'Removing'}{' '}
                            {fileSyncProgress.fileName}
                          </span>
                        </div>
                        <span className="text-[11px] font-semibold text-[#1E6055] tabular-nums shrink-0">
                          {fileSyncProgress.current} / {fileSyncProgress.total}
                        </span>
                      </div>
                      <div className="h-1.5 w-full rounded-full bg-[#DCECE8] overflow-hidden">
                        <div
                          className="h-full bg-[#1F6A5E] transition-all duration-200"
                          style={{
                            width: `${Math.min(
                              100,
                              Math.max(
                                6,
                                Math.round(
                                  (fileSyncProgress.current / Math.max(1, fileSyncProgress.total)) *
                                    100,
                                ),
                              ),
                            )}%`,
                          }}
                        />
                      </div>
                    </div>
                  )}

                  <p className="text-[11px] text-slate-400">
                    Syncs tournament setup, teams, players, fixtures, match config, theme colors,
                    overlay flags, scene settings, audio tracks &amp; stingers, and uploaded
                    images/audio/fonts (up to 15 MB per file) into this workspace&apos;s cloud files.
                    Live playback and local mute controls stay device-local.
                  </p>
                </div>

                {/* Cloud Files (Images, Audio, Fonts & Media) */}
                <div
                  data-testid="workspace-cloud-files-section"
                  className="bg-white border border-slate-200 rounded-xl p-5 space-y-4"
                >
                  <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                    <div>
                      <div className="flex items-center gap-2">
                        <FolderSync className="w-4 h-4 text-[#1E6055]" />
                        <h3 className="text-xs font-semibold text-[#0F172A]">
                          Cloud Files ({fileCounts.all})
                        </h3>
                        {fileCounts.totalBytes > 0 && (
                          <span className="text-[11px] text-slate-400 tabular-nums">
                            {formatFileSize(fileCounts.totalBytes)}
                          </span>
                        )}
                      </div>
                      <p className="text-xs text-slate-500 mt-0.5">
                        Uploaded team logos, player portraits, sponsors, backgrounds, audio tracks,
                        and stingers stored with this room.
                      </p>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      <input
                        ref={fileInputRef}
                        type="file"
                        multiple
                        accept="image/*,audio/*,.ttf,.otf,.woff,.woff2,.mp4,.webm"
                        onChange={(e) => void handleUploadFilesSelected(e)}
                        className="hidden"
                      />
                      {canEdit && (
                        <button
                          type="button"
                          data-testid="workspace-upload-files-btn"
                          disabled={isBusy}
                          onClick={() => fileInputRef.current?.click()}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#1F6A5E] hover:bg-[#19574D] text-white text-xs font-semibold whitespace-nowrap shrink-0 transition-colors cursor-pointer disabled:opacity-50"
                        >
                          <Upload className="w-3.5 h-3.5" />
                          <span>Upload Files</span>
                        </button>
                      )}
                      <button
                        type="button"
                        data-testid="workspace-sync-files-btn"
                        disabled={isBusy || cloudFiles.length === 0}
                        onClick={() => void syncWorkspaceFilesOnly(false)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-[#0F172A] whitespace-nowrap shrink-0 transition-colors cursor-pointer disabled:opacity-50"
                      >
                        <HardDriveDownload className="w-3.5 h-3.5" />
                        <span>Sync to Local</span>
                      </button>
                    </div>
                  </div>

                  {cloudFilesRulesPending && (
                    <div
                      data-testid="workspace-cloud-files-rules-notice"
                      className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-lg border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-900"
                    >
                      <div className="space-y-0.5">
                        <div className="font-semibold">
                          Deploy updated Firestore rules to enable Cloud Files
                          {firebaseProjectId ? ` (${firebaseProjectId})` : ''}
                        </div>
                        <p className="text-[11px] text-amber-800">
                          Run{' '}
                          <code className="px-1 py-0.5 rounded bg-amber-100 font-mono text-[11px]">
                            firebase deploy --only firestore:rules
                          </code>{' '}
                          or paste the updated <code className="font-mono">firestore.rules</code>{' '}
                          into Firebase Console &rarr; Firestore &rarr; Rules.
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => void refreshWorkspaces()}
                        className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md border border-amber-300 bg-white hover:bg-amber-100 text-amber-900 text-[11px] font-semibold whitespace-nowrap shrink-0 cursor-pointer"
                      >
                        <RefreshCw className="w-3 h-3" />
                        <span>Recheck</span>
                      </button>
                    </div>
                  )}

                  {/* Category Filters */}
                  {cloudFiles.length > 0 && (
                    <div className="flex flex-wrap items-center gap-1.5 border-b border-slate-100 pb-3">
                      {(
                        [
                          { id: 'all', label: `All (${fileCounts.all})` },
                          { id: 'image', label: `Images (${fileCounts.image})` },
                          { id: 'audio', label: `Audio (${fileCounts.audio})` },
                          { id: 'other', label: `Fonts & Media (${fileCounts.other})` },
                        ] as const
                      ).map((tab) => (
                        <button
                          key={tab.id}
                          type="button"
                          onClick={() => setFileFilter(tab.id)}
                          className={`px-2.5 py-1 rounded-md text-[11px] font-semibold transition-colors cursor-pointer ${
                            fileFilter === tab.id
                              ? 'bg-[#E8F1EF] text-[#1E6055]'
                              : 'text-slate-500 hover:text-[#0F172A] hover:bg-slate-50'
                          }`}
                        >
                          {tab.label}
                        </button>
                      ))}
                    </div>
                  )}

                  {filteredCloudFiles.length === 0 ? (
                    <div className="rounded-lg border border-dashed border-slate-200 bg-slate-50/70 px-4 py-6 text-center">
                      <p className="text-xs font-medium text-slate-600">
                        {cloudFiles.length === 0
                          ? 'No cloud files synced yet.'
                          : 'No files match this filter.'}
                      </p>
                      <p className="text-[11px] text-slate-400 mt-1">
                        {cloudFiles.length === 0
                          ? 'Push to Cloud to automatically upload all logos, avatars, backgrounds, and audio tracks used in your broadcast, or click Upload Files above.'
                          : 'Switch to another tab to view other synced media files.'}
                      </p>
                    </div>
                  ) : (
                    <div className="max-h-72 overflow-y-auto divide-y divide-slate-100 pr-1">
                      {filteredCloudFiles.map((file) => {
                        const isImage = file.kind === 'image';
                        const isAudio = file.kind === 'audio';
                        const isVideo = file.kind === 'video';
                        const isCopied = copiedFilePath === file.uploadPath;
                        return (
                          <div
                            key={file.fileId}
                            className="py-2.5 flex items-center justify-between gap-3"
                          >
                            <div className="flex items-center gap-3 min-w-0">
                              <div className="relative w-9 h-9 rounded-lg border border-slate-200 bg-slate-50 flex items-center justify-center overflow-hidden shrink-0">
                                {isImage ? (
                                  <>
                                    <FileImage className="w-4 h-4 text-slate-400" />
                                    <img
                                      src={file.uploadPath}
                                      alt={file.fileName}
                                      className="absolute inset-0 w-full h-full object-contain bg-slate-100"
                                      onError={(e) => {
                                        e.currentTarget.style.display = 'none';
                                      }}
                                    />
                                  </>
                                ) : isAudio ? (
                                  <FileAudio className="w-4 h-4 text-[#1E6055]" />
                                ) : isVideo ? (
                                  <Film className="w-4 h-4 text-[#1E6055]" />
                                ) : (
                                  <FileText className="w-4 h-4 text-slate-500" />
                                )}
                              </div>

                              <div className="min-w-0">
                                <div className="flex items-center gap-2">
                                  <span className="text-xs font-semibold text-[#0F172A] truncate">
                                    {file.fileName}
                                  </span>
                                  <span className="text-[10px] font-medium text-slate-400 uppercase shrink-0">
                                    {file.kind}
                                  </span>
                                </div>
                                <div className="text-[11px] text-slate-400 truncate tabular-nums">
                                  {formatFileSize(file.sizeBytes)} · {file.uploadPath} ·{' '}
                                  {file.uploadedByName} {formatRelativeTime(file.updatedAtMs)}
                                </div>
                              </div>
                            </div>

                            <div className="flex items-center gap-1.5 shrink-0">
                              <button
                                type="button"
                                title={`Copy ${file.uploadPath}`}
                                onClick={() => void handleCopyFilePath(file.uploadPath)}
                                className="inline-flex items-center gap-1 px-2 py-1 rounded-md border border-slate-200 bg-white hover:bg-slate-50 text-[11px] font-medium text-slate-600 transition-colors cursor-pointer"
                              >
                                {isCopied ? (
                                  <>
                                    <Check className="w-3 h-3 text-[#1E6055]" />
                                    <span className="text-[#1E6055]">Copied</span>
                                  </>
                                ) : (
                                  <>
                                    <Copy className="w-3 h-3" />
                                    <span>Path</span>
                                  </>
                                )}
                              </button>
                              {canEdit && (
                                <button
                                  type="button"
                                  disabled={isBusy}
                                  title="Remove file from workspace cloud"
                                  onClick={() => void deleteCloudFile(file.fileId)}
                                  className="p-1.5 rounded-md border border-slate-200 bg-white hover:bg-red-50 hover:border-red-200 text-slate-400 hover:text-red-600 transition-colors cursor-pointer disabled:opacity-50"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              )}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>

                {/* Invite Teammates (Host Only) */}
                {isOwner && (
                  <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-5">
                    <div>
                      <div className="text-xs font-semibold text-[#0F172A]">Invite by Email</div>
                      <p className="text-xs text-slate-500 mt-0.5">
                        Teammates see the invite under Pending Invites as soon as they sign in with
                        that verified email.
                      </p>
                      <form
                        onSubmit={(e) => void handleSendInviteSubmit(e)}
                        className="mt-3 flex flex-col sm:flex-row gap-2"
                      >
                        <input
                          type="email"
                          value={inviteEmail}
                          onChange={(e) => setInviteEmail(e.target.value)}
                          placeholder="teammate@example.com"
                          required
                          className="flex-1 min-w-0 px-3 py-2 rounded-lg border border-slate-200 text-xs text-[#0F172A] focus:outline-none focus:border-[#1F6A5E]"
                        />
                        <select
                          aria-label="Invite role"
                          value={inviteRole}
                          onChange={(e) => setInviteRole(e.target.value as 'editor' | 'viewer')}
                          className="px-3 py-2 rounded-lg border border-slate-200 bg-white text-xs font-medium text-[#0F172A] focus:outline-none focus:border-[#1F6A5E] cursor-pointer"
                        >
                          <option value="editor">Editor</option>
                          <option value="viewer">Viewer</option>
                        </select>
                        <button
                          type="submit"
                          disabled={isBusy || !inviteEmail.trim()}
                          className="px-4 py-2 rounded-lg bg-[#1F6A5E] hover:bg-[#19574D] text-white text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
                        >
                          Send Invite
                        </button>
                      </form>

                      {pendingInvites.length > 0 && (
                        <div className="mt-3 border-t border-slate-100 pt-3 space-y-2">
                          <div className="text-[11px] font-semibold text-slate-500 uppercase tracking-wider">
                            Sent Pending Invites ({pendingInvites.length})
                          </div>
                          {pendingInvites.map((inv) => (
                            <div
                              key={inv.inviteeEmail}
                              className="flex items-center justify-between gap-2 text-xs py-1"
                            >
                              <div className="min-w-0 truncate">
                                <span className="font-medium text-[#0F172A]">
                                  {inv.inviteeEmail}
                                </span>
                                <span className="text-slate-400 ml-2">
                                  {formatRelativeTime(inv.createdAtMs)}
                                </span>
                              </div>
                              <div className="flex items-center gap-2 shrink-0">
                                <select
                                  aria-label={`Pending invite role for ${inv.inviteeEmail}`}
                                  value={inv.role}
                                  disabled={isBusy}
                                  onChange={(e) =>
                                    void updatePendingInviteRole(
                                      inv.inviteeEmail,
                                      e.target.value as 'editor' | 'viewer',
                                    )
                                  }
                                  className="px-2 py-1 rounded-md border border-slate-200 bg-white text-[11px] font-medium text-[#0F172A] focus:outline-none focus:border-[#1F6A5E] cursor-pointer"
                                >
                                  <option value="editor">Editor</option>
                                  <option value="viewer">Viewer</option>
                                </select>
                                <button
                                  type="button"
                                  disabled={isBusy}
                                  onClick={() => void cancelPendingInvite(inv.inviteeEmail)}
                                  className="text-[11px] font-semibold text-rose-600 hover:underline whitespace-nowrap shrink-0 cursor-pointer"
                                >
                                  Cancel
                                </button>
                              </div>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>

                    {activeWorkspace.inviteCode && (
                      <div className="border-t border-slate-100 pt-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                        <div className="flex items-start gap-2.5">
                          <KeyRound className="w-4 h-4 text-[#1E6055] mt-0.5 shrink-0" />
                          <div>
                            <div className="text-xs font-semibold text-[#0F172A]">
                              Backup Invite Code
                            </div>
                            <p className="text-xs text-slate-500 mt-0.5">
                              Paste this code into Discord, WeChat, or QQ. Joins as Editor.
                            </p>
                          </div>
                        </div>

                        <div className="flex items-center gap-2 shrink-0">
                          <code className="px-3 py-1.5 rounded-lg bg-slate-50 border border-slate-200 text-xs font-mono font-semibold text-[#0F172A] tracking-wider tabular-nums">
                            {activeWorkspace.inviteCode}
                          </code>
                          <button
                            type="button"
                            onClick={() => void handleCopyInvite()}
                            className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 whitespace-nowrap shrink-0 cursor-pointer"
                          >
                            {copiedInvite ? (
                              <Check className="w-3.5 h-3.5 text-emerald-600" />
                            ) : (
                              <Copy className="w-3.5 h-3.5" />
                            )}
                            <span>{copiedInvite ? 'Copied' : 'Copy'}</span>
                          </button>
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => void rotateInviteCode()}
                            className="px-3 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
                          >
                            Rotate
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                )}

                {/* Members & Active Crew */}
                <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
                  <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between">
                    <h3 className="text-xs font-semibold text-[#0F172A] uppercase tracking-wider">
                      Crew Members
                    </h3>
                    <span className="text-[11px] font-medium text-slate-500 tabular-nums">
                      {activeCrewCount} active · {members.length} total
                    </span>
                  </div>

                  <div className="divide-y divide-slate-100">
                    {members.map((member) => {
                      const isSelf = member.uid === user.uid;
                      const isActiveNow =
                        member.lastActiveAtMs !== null &&
                        nowMs - member.lastActiveAtMs <= ACTIVE_CREW_WINDOW_MS;
                      return (
                        <div
                          key={member.uid}
                          className="px-5 py-3 flex items-center justify-between gap-3"
                        >
                          <div className="flex items-center gap-3 min-w-0">
                            {member.photoURL ? (
                              <img
                                src={member.photoURL}
                                alt={member.displayName}
                                referrerPolicy="no-referrer"
                                className="w-8 h-8 rounded-full object-cover border border-slate-200 shrink-0"
                              />
                            ) : (
                              <div className="w-8 h-8 rounded-full bg-slate-100 text-slate-600 text-xs font-semibold flex items-center justify-center shrink-0">
                                {initials(member.displayName)}
                              </div>
                            )}
                            <div className="min-w-0">
                              <div className="text-sm font-medium text-[#0F172A] truncate">
                                {member.displayName}
                                {isSelf && (
                                  <span className="text-xs font-normal text-slate-400 ml-1.5">
                                    (You)
                                  </span>
                                )}
                              </div>
                              <div className="text-[11px] text-slate-500 tabular-nums">
                                {roleLabel(member.role)} ·{' '}
                                <span
                                  className={
                                    isActiveNow ? 'text-[#1E6055] font-medium' : 'text-slate-400'
                                  }
                                >
                                  {isActiveNow
                                    ? 'Active in room'
                                    : member.lastActiveAtMs
                                    ? `Seen ${formatRelativeTime(member.lastActiveAtMs)}`
                                    : 'Away'}
                                </span>
                              </div>
                            </div>
                          </div>

                          <div className="flex items-center gap-2 shrink-0">
                            {isOwner && !isSelf && member.role !== 'owner' ? (
                              <>
                                <select
                                  aria-label={`Role for ${member.displayName}`}
                                  value={member.role}
                                  disabled={isBusy}
                                  onChange={(e) =>
                                    void updateMemberRole(
                                      member.uid,
                                      e.target.value as 'editor' | 'viewer',
                                    )
                                  }
                                  className="px-2.5 py-1 rounded-md border border-slate-200 bg-white text-xs font-medium text-[#0F172A] focus:outline-none focus:border-[#1F6A5E] cursor-pointer"
                                >
                                  <option value="editor">Editor</option>
                                  <option value="viewer">Viewer</option>
                                </select>
                                <button
                                  type="button"
                                  disabled={isBusy}
                                  title={`Make ${member.displayName} the host`}
                                  onClick={() =>
                                    setPendingTransferMember({
                                      uid: member.uid,
                                      name: member.displayName,
                                    })
                                  }
                                  className="p-1.5 rounded-md border border-slate-200 text-slate-500 hover:text-amber-700 hover:border-amber-200 hover:bg-amber-50 transition-colors cursor-pointer disabled:opacity-50"
                                >
                                  <Crown className="w-3.5 h-3.5" />
                                </button>
                                <button
                                  type="button"
                                  disabled={isBusy}
                                  title={`Remove ${member.displayName}`}
                                  onClick={() => void removeMember(member.uid)}
                                  className="p-1.5 rounded-md border border-slate-200 text-slate-500 hover:text-rose-600 hover:border-rose-200 hover:bg-rose-50 transition-colors cursor-pointer disabled:opacity-50"
                                >
                                  <UserMinus className="w-3.5 h-3.5" />
                                </button>
                              </>
                            ) : (
                              <span className="text-xs font-medium text-slate-500">
                                {roleLabel(member.role)}
                              </span>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>

                  {/* Danger Footer */}
                  <div className="px-5 py-3 bg-slate-50/70 border-t border-slate-200 flex items-center justify-end gap-2">
                    {isOwner ? (
                      confirmDelete ? (
                        <>
                          <span className="text-xs text-rose-700 font-medium mr-1">
                            Delete this room for everyone?
                          </span>
                          <button
                            type="button"
                            onClick={() => setConfirmDelete(false)}
                            className="px-3 py-1.5 rounded-lg border border-slate-200 bg-white text-xs font-semibold text-slate-600 cursor-pointer"
                          >
                            Cancel
                          </button>
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => void deleteWorkspace(activeWorkspace.workspaceId)}
                            className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-xs font-semibold cursor-pointer disabled:opacity-50"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                            <span>Confirm Delete</span>
                          </button>
                        </>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setConfirmDelete(true)}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-rose-200 bg-white hover:bg-rose-50 text-xs font-semibold text-rose-600 whitespace-nowrap shrink-0 cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          <span>Delete Room</span>
                        </button>
                      )
                    ) : confirmLeave ? (
                      <>
                        <span className="text-xs text-slate-600 font-medium mr-1">
                          Leave this room?
                        </span>
                        <button
                          type="button"
                          onClick={() => setConfirmLeave(false)}
                          className="px-3 py-1.5 rounded-lg border border-slate-200 bg-white text-xs font-semibold text-slate-600 cursor-pointer"
                        >
                          Cancel
                        </button>
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => void leaveWorkspace(activeWorkspace.workspaceId)}
                          className="px-3 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-xs font-semibold cursor-pointer disabled:opacity-50"
                        >
                          Confirm Leave
                        </button>
                      </>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setConfirmLeave(true)}
                        className="px-3 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-rose-50 hover:text-rose-600 hover:border-rose-200 text-xs font-semibold text-slate-600 whitespace-nowrap shrink-0 cursor-pointer"
                      >
                        Leave Room
                      </button>
                    )}
                  </div>
                </div>
              </>
            )}
          </div>
        </div>
      </div>

      {/* Simple "Want to save your changes?" Popup */}
      {pendingSwitchRoomId && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="save-changes-dialog-title"
          className="fixed inset-0 z-[100] bg-slate-900/40 flex items-center justify-center p-4"
        >
          <div className="bg-white border border-slate-200 rounded-2xl w-full max-w-sm p-6 space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2
                  id="save-changes-dialog-title"
                  className="text-base font-bold text-[#0F172A]"
                >
                  Want to save your changes?
                </h2>
                <p className="text-xs text-slate-500 mt-1">
                  You have unsaved changes in{' '}
                  <span className="font-medium text-[#0F172A]">
                    {activeWorkspace?.name || 'your current room'}
                  </span>
                  .
                </p>
              </div>
              <button
                type="button"
                aria-label="Cancel switch"
                onClick={() => setPendingSwitchRoomId(null)}
                className="p-1 rounded text-slate-400 hover:text-[#0F172A] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => void handleConfirmSwitch(false)}
                className="px-4 py-2 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 cursor-pointer"
              >
                No
              </button>
              <button
                type="button"
                onClick={() => void handleConfirmSwitch(true)}
                className="px-5 py-2 rounded-lg bg-[#1F6A5E] hover:bg-[#19574D] text-white text-xs font-semibold cursor-pointer"
              >
                Yes
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Push Conflict Warning Modal */}
      {pushConflict && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="push-conflict-dialog-title"
          className="fixed inset-0 z-[100] bg-slate-900/40 flex items-center justify-center p-4"
        >
          <div className="bg-white border border-slate-200 rounded-2xl w-full max-w-md p-6 space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2
                  id="push-conflict-dialog-title"
                  className="text-base font-bold text-[#0F172A]"
                >
                  Someone updated this room
                </h2>
                <p className="text-xs text-slate-500 mt-1 leading-relaxed">
                  <span className="font-semibold text-[#0F172A]">
                    {pushConflict.updatedByName}
                  </span>{' '}
                  saved newer changes
                  {pushConflict.updatedAtMs
                    ? ` (${formatRelativeTime(pushConflict.updatedAtMs)})`
                    : ''}
                  . Do you want to pull theirs first or overwrite with yours?
                </p>
              </div>
              <button
                type="button"
                aria-label="Cancel push"
                onClick={() => void resolvePushConflict('cancel')}
                className="p-1 rounded text-slate-400 hover:text-[#0F172A] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="flex flex-wrap items-center justify-end gap-2 pt-2">
              <button
                type="button"
                disabled={isBusy}
                onClick={() => void resolvePushConflict('cancel')}
                className="px-3.5 py-2 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-600 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={isBusy}
                onClick={() => void resolvePushConflict('pull')}
                className="px-4 py-2 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-[#0F172A] cursor-pointer"
              >
                Pull Theirs
              </button>
              <button
                type="button"
                disabled={isBusy}
                onClick={() => void resolvePushConflict('overwrite')}
                className="px-4 py-2 rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-xs font-semibold cursor-pointer"
              >
                Overwrite
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Transfer Ownership Confirmation Modal */}
      {pendingTransferMember && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="transfer-host-dialog-title"
          className="fixed inset-0 z-[100] bg-slate-900/40 flex items-center justify-center p-4"
        >
          <div className="bg-white border border-slate-200 rounded-2xl w-full max-w-sm p-6 space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2
                  id="transfer-host-dialog-title"
                  className="text-base font-bold text-[#0F172A]"
                >
                  Transfer host role?
                </h2>
                <p className="text-xs text-slate-500 mt-1 leading-relaxed">
                  Make{' '}
                  <span className="font-semibold text-[#0F172A]">
                    {pendingTransferMember.name}
                  </span>{' '}
                  the new host of this room. You will stay in the room as an Editor and can leave
                  anytime.
                </p>
              </div>
              <button
                type="button"
                aria-label="Cancel transfer"
                onClick={() => setPendingTransferMember(null)}
                className="p-1 rounded text-slate-400 hover:text-[#0F172A] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setPendingTransferMember(null)}
                className="px-4 py-2 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={isBusy}
                onClick={() => {
                  const targetUid = pendingTransferMember.uid;
                  setPendingTransferMember(null);
                  void transferOwnership(targetUid);
                }}
                className="px-4 py-2 rounded-lg bg-[#1F6A5E] hover:bg-[#19574D] text-white text-xs font-semibold cursor-pointer disabled:opacity-50"
              >
                Make Host
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Account Settings Modal */}
      {accountOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="account-settings-title"
          className="fixed inset-0 z-[100] bg-slate-900/40 flex items-center justify-center p-4"
        >
          <div className="bg-white border border-slate-200 rounded-2xl w-full max-w-md p-6 space-y-5">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2 id="account-settings-title" className="text-base font-bold text-[#0F172A]">
                  Account Settings
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">{user.email}</p>
              </div>
              <button
                type="button"
                aria-label="Close account settings"
                onClick={() => setAccountOpen(false)}
                className="p-1 rounded text-slate-400 hover:text-[#0F172A] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={(e) => void handleSaveAccountName(e)} className="space-y-2.5">
              <label className="block text-[11px] font-semibold text-slate-600">
                Display Name
              </label>
              <div className="flex gap-2">
                <input
                  type="text"
                  value={accountNameInput}
                  onChange={(e) => setAccountNameInput(e.target.value)}
                  maxLength={80}
                  required
                  className="flex-1 min-w-0 px-3 py-2 rounded-lg border border-slate-200 text-xs text-[#0F172A] focus:outline-none focus:border-[#1F6A5E]"
                />
                <button
                  type="submit"
                  disabled={isBusy || !accountNameInput.trim()}
                  className="px-4 py-2 rounded-lg bg-[#1F6A5E] hover:bg-[#19574D] text-white text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
                >
                  Save
                </button>
              </div>
            </form>

            {hasPasswordProvider && (
              <form
                onSubmit={(e) => void handleSaveAccountPassword(e)}
                className="pt-4 border-t border-slate-200 space-y-2.5"
              >
                <div className="text-xs font-semibold text-[#0F172A]">Change Password</div>
                <input
                  type="password"
                  value={currentPwdInput}
                  onChange={(e) => setCurrentPwdInput(e.target.value)}
                  placeholder="Current password"
                  required
                  className="w-full px-3 py-2 rounded-lg border border-slate-200 text-xs text-[#0F172A] focus:outline-none focus:border-[#1F6A5E]"
                />
                <input
                  type="password"
                  value={newPwdInput}
                  onChange={(e) => setNewPwdInput(e.target.value)}
                  placeholder="New password (at least 6 characters)"
                  required
                  minLength={6}
                  className="w-full px-3 py-2 rounded-lg border border-slate-200 text-xs text-[#0F172A] focus:outline-none focus:border-[#1F6A5E]"
                />
                <input
                  type="password"
                  value={confirmNewPwdInput}
                  onChange={(e) => setConfirmNewPwdInput(e.target.value)}
                  placeholder="Confirm new password"
                  required
                  minLength={6}
                  className="w-full px-3 py-2 rounded-lg border border-slate-200 text-xs text-[#0F172A] focus:outline-none focus:border-[#1F6A5E]"
                />
                {accountLocalError && (
                  <p className="text-[11px] font-medium text-rose-600">{accountLocalError}</p>
                )}
                <button
                  type="submit"
                  disabled={isBusy}
                  className="w-full px-4 py-2 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-[#0F172A] cursor-pointer disabled:opacity-50"
                >
                  Update Password
                </button>
              </form>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
