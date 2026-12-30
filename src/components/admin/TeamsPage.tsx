import React, { useEffect, useRef, useState } from 'react';
import { Check, Pencil, Plus, Shield, Trash2 } from 'lucide-react';
import { useStageX } from '../../context/StageXContext';
import { useUiTranslation } from '../../context/LanguageContext';
import type { LogoColorMode, TeamMetadata } from '../../types/stagex';
import {
  deriveDefaultTeamShortName,
  normalizeHexColor,
  resolveNextTeamAfterEdit,
  resolveTeamShortName,
  type TeamUpsertPreviousRef,
} from '../../utils/stagexLogic';
import {
  LOGO_COLOR_MODE_OPTIONS,
  normalizeLogoColorMode,
  resolveTeamLogoBgColor,
} from '../../utils/logoColorMode';
import { normalizeCountryCode } from '../../utils/flagsApiCountries';
import { TeamLogo } from '../shared/TeamLogo';
import { PlayerFlag } from '../shared/PlayerFlag';
import { CountrySelectorDropdown } from '../shared/CountrySelectorDropdown';
import { ImageUploader } from '../shared/ImageUploader';
import { DraftInput } from '../shared/DraftInput';
import { CsvRosterImportBar } from '../shared/CsvRosterImportBar';
import { isExternalHttpImageUrl } from '../../utils/imageProxyValidation';
import {
  proxyExternalImageUrlToServer,
  renameLinkedUploadOnServer,
  resolveLinkedUploadUrlFromServer,
} from '../../utils/mediaUpload';

export function TeamsPage() {
  const { teams, players, matchConfig, upsertTeam, deleteTeam, clearAllTeams } = useStageX();
  const { ui, isZh, tr } = useUiTranslation();

  const [editingTeamId, setEditingTeamId] = useState<string | null>(null);
  const [editingOriginalRef, setEditingOriginalRef] = useState<TeamUpsertPreviousRef | null>(null);
  const [teamName, setTeamName] = useState('');
  const [teamDisplayShortName, setTeamDisplayShortName] = useState('');
  const [shortNameManuallyEdited, setShortNameManuallyEdited] = useState(false);
  const [teamShort, setTeamShort] = useState('');
  const [teamCountry, setTeamCountry] = useState('eu');
  const [teamColor, setTeamColor] = useState('#00D2FF');
  const [teamLogoBgColor, setTeamLogoBgColor] = useState('#00D2FF');
  const [teamLogoColorMode, setTeamLogoColorMode] = useState<LogoColorMode>('ORIGINAL');
  const [teamLogoUrl, setTeamLogoUrl] = useState('');
  const [teamLogoWarning, setTeamLogoWarning] = useState<string | null>(null);
  const [saveNotice, setSaveNotice] = useState<string | null>(null);
  const [isSavingTeam, setIsSavingTeam] = useState(false);
  const [teamError, setTeamError] = useState('');
  const [confirmClearAll, setConfirmClearAll] = useState(false);
  const teamRowRefs = useRef<Map<string, HTMLDivElement>>(new Map());
  const editFormRef = useRef<HTMLElement | null>(null);
  const saveNoticeTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (saveNoticeTimerRef.current !== null) {
        window.clearTimeout(saveNoticeTimerRef.current);
      }
    };
  }, []);

  const showSaveNotice = (message: string, durationMs = 3500) => {
    setSaveNotice(message);
    if (saveNoticeTimerRef.current !== null) {
      window.clearTimeout(saveNoticeTimerRef.current);
    }
    saveNoticeTimerRef.current = window.setTimeout(() => {
      setSaveNotice(null);
      saveNoticeTimerRef.current = null;
    }, durationMs);
  };

  const resetForm = () => {
    setEditingTeamId(null);
    setEditingOriginalRef(null);
    setTeamName('');
    setTeamDisplayShortName('');
    setShortNameManuallyEdited(false);
    setTeamShort('');
    setTeamCountry('eu');
    setTeamColor('#00D2FF');
    setTeamLogoBgColor('#00D2FF');
    setTeamLogoColorMode('ORIGINAL');
    setTeamLogoUrl('');
    setTeamError('');
  };

  const handleEditTeam = (team: TeamMetadata) => {
    const resolvedShort = resolveTeamShortName(team);
    const autoShort = deriveDefaultTeamShortName(team.name, team.shortName);
    setEditingTeamId(team.id);
    setEditingOriginalRef({
      id: team.id,
      name: team.name,
      shortName: team.shortName,
    });
    setTeamName(team.name);
    setTeamDisplayShortName(resolvedShort);
    setShortNameManuallyEdited(
      Boolean(team.displayShortName && team.displayShortName.trim().toUpperCase() !== autoShort),
    );
    setTeamShort(team.shortName);
    setTeamCountry(normalizeCountryCode(team.country));
    setTeamColor(team.primaryColor);
    setTeamLogoBgColor(resolveTeamLogoBgColor(team, '#00D2FF'));
    setTeamLogoColorMode(normalizeLogoColorMode(team.logoColorMode));
    setTeamLogoUrl(team.logoUrl || '');
    setTeamLogoWarning(null);
    setSaveNotice(null);
    setTeamError('');
  };

  const handleTeamNameChange = (nextName: string) => {
    setTeamName(nextName);
    if (!shortNameManuallyEdited) {
      setTeamDisplayShortName(deriveDefaultTeamShortName(nextName, teamShort));
    }
  };

  const handleDisplayShortNameChange = (nextShortName: string) => {
    setTeamDisplayShortName(nextShortName);
    setShortNameManuallyEdited(nextShortName.trim().length > 0);
  };

  const handleSaveTeam = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSavingTeam) return;
    const trimmedName = teamName.trim();
    const trimmedShort = teamShort.trim();
    if (!trimmedName || !trimmedShort) {
      setTeamError(
        tr(
          'Team Name and Short Tag (3–4 letters) are required.',
          '请填写战队名称与简称标签（3–4 个字符）。',
        ),
      );
      return;
    }

    setIsSavingTeam(true);
    setTeamError('');
    try {
      const cleanHex = normalizeHexColor(teamColor, '#00D2FF');
      const cleanLogoBgHex = normalizeHexColor(teamLogoBgColor, cleanHex);
      const id = editingTeamId ?? `team-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`;
      const cleanCode = trimmedShort.toUpperCase().slice(0, 4);
      const cleanDisplayShort = (
        teamDisplayShortName.trim() || deriveDefaultTeamShortName(trimmedName, cleanCode)
      ).toUpperCase();
      const cleanCountry = normalizeCountryCode(teamCountry) || 'eu';
      const wasEditing = Boolean(editingTeamId);
      const linkedStem = cleanCode || cleanDisplayShort || trimmedName;

      let resolvedLogoUrl = teamLogoUrl.trim();
      let proxyNote: string | null = null;

      if (resolvedLogoUrl && isExternalHttpImageUrl(resolvedLogoUrl)) {
        const proxyResult = await proxyExternalImageUrlToServer(
          resolvedLogoUrl,
          undefined,
          linkedStem,
        );
        if (proxyResult.ok) {
          resolvedLogoUrl = proxyResult.url;
        } else {
          // Preserve the user's entered external logo URL instead of wiping it out when server proxy is blocked/offline
          proxyNote =
            'Saved external logo URL directly (server proxy unavailable; upload or paste a file if the host blocks OBS hotlinking).';
        }
      } else if (!resolvedLogoUrl) {
        const matched =
          (await resolveLinkedUploadUrlFromServer(cleanCode)) ??
          (await resolveLinkedUploadUrlFromServer(cleanDisplayShort)) ??
          (await resolveLinkedUploadUrlFromServer(trimmedName));
        if (matched) {
          resolvedLogoUrl = matched;
        }
      } else if (resolvedLogoUrl.startsWith('/uploads/')) {
        resolvedLogoUrl = await renameLinkedUploadOnServer(resolvedLogoUrl, linkedStem);
      }

      const editedIdBeforeSave = editingTeamId;
      const nextTeam = resolveNextTeamAfterEdit(teams, editedIdBeforeSave);

      upsertTeam(
        {
          id,
          name: trimmedName,
          shortName: cleanCode,
          displayShortName: cleanDisplayShort,
          country: cleanCountry,
          primaryColor: cleanHex,
          logoBgColor: cleanLogoBgHex,
          logoColorMode: normalizeLogoColorMode(teamLogoColorMode),
          logoUrl: resolvedLogoUrl,
        },
        editingOriginalRef,
      );

      if (nextTeam) {
        handleEditTeam(nextTeam);
        window.requestAnimationFrame(() => {
          teamRowRefs.current
            .get(nextTeam.id)
            ?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
          editFormRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
        });
      } else {
        resetForm();
      }
      setTeamLogoWarning(proxyNote);
      showSaveNotice(
        wasEditing
          ? nextTeam
            ? isZh
              ? `已保存“${trimmedName}” · 正在编辑“${nextTeam.name}”。`
              : `Saved "${trimmedName}" · Now editing "${nextTeam.name}".`
            : isZh
            ? `已保存“${trimmedName}”的修改并实时同步至 HUD。`
            : `Saved "${trimmedName}" changes & synced live to HUD.`
          : isZh
          ? `已将“${trimmedName}”添加到已注册战队列表。`
          : `Added "${trimmedName}" to Registered Teams.`,
      );
    } finally {
      setIsSavingTeam(false);
    }
  };

  const handleAutoLinkTeamLogos = async () => {
    try {
      const res = await fetch('/api/media/auto-link', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ overwriteExisting: false }),
      });
      const data = (await res.json().catch(() => null)) as {
        ok?: boolean;
        linkedTeamsCount?: number;
        linkedPlayersCount?: number;
      } | null;
      if (res.ok && data?.ok) {
        showSaveNotice(
          data.linkedTeamsCount && data.linkedTeamsCount > 0
            ? isZh
              ? `已从 uploads/images/ 自动关联 ${data.linkedTeamsCount} 个战队 Logo。`
              : `Linked ${data.linkedTeamsCount} team logo${data.linkedTeamsCount === 1 ? '' : 's'} from uploads/images/.`
            : tr(
                'No new matching team logos found in uploads/images/ (e.g. NAVI.png).',
                '在 uploads/images/ 中未找到新的匹配战队 Logo（例如 NAVI.png）。',
              ),
          4000,
        );
      }
    } catch {
      // Ignore offline auto-link error
    }
  };

  const previewPrimaryHex = normalizeHexColor(teamColor, '#00D2FF');
  const previewLogoBgHex = normalizeHexColor(teamLogoBgColor, previewPrimaryHex);

  return (
    <main className="stagex-admin-panel font-sans min-h-screen bg-[#F1F5F9] text-[#0F172A]">
      <div className="max-w-[1440px] mx-auto px-6 py-7 space-y-6">
        <div className="pb-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-4">
          <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1">
            <h1 className="font-display text-2xl font-bold tracking-wide text-[#0F172A] uppercase">
              {ui.teams.pageTitle}
            </h1>
            <p className="text-xs text-[#475569]">{ui.teams.pageSubtitle}</p>
          </div>
          <div className="flex items-center gap-3">
            {saveNotice && (
              <span
                data-testid="team-save-notice"
                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-emerald-50 border border-emerald-200 text-xs font-semibold text-emerald-700"
              >
                <Check className="w-3.5 h-3.5" />
                <span>{saveNotice}</span>
              </span>
            )}
            <span data-testid="teams-count-badge" className="font-mono-tabular text-xs text-[#475569]">
              {isZh ? `共 ${teams.length} 支已注册战队` : `${teams.length} Registered Teams`}
            </span>
            {teams.length > 0 && !confirmClearAll && (
              <button
                type="button"
                data-testid="clear-all-teams-btn"
                onClick={() => setConfirmClearAll(true)}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-rose-50 hover:bg-rose-100 border border-rose-200 text-xs font-semibold text-rose-700 transition-colors"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>{tr('Clear All Teams', '清空全部战队')}</span>
              </button>
            )}
            {confirmClearAll && (
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  data-testid="confirm-clear-all-teams-btn"
                  onClick={() => {
                    clearAllTeams();
                    setConfirmClearAll(false);
                    resetForm();
                  }}
                  className="px-3 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-700 text-xs font-bold text-white transition-colors"
                >
                  {tr('Confirm Clear All', '确认清空全部')}
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmClearAll(false)}
                  className="px-3 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-xs font-semibold text-[#0F172A] transition-colors"
                >
                  {ui.common.cancel}
                </button>
              </div>
            )}
          </div>
        </div>

        <CsvRosterImportBar mode="teams" testIdPrefix="teams-csv" />

        <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1.35fr)_minmax(0,1fr)] gap-6 items-start">
          {/* Team Directory */}
          <section className="min-w-0 bg-white shadow-sm border border-slate-200 rounded-xl p-6">
            <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
              <h2 className="text-lg font-semibold text-[#0F172A]">{ui.teams.registeredTeamsTitle}</h2>
              <div className="flex items-center gap-2">
                {teams.length > 0 && (
                  <button
                    type="button"
                    data-testid="auto-link-team-logos-btn"
                    onClick={() => void handleAutoLinkTeamLogos()}
                    className="px-2.5 py-1 rounded-md bg-slate-100 hover:bg-sky-50 border border-slate-200 hover:border-sky-200 text-[11px] font-semibold text-[#0F172A] hover:text-[#0284C7] transition-colors cursor-pointer"
                  >
                    {ui.teams.linkLogosBtn}
                  </button>
                )}
                <span className="text-xs font-mono-tabular text-[#475569]">
                  {tr('Synced to DB & Browser', '已同步至数据库与浏览器')}
                </span>
              </div>
            </div>

            {teams.length === 0 ? (
              <div
                data-testid="teams-empty-state"
                className="py-12 px-4 rounded-lg bg-[#F8FAFC] border border-dashed border-slate-300 text-center space-y-2"
              >
                <Shield className="w-8 h-8 text-slate-500 mx-auto" />
                <p className="text-sm font-medium text-slate-700">{ui.teams.noTeams}</p>
              </div>
            ) : (
              <div className="divide-y divide-slate-200">
                {teams.map((team) => {
                  const rosterCount = players.filter((p) => p.teamId === team.id).length;
                  const isTeamA = matchConfig.teamAId === team.id;
                  const isTeamB = matchConfig.teamBId === team.id;
                  const resolvedShortName = resolveTeamShortName(team);
                  const normalizedTeamCountry = normalizeCountryCode(team.country);
                  const isCurrentlyEditing = editingTeamId === team.id;

                  return (
                    <div
                      key={team.id}
                      ref={(el) => {
                        if (el) {
                          teamRowRefs.current.set(team.id, el);
                        } else {
                          teamRowRefs.current.delete(team.id);
                        }
                      }}
                      data-testid={`team-row-${team.id}`}
                      data-editing={isCurrentlyEditing ? 'true' : 'false'}
                      className={`py-4 flex items-center justify-between gap-4 transition-colors ${
                        isCurrentlyEditing
                          ? 'bg-amber-50/80 ring-1 ring-inset ring-amber-300 rounded-lg px-3 -mx-3'
                          : ''
                      }`}
                    >
                      <div className="flex items-center gap-4 min-w-0">
                        <div
                          style={{
                            backgroundColor: resolveTeamLogoBgColor(
                              team,
                              isTeamB ? '#FFB800' : '#00D2FF',
                            ),
                          }}
                          className="flex h-12 w-12 shrink-0 items-center justify-center rounded-[7px] p-1.5"
                        >
                          <TeamLogo team={team} size={36} fill />
                        </div>
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-semibold text-base text-[#0F172A] truncate">
                              {team.name}
                            </span>
                            <span
                              data-testid={`team-short-name-badge-${team.id}`}
                              className="px-2 py-0.5 rounded bg-slate-100 border border-slate-300 text-[11px] font-bold uppercase tracking-wider text-[#B45309]"
                            >
                              {resolvedShortName}
                            </span>
                            <span className="font-mono-tabular text-xs font-bold text-[#475569]">
                              [{team.shortName}]
                            </span>
                            {(isTeamA || isTeamB) && (
                              <span className="text-[11px] font-mono-tabular font-semibold text-[#D97706]">
                                ·{' '}
                                {isTeamA
                                  ? tr('Active Team A', '当前对阵 A 队')
                                  : tr('Active Team B', '当前对阵 B 队')}
                              </span>
                            )}
                          </div>
                          <div className="flex items-center gap-2 text-xs text-[#475569] mt-1 font-mono-tabular">
                            <span className="inline-flex items-center gap-1.5">
                              {normalizedTeamCountry && (
                                <PlayerFlag
                                  countryCode={normalizedTeamCountry}
                                  className="h-3.5 w-5"
                                  testId={`team-row-flag-${team.id}`}
                                />
                              )}
                              <span>{normalizedTeamCountry || team.country}</span>
                            </span>
                            <span aria-hidden="true">·</span>
                            <span className="inline-flex items-center gap-1.5">
                              <span
                                style={{ backgroundColor: team.primaryColor }}
                                className="w-2.5 h-2.5 rounded-xs inline-block border border-slate-300"
                              />
                              {team.primaryColor.toUpperCase()}
                            </span>
                            <span aria-hidden="true">·</span>
                            <span>{isZh ? `${rosterCount} 名选手` : `${rosterCount} Players`}</span>
                          </div>
                        </div>
                      </div>

                      <div className="flex items-center gap-2 shrink-0">
                        <button
                          type="button"
                          aria-label={`Edit ${team.name}`}
                          onClick={() => handleEditTeam(team)}
                          className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-xs font-medium text-[#0F172A] transition-colors"
                        >
                          <Pencil className="w-3.5 h-3.5" />
                          <span>{ui.common.edit}</span>
                        </button>
                        <button
                          type="button"
                          aria-label={`Delete ${team.name}`}
                          onClick={() => {
                            deleteTeam(team.id);
                            if (editingTeamId === team.id) {
                              resetForm();
                              setTeamLogoWarning(null);
                            }
                          }}
                          className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-100 hover:bg-rose-100 text-xs font-medium text-slate-700 hover:text-rose-700 transition-colors"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          <span>{ui.common.delete}</span>
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>

          {/* Team CRUD Form */}
          <section
            ref={editFormRef}
            className="min-w-0 bg-white shadow-sm border border-slate-200 rounded-xl p-6 space-y-5"
          >
            <div className="flex items-center justify-between">
              <h2 className="text-lg font-semibold text-[#0F172A]">
                {editingTeamId ? ui.teams.editTeamTitle : ui.teams.addTeamTitle}
              </h2>
              <div
                style={{
                  backgroundColor: previewLogoBgHex,
                }}
                className="flex h-11 w-11 items-center justify-center rounded-[7px] p-1.5 shadow"
              >
                <TeamLogo
                  team={{
                    name: teamName || 'Preview',
                    shortName: teamShort || 'TAG',
                    logoUrl: teamLogoUrl,
                    logoColorMode: teamLogoColorMode,
                    primaryColor: previewPrimaryHex,
                  }}
                  size={32}
                  fill
                />
              </div>
            </div>

            <form onSubmit={handleSaveTeam} autoComplete="off" className="space-y-4">
              {teamError && (
                <div className="text-xs text-rose-700 bg-rose-50 border border-rose-200 rounded-lg px-3 py-2">
                  {teamError}
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label htmlFor="team-name" className="block text-xs font-medium text-[#475569] mb-1">
                    {ui.teams.teamNameLabel}
                  </label>
                  <DraftInput
                    id="team-name"
                    data-testid="team-full-name-input"
                    type="text"
                    placeholder={tr('Enter team full name', '输入战队全称')}
                    value={teamName}
                    onValueChange={handleTeamNameChange}
                    className="w-full px-3.5 py-2 bg-[#F8FAFC] border border-slate-300 rounded-lg text-sm text-[#0F172A] focus:outline-none focus:border-[#0284C7]"
                  />
                </div>

                <div>
                  <label
                    htmlFor="team-display-short-name"
                    className="block text-xs font-medium text-[#475569] mb-1"
                  >
                    {ui.teams.broadcastNameLabel}
                  </label>
                  <DraftInput
                    id="team-display-short-name"
                    data-testid="team-short-name-input"
                    type="text"
                    maxLength={14}
                    placeholder={tr('Enter short broadcast name', '输入直播短名称')}
                    value={teamDisplayShortName}
                    transformValue={(raw) => raw.toUpperCase()}
                    onValueChange={handleDisplayShortNameChange}
                    className="w-full px-3.5 py-2 bg-[#F8FAFC] border border-slate-300 rounded-lg text-sm font-bold uppercase tracking-wider text-[#B45309] focus:outline-none focus:border-[#0284C7]"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label htmlFor="team-short" className="block text-xs font-medium text-[#475569] mb-1">
                    {ui.teams.teamTagLabel}
                  </label>
                  <DraftInput
                    id="team-short"
                    data-testid="team-code-tag-input"
                    type="text"
                    maxLength={4}
                    placeholder={tr('e.g. TAG', '例如 NAVI')}
                    value={teamShort}
                    transformValue={(raw) => raw.toUpperCase()}
                    onValueChange={setTeamShort}
                    className="w-full px-3.5 py-2 bg-[#F8FAFC] border border-slate-300 rounded-lg text-sm font-mono-tabular uppercase text-[#0F172A] focus:outline-none focus:border-[#0284C7]"
                  />
                </div>

                <div>
                  <label htmlFor="team-country" className="block text-xs font-medium text-[#475569] mb-1">
                    {tr('Country / Region Code', '国家/地区代码')}
                  </label>
                  <CountrySelectorDropdown
                    id="team-country"
                    value={teamCountry}
                    onChange={setTeamCountry}
                    testIdPrefix="team-country-selector"
                    placeholder={tr('Select country/region (e.g. cn, eu, dk)', '选择国家/地区（如 cn, eu, dk）')}
                  />
                </div>
              </div>

              <div>
                <label htmlFor="team-hex" className="block text-xs font-medium text-[#475569] mb-1">
                  {tr('Hex Accent Colour', '主题强调色（HEX）')}
                </label>
                <div className="flex items-center gap-2">
                  <input
                    aria-label="Accent color picker"
                    type="color"
                    value={previewPrimaryHex}
                    onChange={(e) => {
                      const nextHex = e.target.value.toUpperCase();
                      setTeamColor(nextHex);
                      if (teamLogoBgColor.trim().toUpperCase() === teamColor.trim().toUpperCase()) {
                        setTeamLogoBgColor(nextHex);
                      }
                    }}
                    className="w-11 h-9 px-1 py-1 bg-white border border-slate-300 rounded-lg cursor-pointer shrink-0"
                  />
                  <DraftInput
                    id="team-hex"
                    type="text"
                    placeholder="#38BDF8"
                    value={teamColor}
                    onValueChange={(nextVal) => {
                      setTeamColor(nextVal);
                      if (teamLogoBgColor.trim().toUpperCase() === teamColor.trim().toUpperCase()) {
                        setTeamLogoBgColor(nextVal);
                      }
                    }}
                    className="flex-1 px-3.5 py-2 bg-white border border-slate-300 rounded-lg text-sm font-mono-tabular uppercase text-[#0F172A] focus:outline-none focus:border-[#0284C7]"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label
                    htmlFor="team-logo-bg-hex"
                    className="block text-xs font-medium text-[#475569] mb-1"
                  >
                    {tr('Logo Accent Background Tile', 'Logo 衬底背景色')}
                  </label>
                  <div className="flex items-center gap-2">
                    <input
                      aria-label="Logo accent background picker"
                      type="color"
                      value={previewLogoBgHex}
                      onChange={(e) => setTeamLogoBgColor(e.target.value.toUpperCase())}
                      className="w-11 h-9 px-1 py-1 bg-white border border-slate-300 rounded-lg cursor-pointer shrink-0"
                    />
                    <DraftInput
                      id="team-logo-bg-hex"
                      type="text"
                      placeholder="#00D2FF"
                      value={teamLogoBgColor}
                      onValueChange={setTeamLogoBgColor}
                      className="flex-1 px-3 py-2 bg-white border border-slate-300 rounded-lg text-sm font-mono-tabular uppercase text-[#0F172A] focus:outline-none focus:border-[#0284C7]"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-medium text-[#475569] mb-1">
                    {tr('Logo Tint Mode', 'Logo 着色模式')}
                  </label>
                  <div className="grid grid-cols-3 gap-1.5">
                    {LOGO_COLOR_MODE_OPTIONS.map((opt) => {
                      const active = teamLogoColorMode === opt.value;
                      const optLabel =
                        opt.value === 'ORIGINAL'
                          ? ui.hudDisplay.logoOriginal
                          : opt.value === 'MONO_WHITE'
                          ? ui.hudDisplay.logoWhite
                          : opt.value === 'MONO_BLACK'
                          ? ui.hudDisplay.logoBlack
                          : opt.shortLabel;
                      return (
                        <button
                          key={opt.value}
                          type="button"
                          data-testid={`team-form-logo-mode-${opt.value.toLowerCase()}`}
                          onClick={() => setTeamLogoColorMode(opt.value as LogoColorMode)}
                          className={`py-2 px-2 rounded-lg text-xs font-bold transition-colors cursor-pointer ${
                            active
                              ? 'bg-[#0284C7] text-white'
                              : 'bg-[#F8FAFC] text-slate-700 hover:bg-slate-200 border border-slate-300'
                          }`}
                        >
                          {optLabel}
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>

              <ImageUploader
                id="team-logo-url"
                label={ui.teams.teamLogoLabel}
                value={teamLogoUrl}
                onChange={(nextUrl) => {
                  setTeamLogoUrl(nextUrl);
                }}
                linkedName={teamShort.trim() || teamDisplayShortName.trim() || teamName.trim()}
                helperText={tr(
                  'Uploads & pasted SVGs are automatically converted to PNG and linked by Team Tag (e.g. NAVI.png) in uploads/images/.',
                  '上传或粘贴的 SVG 会自动转换为 PNG，并按战队标签（例如 NAVI.png）关联保存到 uploads/images/。',
                )}
                testIdPrefix="team-logo-uploader"
                externalWarning={teamLogoWarning}
                onClearExternalWarning={() => setTeamLogoWarning(null)}
              />

              <div className="flex items-center gap-2 pt-2">
                <button
                  type="submit"
                  disabled={isSavingTeam}
                  data-testid="save-team-btn"
                  className="flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#D97706] hover:bg-[#B45309] disabled:opacity-60 text-white text-xs font-bold transition-colors cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>
                    {isSavingTeam
                      ? ui.common.loading
                      : editingTeamId
                      ? ui.teams.saveTeamBtn
                      : `+ ${ui.teams.createTeamBtn}`}
                  </span>
                </button>
                {editingTeamId && (
                  <button
                    type="button"
                    onClick={() => {
                      resetForm();
                      setTeamLogoWarning(null);
                    }}
                    className="px-4 py-2 rounded-lg bg-slate-100 hover:bg-slate-200 text-xs font-semibold text-[#0F172A] transition-colors cursor-pointer"
                  >
                    {ui.common.cancel}
                  </button>
                )}
              </div>
            </form>
          </section>
        </div>
      </div>
    </main>
  );
}
