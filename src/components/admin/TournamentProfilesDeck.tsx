import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowRightLeft,
  Check,
  Copy,
  Download,
  FilePlus2,
  FolderKanban,
  Layers,
  Loader2,
  Pencil,
  Plus,
  Trash2,
  Upload,
  Users,
  X,
} from 'lucide-react';
import { useTranslation } from '../../context/LanguageContext';
import { useStageX } from '../../context/StageXContext';
import type { TournamentProfileMode, TournamentProfileSummary } from '../../types/stagex';
import { TOURNAMENT_FORMAT_LABELS } from '../../utils/defaultData';
import { bundleSnapshotUploadedFilesInBrowser } from '../../utils/mediaUpload';

const STARTER_MODE_OPTIONS: ReadonlyArray<{
  id: TournamentProfileMode;
  label: string;
  description: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  {
    id: 'blank',
    label: 'Blank Event',
    description: 'Clean tournament slate with empty teams, players, groups, and fixtures.',
    icon: FilePlus2,
  },
  {
    id: 'directory_only',
    label: 'Keep Teams & Players',
    description: 'Reuse your current teams, rosters, and branding with fresh groups and fixtures.',
    icon: Users,
  },
  {
    id: 'clone_current',
    label: 'Clone Current Event',
    description: 'Duplicate everything from the active tournament as a starting point.',
    icon: Copy,
  },
];

function formatProfileTimestamp(iso: string): string {
  const ts = Date.parse(iso);
  if (!Number.isFinite(ts)) return 'Just now';
  try {
    return new Intl.DateTimeFormat(undefined, {
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    }).format(new Date(ts));
  } catch {
    return new Date(ts).toLocaleString();
  }
}

function getProfileMonogram(name: string): string {
  const words = name
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (words.length === 0) return 'TP';
  if (words.length === 1) return words[0].slice(0, 2).toUpperCase();
  return `${words[0][0] ?? ''}${words[1][0] ?? ''}`.toUpperCase();
}

export function TournamentProfilesDeck() {
  const {
    tournamentProfiles,
    activeProfileId,
    isProfileActionBusy,
    refreshTournamentProfiles,
    createTournamentProfile,
    switchTournamentProfile,
    renameTournamentProfile,
    duplicateTournamentProfile,
    deleteTournamentProfile,
    exportTournamentProfileJson,
    importTournamentProfileJson,
  } = useStageX();
  const { t } = useTranslation();

  const [isCreating, setIsCreating] = useState(false);
  const [newName, setNewName] = useState('');
  const [newDescription, setNewDescription] = useState('');
  const [newMode, setNewMode] = useState<TournamentProfileMode>('blank');
  const [activateOnCreate, setActivateOnCreate] = useState(true);

  const [editingProfileId, setEditingProfileId] = useState<string | null>(null);
  const [editName, setEditName] = useState('');
  const [editDescription, setEditDescription] = useState('');

  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [busyProfileId, setBusyProfileId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);

  const importFileRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    void refreshTournamentProfiles();
  }, [refreshTournamentProfiles]);

  useEffect(() => {
    if (!feedback) return;
    const id = window.setTimeout(() => setFeedback(null), 4000);
    return () => window.clearTimeout(id);
  }, [feedback]);

  const activeProfile =
    tournamentProfiles.find((p) => p.id === activeProfileId) ?? tournamentProfiles[0] ?? null;

  const handleCreateProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanName = newName.trim();
    if (!cleanName) {
      setFeedback({ kind: 'err', text: 'Enter a profile name before creating.' });
      return;
    }
    const res = await createTournamentProfile({
      name: cleanName,
      description: newDescription.trim(),
      mode: newMode,
      activate: activateOnCreate,
    });
    if (res.ok) {
      setNewName('');
      setNewDescription('');
      setNewMode('blank');
      setIsCreating(false);
      setFeedback({
        kind: 'ok',
        text: activateOnCreate
          ? `Created and switched to "${res.profile?.name ?? cleanName}"`
          : `Created profile "${res.profile?.name ?? cleanName}"`,
      });
    } else {
      setFeedback({ kind: 'err', text: res.error || 'Failed to create tournament profile' });
    }
  };

  const handleSwitchProfile = async (profile: TournamentProfileSummary) => {
    if (profile.id === activeProfileId || isProfileActionBusy) return;
    setBusyProfileId(profile.id);
    try {
      const res = await switchTournamentProfile(profile.id);
      if (res.ok) {
        setFeedback({ kind: 'ok', text: `Switched workspace to "${profile.name}"` });
      } else {
        setFeedback({ kind: 'err', text: res.error || 'Failed to switch tournament profile' });
      }
    } finally {
      setBusyProfileId(null);
    }
  };

  const startEditing = (profile: TournamentProfileSummary) => {
    setEditingProfileId(profile.id);
    setEditName(profile.name);
    setEditDescription(profile.description);
    setConfirmDeleteId(null);
  };

  const handleSaveRename = async (e: React.FormEvent, profileId: string) => {
    e.preventDefault();
    const cleanName = editName.trim();
    if (!cleanName) {
      setFeedback({ kind: 'err', text: 'Profile name cannot be empty.' });
      return;
    }
    setBusyProfileId(profileId);
    try {
      const res = await renameTournamentProfile(profileId, cleanName, editDescription.trim());
      if (res.ok) {
        setEditingProfileId(null);
        setFeedback({ kind: 'ok', text: `Updated profile "${cleanName}"` });
      } else {
        setFeedback({ kind: 'err', text: res.error || 'Failed to update profile' });
      }
    } finally {
      setBusyProfileId(null);
    }
  };

  const handleDuplicate = async (profile: TournamentProfileSummary) => {
    if (isProfileActionBusy) return;
    setBusyProfileId(profile.id);
    try {
      const res = await duplicateTournamentProfile(profile.id);
      if (res.ok) {
        setFeedback({
          kind: 'ok',
          text: `Duplicated as "${res.profile?.name ?? `${profile.name} (Copy)`}"`,
        });
      } else {
        setFeedback({ kind: 'err', text: res.error || 'Failed to duplicate profile' });
      }
    } finally {
      setBusyProfileId(null);
    }
  };

  const handleExport = async (profile: TournamentProfileSummary) => {
    setBusyProfileId(profile.id);
    try {
      const res = await exportTournamentProfileJson(profile.id);
      if (!res.ok || !res.snapshot) {
        setFeedback({ kind: 'err', text: res.error || 'Failed to export profile' });
        return;
      }
      const hasServerBundle =
        res.snapshot.bundledFiles && Object.keys(res.snapshot.bundledFiles).length > 0;
      const finalExport = hasServerBundle
        ? {
            snapshot: res.snapshot,
            bundledCount:
              typeof res.bundledFileCount === 'number'
                ? res.bundledFileCount
                : Object.keys(res.snapshot.bundledFiles ?? {}).length,
          }
        : await (async () => {
            const bundled = await bundleSnapshotUploadedFilesInBrowser(res.snapshot!);
            return {
              snapshot: bundled.snapshot,
              bundledCount: bundled.bundledFileCount,
            };
          })();
      const blob = new Blob([JSON.stringify(finalExport.snapshot, null, 2)], {
        type: 'application/json',
      });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      const slug = (res.profileName || profile.name || 'stagex-profile')
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-|-$/g, '');
      a.href = url;
      a.download = `${slug || 'stagex-profile'}.json`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
      const filesText =
        finalExport.bundledCount > 0
          ? ` with ${finalExport.bundledCount} uploaded file${finalExport.bundledCount === 1 ? '' : 's'}`
          : '';
      setFeedback({
        kind: 'ok',
        text: `Exported "${profile.name}" (.json, themes & settings${filesText})`,
      });
    } finally {
      setBusyProfileId(null);
    }
  };

  const handleDelete = async (profile: TournamentProfileSummary) => {
    if (isProfileActionBusy) return;
    setBusyProfileId(profile.id);
    try {
      const res = await deleteTournamentProfile(profile.id);
      if (res.ok) {
        setConfirmDeleteId(null);
        setFeedback({ kind: 'ok', text: `Deleted profile "${profile.name}"` });
      } else {
        setFeedback({ kind: 'err', text: res.error || 'Failed to delete profile' });
      }
    } finally {
      setBusyProfileId(null);
    }
  };

  const handleImportFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const text = await file.text();
      const baseName = file.name.replace(/\.json$/i, '').replace(/[-_]+/g, ' ').trim();
      const res = await importTournamentProfileJson(text, baseName || undefined, true);
      if (res.ok) {
        const restoredSuffix =
          res.restoredFilesCount && res.restoredFilesCount > 0
            ? ` + ${res.restoredFilesCount} uploaded file${res.restoredFilesCount === 1 ? '' : 's'}`
            : '';
        setFeedback({
          kind: 'ok',
          text: `Imported and activated "${res.profile?.name ?? 'Tournament Profile'}"${restoredSuffix}`,
        });
      } else {
        setFeedback({ kind: 'err', text: res.error || 'Invalid StageX JSON file' });
      }
    } catch (err) {
      setFeedback({
        kind: 'err',
        text: err instanceof Error ? err.message : 'Failed to read JSON file',
      });
    }
  };

  return (
    <div data-testid="tournament-deck-profiles" className="space-y-5">
      {/* Top Action & Summary Strip */}
      <section className="bg-white shadow-sm border border-slate-200 rounded-xl p-5 flex flex-wrap items-center justify-between gap-4">
        <div className="space-y-1 min-w-0">
          <div className="flex items-center gap-2">
            <FolderKanban className="w-4 h-4 text-[#D97706] shrink-0" />
            <h2 className="text-base font-semibold text-[#0F172A]">{t('profilesTitle')}</h2>
            <span className="font-mono-tabular tabular-nums text-xs text-slate-400">
              {t('profilesSavedCount', { count: tournamentProfiles.length })}
            </span>
          </div>
          <p className="text-xs text-[#475569]">
            {t('profilesDesc')}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <input
            ref={importFileRef}
            type="file"
            accept="application/json,.json"
            onChange={handleImportFile}
            className="hidden"
            data-testid="profile-import-input"
          />
          <button
            type="button"
            data-testid="profile-import-btn"
            disabled={isProfileActionBusy}
            onClick={() => importFileRef.current?.click()}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-xs font-semibold text-[#0F172A] transition-colors disabled:opacity-50 cursor-pointer"
          >
            <Upload className="w-3.5 h-3.5 text-slate-500" />
            <span>{t('profilesImportBtn')}</span>
          </button>

          <button
            type="button"
            data-testid="profile-new-toggle-btn"
            onClick={() => setIsCreating((prev) => !prev)}
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-[#0F172A] hover:bg-slate-800 text-xs font-semibold text-white transition-colors cursor-pointer"
          >
            {isCreating ? <X className="w-3.5 h-3.5" /> : <Plus className="w-3.5 h-3.5" />}
            <span>{isCreating ? t('btnClose') : t('profilesCreateBtn')}</span>
          </button>
        </div>
      </section>

      {feedback && (
        <div
          role="status"
          aria-live="polite"
          data-testid="profiles-feedback-banner"
          className={`px-4 py-2.5 rounded-xl border text-xs font-semibold flex items-center justify-between gap-3 ${
            feedback.kind === 'ok'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
              : 'bg-rose-50 border-rose-200 text-rose-800'
          }`}
        >
          <span>{feedback.text}</span>
          <button
            type="button"
            onClick={() => setFeedback(null)}
            aria-label="Dismiss notification"
            className="p-0.5 rounded hover:bg-black/5 cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Collapsible New Profile Form */}
      {isCreating && (
        <form
          onSubmit={handleCreateProfile}
          data-testid="create-profile-form"
          className="bg-white shadow-sm border border-slate-200 rounded-xl p-6 space-y-5"
        >
          <div className="flex items-center justify-between gap-3 border-b border-slate-100 pb-3">
            <div className="flex items-center gap-2">
              <Layers className="w-4 h-4 text-[#D97706]" />
              <h3 className="text-sm font-semibold text-[#0F172A]">{t('profilesCreateTitle')}</h3>
            </div>
            {activeProfile && (
              <span className="text-[11px] text-slate-500">
                Current workspace: <strong className="text-[#0F172A]">{activeProfile.name}</strong>
              </span>
            )}
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label
                htmlFor="new-profile-name"
                className="block text-xs font-medium text-[#475569] mb-1"
              >
                Profile Name
              </label>
              <input
                id="new-profile-name"
                data-testid="new-profile-name-input"
                type="text"
                maxLength={80}
                required
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                placeholder="e.g. IEM Cologne 2026"
                className="w-full px-3 py-2 rounded-lg border border-slate-300 bg-white text-sm text-[#0F172A] placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#D97706]/30 focus:border-[#D97706]"
              />
            </div>

            <div>
              <label
                htmlFor="new-profile-desc"
                className="block text-xs font-medium text-[#475569] mb-1"
              >
                Season / Note (Optional)
              </label>
              <input
                id="new-profile-desc"
                data-testid="new-profile-desc-input"
                type="text"
                maxLength={160}
                value={newDescription}
                onChange={(e) => setNewDescription(e.target.value)}
                placeholder="e.g. Summer LAN · LANXESS Arena"
                className="w-full px-3 py-2 rounded-lg border border-slate-300 bg-white text-sm text-[#0F172A] placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#D97706]/30 focus:border-[#D97706]"
              />
            </div>
          </div>

          <div className="space-y-2">
            <span className="block text-xs font-medium text-[#475569]">{t('profilesStarterData')}</span>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              {STARTER_MODE_OPTIONS.map((opt) => {
                const Icon = opt.icon;
                const selected = newMode === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    data-testid={`profile-mode-${opt.id}`}
                    onClick={() => setNewMode(opt.id)}
                    className={`text-left p-3.5 rounded-lg border transition-colors cursor-pointer ${
                      selected
                        ? 'border-[#0F172A] bg-slate-50 ring-1 ring-[#0F172A]/10'
                        : 'border-slate-200 hover:border-slate-300 bg-white'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2 mb-1">
                      <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#0F172A]">
                        <Icon className="w-3.5 h-3.5 text-[#D97706]" />
                        {opt.label}
                      </span>
                      {selected && <Check className="w-3.5 h-3.5 text-[#0F172A]" />}
                    </div>
                    <p className="text-[11px] leading-relaxed text-[#475569]">{opt.description}</p>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-4 pt-2 border-t border-slate-100">
            <label className="inline-flex items-center gap-2 text-xs font-medium text-[#0F172A] cursor-pointer select-none">
              <input
                type="checkbox"
                checked={activateOnCreate}
                onChange={(e) => setActivateOnCreate(e.target.checked)}
                className="rounded border-slate-300 text-[#0F172A] focus:ring-[#D97706]"
              />
              <span>{t('profilesSwitchNow')}</span>
            </label>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setIsCreating(false)}
                className="px-3.5 py-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-xs font-semibold text-[#475569] transition-colors cursor-pointer"
              >
                {t('btnCancel')}
              </button>
              <button
                type="submit"
                data-testid="create-profile-submit-btn"
                disabled={isProfileActionBusy || !newName.trim()}
                className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-lg bg-[#D97706] hover:bg-[#B45309] disabled:opacity-50 text-xs font-bold text-white transition-colors cursor-pointer"
              >
                {isProfileActionBusy ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Plus className="w-3.5 h-3.5" />
                )}
                <span>{t('profilesCreateBtn')}</span>
              </button>
            </div>
          </div>
        </form>
      )}

      {/* Profiles Grid */}
      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
        {tournamentProfiles.map((profile) => {
          const isActive = profile.id === activeProfileId;
          const isEditing = editingProfileId === profile.id;
          const isConfirmingDelete = confirmDeleteId === profile.id;
          const isCardBusy = busyProfileId === profile.id;
          const canDelete = !isActive && tournamentProfiles.length > 1;
          const formatLabel = TOURNAMENT_FORMAT_LABELS[profile.format] ?? profile.format;
          const subtitle = [profile.description, profile.season, profile.location]
            .map((s) => s?.trim())
            .filter(Boolean)
            .filter((val, idx, arr) => arr.indexOf(val) === idx)
            .join(' · ');

          return (
            <article
              key={profile.id}
              data-testid={`profile-card-${profile.id}`}
              data-active={String(isActive)}
              className={`bg-white rounded-xl border shadow-sm flex flex-col justify-between transition-colors ${
                isActive
                  ? 'border-[#0F172A] ring-1 ring-[#0F172A]/10'
                  : 'border-slate-200 hover:border-slate-300'
              }`}
            >
              <div className="p-5 space-y-4">
                {/* Card Header */}
                <div className="flex items-start gap-3">
                  <div className="w-11 h-11 rounded-lg bg-slate-900 border border-slate-800 shrink-0 flex items-center justify-center overflow-hidden">
                    {profile.logoUrl ? (
                      <img
                        src={profile.logoUrl}
                        alt=""
                        className="w-full h-full object-contain p-1.5"
                      />
                    ) : (
                      <span className="font-display text-sm font-bold tracking-wider text-amber-400">
                        {getProfileMonogram(profile.name)}
                      </span>
                    )}
                  </div>

                  <div className="min-w-0 flex-1">
                    {isEditing ? (
                      <form
                        onSubmit={(e) => void handleSaveRename(e, profile.id)}
                        className="space-y-2"
                      >
                        <input
                          type="text"
                          value={editName}
                          maxLength={80}
                          required
                          autoFocus
                          onChange={(e) => setEditName(e.target.value)}
                          data-testid={`profile-edit-name-${profile.id}`}
                          className="w-full px-2.5 py-1 rounded-md border border-slate-300 text-sm font-semibold text-[#0F172A] focus:outline-none focus:border-[#0F172A]"
                        />
                        <input
                          type="text"
                          value={editDescription}
                          maxLength={160}
                          onChange={(e) => setEditDescription(e.target.value)}
                          placeholder="Season or note"
                          className="w-full px-2.5 py-1 rounded-md border border-slate-300 text-xs text-[#475569] focus:outline-none focus:border-[#0F172A]"
                        />
                        <div className="flex items-center gap-1.5 pt-0.5">
                          <button
                            type="submit"
                            disabled={isCardBusy}
                            className="px-2.5 py-1 rounded-md bg-[#0F172A] hover:bg-slate-800 text-[11px] font-semibold text-white cursor-pointer"
                          >
                            {t('btnSave')}
                          </button>
                          <button
                            type="button"
                            onClick={() => setEditingProfileId(null)}
                            className="px-2.5 py-1 rounded-md bg-slate-100 hover:bg-slate-200 text-[11px] font-medium text-[#475569] cursor-pointer"
                          >
                            {t('btnCancel')}
                          </button>
                        </div>
                      </form>
                    ) : (
                      <>
                        <div className="flex items-center justify-between gap-2">
                          <h3 className="text-sm font-bold text-[#0F172A] truncate">
                            {profile.name}
                          </h3>
                          {isActive && (
                            <span className="inline-flex items-center gap-1 text-[10px] font-bold uppercase tracking-wider text-emerald-700 shrink-0">
                              <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
                              Active
                            </span>
                          )}
                        </div>
                        <p className="text-xs text-[#475569] truncate mt-0.5">
                          {subtitle || formatLabel}
                        </p>
                        <div className="flex items-center gap-2 mt-1 text-[11px] text-slate-400">
                          <span className="truncate">{formatLabel}</span>
                          <span>·</span>
                          <span className="font-mono-tabular tabular-nums whitespace-nowrap">
                            {formatProfileTimestamp(profile.updatedAt)}
                          </span>
                        </div>
                      </>
                    )}
                  </div>
                </div>

                {/* Tabular Counts Strip */}
                <div className="grid grid-cols-4 gap-2 pt-3 border-t border-slate-100">
                  <div>
                    <div className="text-[10px] uppercase tracking-wider font-semibold text-slate-400">
                      Teams
                    </div>
                    <div className="font-mono-tabular tabular-nums text-sm font-bold text-[#0F172A]">
                      {profile.teamCount}
                    </div>
                  </div>
                  <div>
                    <div className="text-[10px] uppercase tracking-wider font-semibold text-slate-400">
                      Players
                    </div>
                    <div className="font-mono-tabular tabular-nums text-sm font-bold text-[#0F172A]">
                      {profile.playerCount}
                    </div>
                  </div>
                  <div>
                    <div className="text-[10px] uppercase tracking-wider font-semibold text-slate-400">
                      Groups
                    </div>
                    <div className="font-mono-tabular tabular-nums text-sm font-bold text-[#0F172A]">
                      {profile.groupCount}
                    </div>
                  </div>
                  <div>
                    <div className="text-[10px] uppercase tracking-wider font-semibold text-slate-400">
                      Fixtures
                    </div>
                    <div className="font-mono-tabular tabular-nums text-sm font-bold text-[#0F172A]">
                      {profile.fixtureCount}
                    </div>
                  </div>
                </div>
              </div>

              {/* Card Footer Actions */}
              <div className="px-4 py-3 bg-slate-50/80 border-t border-slate-100 rounded-b-xl flex items-center justify-between gap-2">
                {isConfirmingDelete ? (
                  <div className="w-full flex items-center justify-between gap-2">
                    <span className="text-[11px] font-semibold text-rose-700 truncate">
                      Delete permanently?
                    </span>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        data-testid={`profile-confirm-delete-${profile.id}`}
                        disabled={isCardBusy}
                        onClick={() => void handleDelete(profile)}
                        className="px-2.5 py-1 rounded-md bg-rose-600 hover:bg-rose-700 text-[11px] font-semibold text-white cursor-pointer"
                      >
                        {isCardBusy ? '...' : t('btnDelete')}
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteId(null)}
                        className="px-2.5 py-1 rounded-md bg-white border border-slate-300 hover:bg-slate-100 text-[11px] font-medium text-[#475569] cursor-pointer"
                      >
                        {t('btnCancel')}
                      </button>
                    </div>
                  </div>
                ) : (
                  <>
                    {isActive ? (
                      <span className="text-xs font-semibold text-slate-500">
                        Loaded in HUD &amp; Admin
                      </span>
                    ) : (
                      <button
                        type="button"
                        data-testid={`profile-switch-btn-${profile.id}`}
                        disabled={isProfileActionBusy}
                        onClick={() => void handleSwitchProfile(profile)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#0F172A] hover:bg-slate-800 disabled:opacity-50 text-xs font-semibold text-white transition-colors cursor-pointer"
                      >
                        {isCardBusy ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <ArrowRightLeft className="w-3.5 h-3.5" />
                        )}
                        <span>{t('profilesSwitchBtn')}</span>
                      </button>
                    )}

                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        data-testid={`profile-rename-btn-${profile.id}`}
                        onClick={() => startEditing(profile)}
                        title="Rename profile"
                        aria-label={`Rename ${profile.name}`}
                        className="p-1.5 rounded-md text-slate-500 hover:text-[#0F172A] hover:bg-slate-200/70 transition-colors cursor-pointer"
                      >
                        <Pencil className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        data-testid={`profile-duplicate-btn-${profile.id}`}
                        disabled={isProfileActionBusy}
                        onClick={() => void handleDuplicate(profile)}
                        title="Duplicate profile"
                        aria-label={`Duplicate ${profile.name}`}
                        className="p-1.5 rounded-md text-slate-500 hover:text-[#0F172A] hover:bg-slate-200/70 transition-colors disabled:opacity-40 cursor-pointer"
                      >
                        <Copy className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        data-testid={`profile-export-btn-${profile.id}`}
                        disabled={isCardBusy}
                        onClick={() => void handleExport(profile)}
                        title="Export profile (.json)"
                        aria-label={`Export ${profile.name}`}
                        className="p-1.5 rounded-md text-slate-500 hover:text-[#0F172A] hover:bg-slate-200/70 transition-colors disabled:opacity-40 cursor-pointer"
                      >
                        <Download className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        data-testid={`profile-delete-btn-${profile.id}`}
                        disabled={!canDelete || isProfileActionBusy}
                        onClick={() => setConfirmDeleteId(profile.id)}
                        title={
                          isActive
                            ? 'Switch to another profile before deleting the active profile'
                            : tournamentProfiles.length <= 1
                            ? 'Cannot delete the only profile'
                            : 'Delete profile'
                        }
                        aria-label={`Delete ${profile.name}`}
                        className="p-1.5 rounded-md text-slate-400 hover:text-rose-600 hover:bg-rose-50 transition-colors disabled:opacity-30 disabled:cursor-not-allowed cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </>
                )}
              </div>
            </article>
          );
        })}
      </div>
    </div>
  );
}
