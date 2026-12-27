import React, { useEffect, useState } from 'react';
import {
  Check,
  Cloud,
  CloudDownload,
  CloudUpload,
  Copy,
  KeyRound,
  Loader2,
  LogOut,
  Pencil,
  Plus,
  RefreshCw,
  Trash2,
  UserMinus,
  Users,
  X,
} from 'lucide-react';
import { useTeamWorkspace } from '../../context/TeamWorkspaceContext';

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
    isSigningIn,
    isBusy,
    feedback,
    clearFeedback,
    workspaces,
    activeWorkspaceId,
    activeWorkspace,
    activeRole,
    members,
    cloudState,
    autoSyncEnabled,
    setAutoSyncEnabled,
    lastSyncedAtMs,
    signInWithGoogle,
    signOutWorkspace,
    refreshWorkspaces,
    selectWorkspace,
    createWorkspace,
    joinWorkspaceByInviteCode,
    updateWorkspaceMeta,
    rotateInviteCode,
    updateMemberRole,
    removeMember,
    leaveWorkspace,
    deleteWorkspace,
    pushLocalStateToCloud,
    pullCloudStateToLocal,
  } = useTeamWorkspace();

  const [showCreateForm, setShowCreateForm] = useState(false);
  const [newName, setNewName] = useState('');
  const [newDesc, setNewDesc] = useState('');
  const [joinCode, setJoinCode] = useState('');
  const [copiedInvite, setCopiedInvite] = useState(false);
  const [editingMeta, setEditingMeta] = useState(false);
  const [editName, setEditName] = useState('');
  const [editDesc, setEditDesc] = useState('');
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [confirmLeave, setConfirmLeave] = useState(false);

  useEffect(() => {
    setConfirmDelete(false);
    setConfirmLeave(false);
    setEditingMeta(false);
  }, [activeWorkspaceId]);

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

  const handleSaveMeta = async (e: React.FormEvent) => {
    e.preventDefault();
    const ok = await updateWorkspaceMeta({ name: editName, description: editDesc });
    if (ok) setEditingMeta(false);
  };

  // Signed-out view matching the calm, centered Team Workspace landing design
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

          <div className="bg-white border border-slate-200 rounded-2xl px-6 sm:px-12 py-16 flex flex-col items-center text-center">
            <div className="w-16 h-16 rounded-2xl bg-[#E8F1EF] border border-[#D4E6E2] flex items-center justify-center mb-6">
              <Users className="w-7 h-7 text-[#1E6055]" strokeWidth={1.85} />
            </div>

            <h2 className="text-[22px] font-bold tracking-tight text-[#0F172A]">
              Let the team use the same workstation
            </h2>
            <p className="text-sm text-slate-500 mt-3 max-w-md leading-relaxed">
              Create or join team spaces after sign-in to share match setup, HUD canvas settings,
              and broadcast materials.
            </p>

            <button
              type="button"
              data-testid="workspace-login-btn"
              disabled={!authReady || isSigningIn || !isCloudConfigured}
              onClick={() => void signInWithGoogle()}
              className="mt-8 inline-flex items-center justify-center gap-2 px-6 py-2.5 rounded-lg bg-[#1F6A5E] hover:bg-[#19574D] text-white text-sm font-semibold whitespace-nowrap shrink-0 transition-colors cursor-pointer disabled:opacity-60"
            >
              {isSigningIn || !authReady ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Cloud className="w-4 h-4" />
              )}
              <span>
                {!isCloudConfigured
                  ? 'Cloud Sync Unavailable'
                  : isSigningIn
                  ? 'Signing in...'
                  : 'Login Cloud Sync'}
              </span>
            </button>

            {!isCloudConfigured && (
              <div className="mt-3 text-xs text-slate-500 max-w-md space-y-1">
                <p>
                  Cloud Sync is not configured in this build. Local production works normally without login.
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
                className={`mt-4 text-xs font-medium px-3 py-1.5 rounded-md border max-w-md ${
                  feedback.kind === 'err'
                    ? 'bg-rose-50 border-rose-200 text-rose-700'
                    : 'bg-slate-50 border-slate-200 text-slate-700'
                }`}
              >
                {feedback.text}
              </div>
            )}

            <div className="w-full border-t border-slate-200/90 mt-14 pt-8 grid grid-cols-1 md:grid-cols-3 gap-6">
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

  const isOwner = activeRole === 'owner';
  const canEdit = activeRole === 'owner' || activeRole === 'editor';
  const userLabel = user.displayName || user.email?.split('@')[0] || 'Producer';

  return (
    <div className="min-h-screen bg-[#FAFAFA] text-[#0F172A] px-6 py-8 lg:px-10">
      <div className="max-w-[1200px] mx-auto space-y-6">
        {/* Header */}
        <div className="flex flex-col sm:flex-row sm:items-end sm:justify-between gap-4">
          <div>
            <div className="text-xs font-medium text-slate-500">Workspace</div>
            <h1 className="text-[28px] font-bold tracking-tight text-[#0F172A] mt-0.5 leading-tight">
              Team Workspace
            </h1>
            <p className="text-sm text-slate-500 mt-1">
              Share match configuration, rosters, branding, and HUD settings across your production crew.
            </p>
          </div>

          <div className="flex items-center gap-3 self-start sm:self-auto">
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
                <div className="text-[11px] text-slate-500">Cloud Sync</div>
              </div>
            </div>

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
              <span>Create Workspace</span>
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
              placeholder="Enter invite code (e.g. SX-...)"
              aria-label="Workspace invite code"
              className="w-56 sm:w-64 px-3 py-2 rounded-lg border border-slate-200 bg-slate-50 focus:bg-white text-xs text-[#0F172A] placeholder:text-slate-400 focus:outline-none focus:border-[#1F6A5E]"
            />
            <button
              type="submit"
              data-testid="workspace-join-btn"
              disabled={isBusy || !joinCode.trim()}
              className="px-4 py-2 rounded-lg bg-[#0F172A] hover:bg-slate-800 text-white text-xs font-semibold whitespace-nowrap shrink-0 transition-colors cursor-pointer disabled:opacity-50"
            >
              Join Space
            </button>
          </form>
        </div>

        {/* Inline Create Workspace Panel */}
        {showCreateForm && (
          <form
            onSubmit={(e) => void handleCreateSubmit(e)}
            className="bg-white border border-slate-200 rounded-xl p-5 grid grid-cols-1 md:grid-cols-12 gap-3 items-end"
          >
            <div className="md:col-span-4">
              <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                Workspace Name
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
          {/* Workspaces List */}
          <div className="lg:col-span-4 bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="px-4 py-3 border-b border-slate-200 flex items-center justify-between">
              <h2 className="text-xs font-semibold text-[#0F172A] uppercase tracking-wider">
                Your Spaces
              </h2>
              <span className="text-[11px] font-medium text-slate-500 tabular-nums">
                {workspaces.length}
              </span>
            </div>

            {workspaces.length === 0 ? (
              <div className="px-5 py-10 text-center">
                <p className="text-sm font-medium text-slate-700">No workspaces yet</p>
                <p className="text-xs text-slate-500 mt-1">
                  Create a space for your tournament or enter a teammate&apos;s invite code.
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
                      onClick={() => void selectWorkspace(ws.workspaceId)}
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
                          {roleLabel(ws.role)}
                        </span>
                      </div>
                      <div className="text-[11px] text-slate-500 mt-1 truncate">
                        {ws.ownerDisplayName} · {ws.workspaceId}
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {/* Active Workspace Detail */}
          <div className="lg:col-span-8 space-y-5">
            {!activeWorkspace ? (
              <div className="bg-white border border-slate-200 rounded-xl px-6 py-14 text-center">
                <Users className="w-7 h-7 text-slate-300 mx-auto mb-3" />
                <h2 className="text-base font-semibold text-[#0F172A]">Select a workspace</h2>
                <p className="text-xs text-slate-500 mt-1">
                  Choose a space on the left to sync configurations and manage crew access.
                </p>
              </div>
            ) : (
              <>
                {/* Workspace Overview & Sync Controls */}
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
                              aria-label="Edit workspace name"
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
                          {roleLabel(activeRole)} · Owner {activeWorkspace.ownerDisplayName} ·{' '}
                          {activeWorkspace.workspaceId}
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
                          placeholder="Workspace notes"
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

                    {/* Auto-Sync Toggle */}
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
                      <div className="text-xs font-semibold text-[#0F172A]">Shared Broadcast State</div>
                      {cloudState ? (
                        <div className="text-xs text-slate-500 mt-1 tabular-nums">
                          {cloudState.teamCount} teams · {cloudState.playerCount} players ·{' '}
                          {cloudState.fixtureCount} fixtures · Scene {cloudState.activeScene} ·{' '}
                          Updated by {cloudState.updatedByName}{' '}
                          {formatRelativeTime(cloudState.updatedAtMs)}
                        </div>
                      ) : (
                        <div className="text-xs text-slate-400 mt-1">
                          No cloud snapshot pushed yet. Push your local StageX setup to share it.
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
                            ? 'Upload local tournament, rosters, match config, and branding to this workspace'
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
                  <p className="text-[11px] text-slate-400">
                    Syncs tournament setup, teams, players, fixtures, match config, theme colors,
                    remote asset URLs, overlay flags, and scene settings. Inline base64 uploads and
                    local audio hardware settings remain device-local.
                  </p>
                </div>

                {/* Invite Code (Owner) */}
                {isOwner && activeWorkspace.inviteCode && (
                  <div className="bg-white border border-slate-200 rounded-xl p-5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
                    <div className="flex items-start gap-3">
                      <KeyRound className="w-4 h-4 text-[#1E6055] mt-0.5 shrink-0" />
                      <div>
                        <div className="text-xs font-semibold text-[#0F172A]">Team Invite Code</div>
                        <p className="text-xs text-slate-500 mt-0.5">
                          Share this code with trusted crew members. New members join as Editor.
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
                        {copiedInvite ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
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

                {/* Members */}
                <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
                  <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between">
                    <h3 className="text-xs font-semibold text-[#0F172A] uppercase tracking-wider">
                      Members
                    </h3>
                    <span className="text-[11px] font-medium text-slate-500 tabular-nums">
                      {members.length}
                    </span>
                  </div>

                  <div className="divide-y divide-slate-100">
                    {members.map((member) => {
                      const isSelf = member.uid === user.uid;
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
                                {roleLabel(member.role)} · Joined{' '}
                                {formatRelativeTime(member.createdAtMs)}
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
                            Delete this workspace for everyone?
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
                          <span>Delete Workspace</span>
                        </button>
                      )
                    ) : confirmLeave ? (
                      <>
                        <span className="text-xs text-slate-600 font-medium mr-1">
                          Leave this workspace?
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
                        Leave Workspace
                      </button>
                    )}
                  </div>
                </div>
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
