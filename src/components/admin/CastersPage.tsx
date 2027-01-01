import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Check,
  Copy,
  Eye,
  EyeOff,
  Headphones,
  Mic,
  MicOff,
  Plus,
  Radio,
  RotateCcw,
  Send,
  Trash2,
  Video,
  Volume2,
  Wand2,
} from 'lucide-react';
import { useUiTranslation } from '../../context/LanguageContext';
import { useStageX } from '../../context/StageXContext';
import type { CasterCamConfig, CasterCamLayout, CasterSlot } from '../../types/stagex';
import {
  DEFAULT_CASTER_CAM_CONFIG,
  createDefaultCasterSlots,
  sanitizeCasterCamConfig,
} from '../../utils/defaultData';
import {
  buildVdoNinjaCasterPushUrl,
  generateVdoNinjaCasterRoomAssignments,
  normalizeVdoNinjaCasterEmbedUrl,
  parseVdoNinjaInput,
  sanitizeVdoNinjaRoomName,
} from '../../utils/vdoNinja';
import { HudCanvas } from '../hud/HudCanvas';
import { CountrySelectorDropdown } from '../shared/CountrySelectorDropdown';

const ROLE_PRESETS = ['Play-by-Play', 'Color Caster', 'Analyst', 'Host'] as const;

export function CasterCamControlPanel() {
  const { ui, format } = useUiTranslation();
  const c = ui.casters;
  const {
    sceneSettings,
    updateSceneSettings,
    saveAllSettingsNow,
    activeScene,
    setActiveScene,
  } = useStageX();

  const currentLive = useMemo(
    () => sanitizeCasterCamConfig(sceneSettings.casterCam),
    [sceneSettings.casterCam],
  );

  const [draft, setDraft] = useState<CasterCamConfig>(currentLive);
  const [pushState, setPushState] = useState<'IDLE' | 'PUSHING' | 'PUSHED'>('IDLE');
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [testLivePreview, setTestLivePreview] = useState<boolean>(false);
  const [feedback, setFeedback] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);

  const liveSignature = useMemo(() => JSON.stringify(currentLive), [currentLive]);

  useEffect(() => {
    setDraft(currentLive);
  }, [liveSignature, currentLive]);

  useEffect(() => {
    if (pushState !== 'PUSHED') return undefined;
    const id = window.setTimeout(() => setPushState('IDLE'), 2200);
    return () => window.clearTimeout(id);
  }, [pushState]);

  useEffect(() => {
    if (!copiedKey) return undefined;
    const id = window.setTimeout(() => setCopiedKey(null), 2000);
    return () => window.clearTimeout(id);
  }, [copiedKey]);

  useEffect(() => {
    if (!feedback) return undefined;
    const id = window.setTimeout(() => setFeedback(null), 3500);
    return () => window.clearTimeout(id);
  }, [feedback]);

  const hasUnsavedChanges = useMemo(
    () => JSON.stringify(sanitizeCasterCamConfig(draft)) !== liveSignature,
    [draft, liveSignature],
  );

  const isCasterCamOnAir = activeScene === 'CASTER_CAM';
  const linkedCount = draft.casters.filter((slot) => Boolean(parseVdoNinjaInput(slot.vdoNinjaUrl))).length;

  const commitConfig = async (nextConfig: CasterCamConfig) => {
    const sanitized = sanitizeCasterCamConfig({
      ...nextConfig,
      updatedAtMs: Date.now(),
    });
    setPushState('PUSHING');
    setDraft(sanitized);
    updateSceneSettings({ casterCam: sanitized });
    await saveAllSettingsNow({
      sceneSettings: {
        ...sceneSettings,
        casterCam: sanitized,
      },
    });
    setPushState('PUSHED');
  };

  const handleGoLive = async () => {
    if (hasUnsavedChanges) {
      await commitConfig(draft);
    }
    setActiveScene('CASTER_CAM');
  };

  const handleReset = async () => {
    await commitConfig({
      ...DEFAULT_CASTER_CAM_CONFIG,
      casters: createDefaultCasterSlots(),
    });
    setFeedback({ kind: 'ok', text: c.resetToast });
  };

  const updateCasterSlot = (casterId: string, patch: Partial<CasterSlot>) => {
    setDraft((prev) => ({
      ...prev,
      casters: prev.casters.map((slot) =>
        slot.id === casterId ? { ...slot, ...patch } : slot,
      ),
    }));
    setPushState('IDLE');
  };

  const handleAddCaster = () => {
    if (draft.casters.length >= 4) return;
    const nextIdx = draft.casters.length + 1;
    const nextSlot: CasterSlot = {
      id: `caster-${Date.now().toString(36)}-${nextIdx}`,
      name: `CASTER ${nextIdx}`,
      role: nextIdx === 3 ? 'Analyst' : 'Host',
      handle: '',
      countryCode: '',
      vdoNinjaUrl: '',
      audioEnabled: true,
      volume: 100,
      enabled: true,
    };
    const nextLayout: CasterCamLayout =
      draft.casters.length + 1 >= 3 ? 'TRIO' : draft.layout;
    setDraft((prev) => ({
      ...prev,
      layout: nextLayout,
      casters: [...prev.casters, nextSlot],
    }));
    setPushState('IDLE');
  };

  const handleRemoveCaster = (casterId: string) => {
    if (draft.casters.length <= 1) return;
    setDraft((prev) => ({
      ...prev,
      casters: prev.casters.filter((slot) => slot.id !== casterId),
    }));
    setPushState('IDLE');
  };

  const handleMoveCaster = (index: number, delta: -1 | 1) => {
    const target = index + delta;
    if (target < 0 || target >= draft.casters.length) return;
    setDraft((prev) => {
      const next = [...prev.casters];
      const [moved] = next.splice(index, 1);
      next.splice(target, 0, moved);
      return { ...prev, casters: next };
    });
    setPushState('IDLE');
  };

  const handleGenerateRoomLinks = async () => {
    const cleanRoom = sanitizeVdoNinjaRoomName(draft.roomName);
    const assignments = generateVdoNinjaCasterRoomAssignments(draft.casters, {
      roomName: cleanRoom,
    });
    const byId = new Map(assignments.map((a) => [a.casterId, a]));
    const nextConfig: CasterCamConfig = {
      ...draft,
      roomName: cleanRoom,
      casters: draft.casters.map((slot) => {
        const assigned = byId.get(slot.id);
        return assigned
          ? {
              ...slot,
              vdoNinjaUrl: assigned.viewUrl,
              audioEnabled: true,
            }
          : slot;
      }),
    };
    await commitConfig(nextConfig);
    setFeedback({
      kind: 'ok',
      text: format(c.generatedRoomLinksToast, {
        count: assignments.length,
        room: cleanRoom,
      }),
    });
  };

  const copyText = async (key: string, text: string, successMessage: string) => {
    if (!text) {
      setFeedback({ kind: 'err', text: c.enterValidVdoFirst });
      return;
    }
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      setFeedback({ kind: 'ok', text: successMessage });
    } catch {
      setFeedback({ kind: 'err', text: c.copyFailedToast });
    }
  };

  return (
    <div
      data-testid="caster-cam-control-panel"
      className="grid grid-cols-1 xl:grid-cols-[minmax(0,1.2fr)_minmax(0,0.95fr)] gap-5 items-start"
    >
      {/* Left Column: VDO.Ninja Room Bar, Caster Slots & Layout Controls */}
      <div className="space-y-4">
        {/* Header + Action Strip */}
        <section className="bg-white border border-slate-200 rounded-[12px] p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3 pb-3.5 border-b border-slate-200">
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-9 h-9 rounded-[8px] bg-[#030918] text-[#FFE314] flex items-center justify-center shrink-0">
                <Headphones className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <h2 className="text-sm font-bold text-[#0F172A] tracking-tight truncate">
                  {c.panelTitle}
                </h2>
                <p className="text-xs text-[#475569] mt-0.5">{c.panelSubtitle}</p>
              </div>
            </div>

            <div className="flex items-center gap-3 text-xs font-mono-tabular tabular-nums shrink-0">
              <span
                data-testid="caster-cam-air-status"
                className={
                  isCasterCamOnAir
                    ? 'font-bold text-[#B45309] uppercase'
                    : 'font-semibold text-slate-500 uppercase'
                }
              >
                {isCasterCamOnAir ? c.onAirStatus : c.standbyStatus}
              </span>
              <span aria-hidden="true" className="text-slate-300">
                ·
              </span>
              <span className="text-slate-600">
                {format(c.linkedCountLabel, {
                  linked: linkedCount,
                  total: draft.casters.length,
                })}
              </span>
            </div>
          </div>

          {/* VDO.Ninja Caster Room Generator Bar */}
          <div
            data-testid="caster-vdo-room-generator-bar"
            className="flex flex-wrap items-center justify-between gap-3 rounded-[8px] border border-slate-200 bg-slate-50 px-3.5 py-3"
          >
            <div className="flex items-center gap-2.5 min-w-0">
              <Video className="w-4 h-4 text-[#0284C7] shrink-0" />
              <div className="min-w-0">
                <div className="text-xs font-semibold text-[#0F172A]">
                  {c.vdoRoomTitle}
                </div>
                <div className="text-[11px] text-[#475569]">{c.vdoRoomSubtitle}</div>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <label className="inline-flex items-center gap-1.5 text-[11px] font-medium text-[#475569]">
                <span>{c.roomLabel}</span>
                <input
                  type="text"
                  data-testid="caster-vdo-room-input"
                  value={draft.roomName}
                  onChange={(e) => {
                    setDraft((prev) => ({ ...prev, roomName: e.target.value }));
                    setPushState('IDLE');
                  }}
                  placeholder="StageX_Casters"
                  className="w-36 px-2.5 py-1.5 bg-white border border-slate-300 rounded-md text-xs font-mono-tabular text-[#0F172A] focus:outline-none focus:border-[#0284C7]"
                />
              </label>

              <button
                type="button"
                data-testid="caster-generate-vdo-links-btn"
                onClick={() => void handleGenerateRoomLinks()}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-[#0284C7] hover:bg-[#0369A1] text-xs font-semibold text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Wand2 className="w-3.5 h-3.5" />
                <span>{c.generateRoomLinks}</span>
              </button>
            </div>
          </div>

          {feedback && (
            <div
              role="status"
              data-testid="caster-cam-feedback-toast"
              className={`rounded-md border px-3 py-2 text-xs font-medium ${
                feedback.kind === 'ok'
                  ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                  : 'border-rose-200 bg-rose-50 text-rose-700'
              }`}
            >
              {feedback.text}
            </div>
          )}

          {/* Caster Roster List */}
          <div className="space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-xs font-semibold text-[#475569] uppercase tracking-wider">
                {c.castersSectionTitle}
              </h3>
              <button
                type="button"
                data-testid="add-caster-btn"
                disabled={draft.casters.length >= 4}
                onClick={handleAddCaster}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md border border-slate-300 bg-white hover:bg-slate-50 disabled:opacity-40 text-xs font-semibold text-[#0F172A] transition-colors whitespace-nowrap cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>{c.addCaster}</span>
              </button>
            </div>

            <div className="divide-y divide-slate-200 border border-slate-200 rounded-[10px] overflow-hidden">
              {draft.casters.map((caster, idx) => {
                const rawUrl = caster.vdoNinjaUrl.trim();
                const parsedVdo = rawUrl ? parseVdoNinjaInput(rawUrl) : null;
                const normalizedViewUrl = rawUrl
                  ? normalizeVdoNinjaCasterEmbedUrl(rawUrl, {
                      defaultRoom: draft.roomName,
                      audioEnabled: caster.audioEnabled,
                      volume: caster.volume,
                    })
                  : '';
                const pushUrl = rawUrl
                  ? buildVdoNinjaCasterPushUrl(rawUrl, {
                      defaultRoom: draft.roomName,
                      label: caster.name,
                    })
                  : '';

                return (
                  <div
                    key={caster.id}
                    data-testid={`caster-editor-row-${idx}`}
                    className={`p-4 space-y-3 ${
                      caster.enabled ? 'bg-white' : 'bg-slate-50/80 opacity-80'
                    }`}
                  >
                    {/* Top Row: Index + Name + Visibility / Audio / Reorder / Delete */}
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2 text-xs font-semibold text-[#0F172A]">
                        <span className="font-mono-tabular tabular-nums text-slate-400">
                          0{idx + 1}.
                        </span>
                        <span>{caster.name || `Caster ${idx + 1}`}</span>
                        {parsedVdo && (
                          <>
                            <span aria-hidden="true" className="text-slate-300">
                              ·
                            </span>
                            <span className="font-mono-tabular text-[11px] font-medium text-[#0284C7]">
                              {parsedVdo.streamId}
                            </span>
                          </>
                        )}
                      </div>

                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          data-testid={`caster-toggle-enabled-${idx}`}
                          onClick={() => updateCasterSlot(caster.id, { enabled: !caster.enabled })}
                          title={caster.enabled ? c.hideFromScene : c.showOnScene}
                          className={`inline-flex items-center gap-1 px-2 py-1 rounded text-[11px] font-semibold transition-colors cursor-pointer ${
                            caster.enabled
                              ? 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                              : 'bg-slate-200 text-slate-500 hover:bg-slate-300'
                          }`}
                        >
                          {caster.enabled ? (
                            <Eye className="w-3.5 h-3.5" />
                          ) : (
                            <EyeOff className="w-3.5 h-3.5" />
                          )}
                          <span>{caster.enabled ? c.visibleLabel : c.hiddenLabel}</span>
                        </button>

                        <button
                          type="button"
                          data-testid={`caster-toggle-audio-${idx}`}
                          aria-pressed={caster.audioEnabled}
                          onClick={() =>
                            updateCasterSlot(caster.id, { audioEnabled: !caster.audioEnabled })
                          }
                          className={`inline-flex items-center gap-1 px-2.5 py-1 rounded text-[11px] font-semibold transition-colors cursor-pointer ${
                            caster.audioEnabled
                              ? 'bg-emerald-50 text-emerald-700 border border-emerald-200 hover:bg-emerald-100'
                              : 'bg-rose-50 text-rose-700 border border-rose-200 hover:bg-rose-100'
                          }`}
                        >
                          {caster.audioEnabled ? (
                            <Mic className="w-3.5 h-3.5" />
                          ) : (
                            <MicOff className="w-3.5 h-3.5" />
                          )}
                          <span>{caster.audioEnabled ? c.audioOnLabel : c.audioMutedLabel}</span>
                        </button>

                        <button
                          type="button"
                          disabled={idx === 0}
                          onClick={() => handleMoveCaster(idx, -1)}
                          title={c.moveLeft}
                          aria-label={c.moveLeft}
                          className="p-1 rounded border border-slate-200 text-slate-500 hover:text-[#0F172A] hover:bg-slate-100 disabled:opacity-30 cursor-pointer"
                        >
                          <ArrowLeft className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          disabled={idx === draft.casters.length - 1}
                          onClick={() => handleMoveCaster(idx, 1)}
                          title={c.moveRight}
                          aria-label={c.moveRight}
                          className="p-1 rounded border border-slate-200 text-slate-500 hover:text-[#0F172A] hover:bg-slate-100 disabled:opacity-30 cursor-pointer"
                        >
                          <ArrowRight className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          disabled={draft.casters.length <= 1}
                          onClick={() => handleRemoveCaster(caster.id)}
                          title={c.removeCaster}
                          aria-label={c.removeCaster}
                          className="p-1 rounded border border-slate-200 text-slate-400 hover:text-rose-600 hover:border-rose-200 hover:bg-rose-50 disabled:opacity-30 cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>

                    {/* Identity Fields: Name, Role, Handle, Country */}
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
                      <div>
                        <label className="block text-[11px] font-medium text-[#475569] mb-1">
                          {c.nameLabel}
                        </label>
                        <input
                          type="text"
                          data-testid={`caster-name-input-${idx}`}
                          maxLength={40}
                          value={caster.name}
                          onChange={(e) => updateCasterSlot(caster.id, { name: e.target.value })}
                          placeholder="SPUNJ"
                          className="w-full px-2.5 py-1.5 bg-white border border-slate-300 rounded-md text-xs font-semibold text-[#0F172A] focus:outline-none focus:border-[#0284C7]"
                        />
                      </div>

                      <div>
                        <label className="block text-[11px] font-medium text-[#475569] mb-1">
                          {c.roleLabel}
                        </label>
                        <input
                          type="text"
                          list={`caster-roles-${caster.id}`}
                          maxLength={36}
                          value={caster.role}
                          onChange={(e) => updateCasterSlot(caster.id, { role: e.target.value })}
                          placeholder="Play-by-Play"
                          className="w-full px-2.5 py-1.5 bg-white border border-slate-300 rounded-md text-xs text-[#0F172A] focus:outline-none focus:border-[#0284C7]"
                        />
                        <datalist id={`caster-roles-${caster.id}`}>
                          {ROLE_PRESETS.map((preset) => (
                            <option key={preset} value={preset} />
                          ))}
                        </datalist>
                      </div>

                      <div>
                        <label className="block text-[11px] font-medium text-[#475569] mb-1">
                          {c.handleLabel}
                        </label>
                        <input
                          type="text"
                          maxLength={36}
                          value={caster.handle}
                          onChange={(e) => updateCasterSlot(caster.id, { handle: e.target.value })}
                          placeholder="@SPUNJ"
                          className="w-full px-2.5 py-1.5 bg-white border border-slate-300 rounded-md text-xs text-[#0F172A] focus:outline-none focus:border-[#0284C7]"
                        />
                      </div>

                      <div>
                        <label className="block text-[11px] font-medium text-[#475569] mb-1">
                          {c.countryLabel}
                        </label>
                        <CountrySelectorDropdown
                          id={`caster-country-${caster.id}`}
                          value={caster.countryCode}
                          onChange={(code) => updateCasterSlot(caster.id, { countryCode: code })}
                          testIdPrefix={`caster-country-${idx}`}
                        />
                      </div>
                    </div>

                    {/* VDO.Ninja Feed Input + Audio Volume + Push/View Copy Actions */}
                    <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_170px] gap-3 items-end">
                      <div className="space-y-1">
                        <label className="block text-[11px] font-medium text-[#475569]">
                          {c.vdoInputLabel}
                        </label>
                        <input
                          type="text"
                          data-testid={`caster-vdo-input-${idx}`}
                          value={caster.vdoNinjaUrl}
                          onChange={(e) =>
                            updateCasterSlot(caster.id, { vdoNinjaUrl: e.target.value })
                          }
                          placeholder="https://vdo.ninja/?view=caster1_cam&room=StageX_Casters or caster1_cam"
                          className="w-full px-2.5 py-1.5 bg-white border border-slate-300 rounded-md text-xs font-mono-tabular text-[#0F172A] focus:outline-none focus:border-[#0284C7]"
                        />
                        {rawUrl.length > 0 && !parsedVdo && (
                          <p className="text-[11px] text-rose-600 font-medium">
                            {c.invalidVdoHint}
                          </p>
                        )}
                      </div>

                      <div className="space-y-1">
                        <div className="flex items-center justify-between text-[11px] font-medium text-[#475569]">
                          <span className="inline-flex items-center gap-1">
                            <Volume2 className="w-3 h-3" />
                            <span>{c.volumeLabel}</span>
                          </span>
                          <span className="font-mono-tabular tabular-nums text-[#0F172A]">
                            {caster.audioEnabled ? `${caster.volume}%` : '0%'}
                          </span>
                        </div>
                        <input
                          type="range"
                          min={0}
                          max={100}
                          step={5}
                          disabled={!caster.audioEnabled}
                          value={caster.volume}
                          onChange={(e) =>
                            updateCasterSlot(caster.id, { volume: Number(e.target.value) })
                          }
                          className="w-full accent-[#0284C7] cursor-pointer disabled:opacity-40"
                        />
                      </div>
                    </div>

                    {/* Copy Push Link (Cam + Mic ON) & Copy View Link (Audio ON) */}
                    <div className="flex flex-wrap items-center gap-2 pt-0.5">
                      <button
                        type="button"
                        data-testid={`caster-copy-push-${idx}`}
                        disabled={!pushUrl}
                        onClick={() =>
                          void copyText(
                            `push-${caster.id}`,
                            pushUrl,
                            format(c.copiedPushToast, { name: caster.name || `Caster ${idx + 1}` }),
                          )
                        }
                        className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md border border-slate-300 bg-slate-50 hover:bg-slate-100 disabled:opacity-40 text-[11px] font-semibold text-[#0F172A] transition-colors whitespace-nowrap cursor-pointer"
                      >
                        {copiedKey === `push-${caster.id}` ? (
                          <Check className="w-3.5 h-3.5 text-emerald-600" />
                        ) : (
                          <Copy className="w-3.5 h-3.5 text-[#0284C7]" />
                        )}
                        <span>{c.copyPushLink}</span>
                      </button>

                      <button
                        type="button"
                        data-testid={`caster-copy-view-${idx}`}
                        disabled={!normalizedViewUrl}
                        onClick={() =>
                          void copyText(
                            `view-${caster.id}`,
                            normalizedViewUrl,
                            format(c.copiedViewToast, { name: caster.name || `Caster ${idx + 1}` }),
                          )
                        }
                        className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md border border-slate-200 bg-white hover:bg-slate-50 disabled:opacity-40 text-[11px] font-medium text-slate-600 transition-colors whitespace-nowrap cursor-pointer"
                      >
                        {copiedKey === `view-${caster.id}` ? (
                          <Check className="w-3.5 h-3.5 text-emerald-600" />
                        ) : (
                          <Copy className="w-3.5 h-3.5 text-slate-400" />
                        )}
                        <span>{c.copyViewLink}</span>
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Layout & Broadcast Scene Options */}
          <div className="pt-2 border-t border-slate-200 space-y-3.5">
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              <div>
                <span className="block text-[11px] font-semibold uppercase tracking-wider text-[#475569] mb-1.5">
                  {c.layoutLabel}
                </span>
                <div className="grid grid-cols-3 gap-1 p-1 rounded-md bg-slate-100 border border-slate-200">
                  {(
                    [
                      { id: 'SOLO', label: c.layoutSolo },
                      { id: 'DUO', label: c.layoutDuo },
                      { id: 'TRIO', label: c.layoutTrio },
                    ] as const
                  ).map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      data-testid={`caster-layout-${opt.id}`}
                      aria-pressed={draft.layout === opt.id}
                      onClick={() => {
                        setDraft((prev) => ({ ...prev, layout: opt.id }));
                        setPushState('IDLE');
                      }}
                      className={`py-1.5 rounded text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                        draft.layout === opt.id
                          ? 'bg-white text-[#0F172A] shadow-xs'
                          : 'text-slate-600 hover:text-[#0F172A]'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <label className="block text-[11px] font-semibold uppercase tracking-wider text-[#475569] mb-1.5">
                  {c.deskTitleLabel}
                </label>
                <input
                  type="text"
                  maxLength={48}
                  value={draft.deskTitle}
                  onChange={(e) => {
                    setDraft((prev) => ({ ...prev, deskTitle: e.target.value }));
                    setPushState('IDLE');
                  }}
                  placeholder={c.deskTitlePlaceholder}
                  className="w-full px-2.5 py-1.5 bg-white border border-slate-300 rounded-md text-xs text-[#0F172A] focus:outline-none focus:border-[#0284C7]"
                />
              </div>

              <div>
                <label className="block text-[11px] font-semibold uppercase tracking-wider text-[#475569] mb-1.5">
                  {c.deskSubtitleLabel}
                </label>
                <input
                  type="text"
                  maxLength={40}
                  value={draft.deskSubtitle}
                  onChange={(e) => {
                    setDraft((prev) => ({ ...prev, deskSubtitle: e.target.value }));
                    setPushState('IDLE');
                  }}
                  placeholder={c.deskSubtitlePlaceholder}
                  className="w-full px-2.5 py-1.5 bg-white border border-slate-300 rounded-md text-xs text-[#0F172A] focus:outline-none focus:border-[#0284C7]"
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-x-6 gap-y-2 text-xs text-[#0F172A]">
              <label className="inline-flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={draft.showLowerThirds}
                  onChange={(e) => {
                    setDraft((prev) => ({ ...prev, showLowerThirds: e.target.checked }));
                    setPushState('IDLE');
                  }}
                  className="rounded border-slate-300 accent-[#0284C7]"
                />
                <span>{c.showLowerThirdsLabel}</span>
              </label>

              <label className="inline-flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={draft.showMatchBar}
                  onChange={(e) => {
                    setDraft((prev) => ({ ...prev, showMatchBar: e.target.checked }));
                    setPushState('IDLE');
                  }}
                  className="rounded border-slate-300 accent-[#0284C7]"
                />
                <span>{c.showMatchBarLabel}</span>
              </label>

              <label
                className="inline-flex items-center gap-2 cursor-pointer"
                title={c.keepAudioOffSceneHint}
              >
                <input
                  type="checkbox"
                  data-testid="caster-keep-audio-off-scene-checkbox"
                  checked={draft.keepAudioAliveOffScene}
                  onChange={(e) => {
                    setDraft((prev) => ({
                      ...prev,
                      keepAudioAliveOffScene: e.target.checked,
                    }));
                    setPushState('IDLE');
                  }}
                  className="rounded border-slate-300 accent-[#0284C7]"
                />
                <span>{c.keepAudioOffSceneLabel}</span>
              </label>
            </div>
          </div>

          {/* Primary Save / Go Live Action Footer */}
          <div className="flex flex-wrap items-center justify-between gap-2.5 pt-3 border-t border-slate-200">
            <button
              type="button"
              data-testid="caster-reset-btn"
              onClick={() => void handleReset()}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-[8px] border border-slate-300 bg-[#F8FAFC] hover:bg-slate-200 text-xs font-semibold text-slate-700 transition-colors whitespace-nowrap cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>{c.resetBtn}</span>
            </button>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                data-testid="caster-save-sync-btn"
                disabled={pushState === 'PUSHING'}
                onClick={() => void commitConfig(draft)}
                className={`inline-flex items-center gap-1.5 px-4 py-2 rounded-[8px] text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                  pushState === 'PUSHED'
                    ? 'bg-emerald-600 text-white'
                    : 'bg-[#030918] hover:bg-[#0D1C3D] text-[#FFE314]'
                }`}
              >
                {pushState === 'PUSHED' ? (
                  <Check className="w-3.5 h-3.5" />
                ) : (
                  <Send className="w-3.5 h-3.5" />
                )}
                <span>
                  {pushState === 'PUSHING'
                    ? c.syncingBtn
                    : pushState === 'PUSHED'
                    ? c.syncedBtn
                    : c.saveSyncBtn}
                </span>
              </button>

              <button
                type="button"
                data-testid="caster-go-live-btn"
                onClick={() => void handleGoLive()}
                className={`inline-flex items-center gap-1.5 px-4 py-2 rounded-[8px] text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                  isCasterCamOnAir
                    ? 'bg-amber-100 border border-amber-400 text-[#B45309]'
                    : 'bg-[#D97706] hover:bg-[#B45309] text-white'
                }`}
              >
                <Radio className="w-3.5 h-3.5" />
                <span>{isCasterCamOnAir ? c.liveOnHudBtn : c.cutLiveBtn}</span>
              </button>
            </div>
          </div>
        </section>
      </div>

      {/* Right Column: Live 1920x1080 Broadcast Monitor */}
      <section className="bg-white border border-slate-200 rounded-[12px] p-4 space-y-3 xl:sticky xl:top-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-bold text-[#0F172A]">{c.previewTitle}</h3>
            <p className="text-[11px] text-[#475569]">
              {hasUnsavedChanges ? c.previewUnsavedHint : c.previewSyncedHint}
            </p>
          </div>

          <button
            type="button"
            data-testid="caster-toggle-live-preview-btn"
            aria-pressed={testLivePreview}
            onClick={() => setTestLivePreview((prev) => !prev)}
            className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md border text-[11px] font-semibold transition-colors whitespace-nowrap cursor-pointer ${
              testLivePreview
                ? 'bg-[#0284C7] border-[#0284C7] text-white'
                : 'bg-slate-50 border-slate-200 text-slate-700 hover:bg-slate-100'
            }`}
          >
            <Video className="w-3.5 h-3.5" />
            <span>{testLivePreview ? c.livePreviewOnBtn : c.livePreviewOffBtn}</span>
          </button>
        </div>

        <div
          data-testid="caster-cam-preview-frame"
          className="border border-slate-300 rounded-[8px] overflow-hidden bg-[#030918]"
        >
          <HudCanvas
            embedded
            backdrop="STUDIO_DARK"
            sceneOverride="CASTER_CAM"
            casterLivePreviewMuted={testLivePreview}
          />
        </div>

        <p className="text-[11px] text-[#475569] leading-relaxed">{c.obsAudioNote}</p>
      </section>
    </div>
  );
}

export function CastersPage() {
  const { ui } = useUiTranslation();

  return (
    <main className="stagex-admin-panel font-display min-h-screen bg-[#FAFAFA] text-[#0F172A]">
      <div className="max-w-[1440px] mx-auto px-6 py-5 space-y-4">
        <header className="flex flex-wrap items-baseline justify-between gap-3 border-b border-slate-200/80 pb-3.5">
          <div>
            <h1 className="text-lg font-bold text-[#0F172A] tracking-tight">
              {ui.casters.pageTitle}
            </h1>
            <p className="text-xs text-[#475569] mt-0.5">{ui.casters.pageSubtitle}</p>
          </div>
        </header>

        <CasterCamControlPanel />
      </div>
    </main>
  );
}
