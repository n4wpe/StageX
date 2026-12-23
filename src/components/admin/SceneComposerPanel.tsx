import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  LayoutGrid,
  Radio,
  RefreshCw,
  Sparkles,
  Trophy,
  Wand2,
} from 'lucide-react';
import { useStageX } from '../../context/StageXContext';
import type { DynamicSceneComposition, TeamMetadata } from '../../types/stagex';
import { buildHudFontCssVars, resolveHudFonts } from '../../utils/hudFonts';
import { buildHudThemeCssVars, resolveHudTheme } from '../../utils/hudTheme';
import {
  composeDynamicScene,
  DYNAMIC_LAYOUT_STYLE_META,
  DYNAMIC_LAYOUT_STYLES,
  sanitizeDynamicSceneComposition,
  SCENE_COMPOSER_EXAMPLE_PRESETS,
  shouldAutoTakeNewCompositionLive,
} from '../../utils/sceneComposerEngine';
import { HudEmbeddedProvider } from '../hud/HudModeContext';
import { DynamicComposedScene } from '../hud/scenes/DynamicComposedScene';
import { PlayerAvatar } from '../shared/PlayerAvatar';
import { TeamLogo } from '../shared/TeamLogo';

export function SceneComposerPanel() {
  const {
    branding,
    teams,
    players,
    hydratedTeamA,
    hydratedTeamB,
    sceneSettings,
    updateSceneSettings,
    saveAllSettingsNow,
    activeScene,
    setActiveScene,
  } = useStageX();

  const initialStored = useMemo(
    () => sanitizeDynamicSceneComposition(sceneSettings.dynamicScene),
    [sceneSettings.dynamicScene],
  );

  const fallbackLiveTeams = useMemo<TeamMetadata[]>(() => {
    const out: TeamMetadata[] = [];
    if (hydratedTeamA?.meta?.name) out.push(hydratedTeamA.meta);
    if (hydratedTeamB?.meta?.name) out.push(hydratedTeamB.meta);
    return out;
  }, [hydratedTeamA?.meta, hydratedTeamB?.meta]);

  const [titleInput, setTitleInput] = useState<string>(initialStored.title);
  const [contextInput, setContextInput] = useState<string>(initialStored.context);
  const [layoutVariantIndex, setLayoutVariantIndex] = useState<number>(
    initialStored.layoutVariantIndex,
  );
  const [autoHideOnLiveRound, setAutoHideOnLiveRound] = useState<boolean>(
    initialStored.autoHideOnLiveRound,
  );

  // Initial composition re-hydrated against current StageX teams & players
  const [composed, setComposed] = useState<DynamicSceneComposition>(() =>
    composeDynamicScene({
      title: initialStored.title,
      context: initialStored.context,
      teams,
      players,
      fallbackLiveTeams,
      layoutVariantIndex: initialStored.layoutVariantIndex,
      autoHideOnLiveRound: initialStored.autoHideOnLiveRound,
    }),
  );

  const [pushState, setPushState] = useState<'IDLE' | 'PUSHING' | 'PUSHED'>('IDLE');

  // Responsive 1920x1080 preview scaler
  const previewRef = useRef<HTMLDivElement | null>(null);
  const [previewScale, setPreviewScale] = useState<number>(0.34);

  useEffect(() => {
    const el = previewRef.current;
    if (!el) return;
    const measure = () => {
      if (el.clientWidth > 0) setPreviewScale(el.clientWidth / 1920);
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  useEffect(() => {
    if (pushState !== 'PUSHED') return undefined;
    const id = window.setTimeout(() => setPushState('IDLE'), 2200);
    return () => window.clearTimeout(id);
  }, [pushState]);

  const runCompose = useCallback(
    (nextTitle: string, nextContext: string, nextVariant: number, nextAutoHide: boolean) => {
      const result = composeDynamicScene({
        title: nextTitle,
        context: nextContext,
        teams,
        players,
        fallbackLiveTeams,
        layoutVariantIndex: nextVariant,
        autoHideOnLiveRound: nextAutoHide,
      });
      setComposed(result);
      setPushState('IDLE');
      return result;
    },
    [teams, players, fallbackLiveTeams],
  );

  // Re-resolve logos/portraits automatically if StageX teams or players hydrate after mount
  useEffect(() => {
    setComposed((prev) =>
      composeDynamicScene({
        title: prev.title,
        context: prev.context,
        teams,
        players,
        fallbackLiveTeams,
        layoutVariantIndex: prev.layoutVariantIndex,
        autoHideOnLiveRound: prev.autoHideOnLiveRound,
      }),
    );
  }, [teams, players, fallbackLiveTeams]);

  const isOnAir = activeScene === 'DYNAMIC_SCENE';

  const commitSceneToLive = useCallback(
    async (nextComp: DynamicSceneComposition) => {
      const sanitized = sanitizeDynamicSceneComposition({
        ...nextComp,
        autoHideOnLiveRound,
        generatedAtMs: Date.now(),
      });
      setPushState('PUSHING');
      setComposed(sanitized);
      updateSceneSettings({ dynamicScene: sanitized });
      await saveAllSettingsNow({
        sceneSettings: {
          ...sceneSettings,
          dynamicScene: sanitized,
        },
      });
      setActiveScene('DYNAMIC_SCENE');
      setPushState('PUSHED');
    },
    [autoHideOnLiveRound, saveAllSettingsNow, sceneSettings, setActiveScene, updateSceneSettings],
  );

  const handleGenerateScene = async () => {
    const previousScene = isOnAir ? initialStored : composed;
    const fresh = runCompose(titleInput, contextInput, layoutVariantIndex, autoHideOnLiveRound);
    if (shouldAutoTakeNewCompositionLive(previousScene, fresh)) {
      await commitSceneToLive(fresh);
    }
  };

  const handleRegenerateLayout = async () => {
    const previousScene = isOnAir ? initialStored : composed;
    const nextVariant = (layoutVariantIndex + 1) % DYNAMIC_LAYOUT_STYLES.length;
    setLayoutVariantIndex(nextVariant);
    const fresh = runCompose(titleInput, contextInput, nextVariant, autoHideOnLiveRound);
    if (shouldAutoTakeNewCompositionLive(previousScene, fresh) || isOnAir) {
      await commitSceneToLive(fresh);
    }
  };

  const handleApplyPreset = async (presetId: string) => {
    const preset = SCENE_COMPOSER_EXAMPLE_PRESETS.find((p) => p.id === presetId);
    if (!preset) return;
    const previousScene = isOnAir ? initialStored : composed;
    setTitleInput(preset.title);
    setContextInput(preset.context);
    setLayoutVariantIndex(0);
    const fresh = runCompose(preset.title, preset.context, 0, autoHideOnLiveRound);
    if (shouldAutoTakeNewCompositionLive(previousScene, fresh)) {
      await commitSceneToLive(fresh);
    }
  };

  const handleToggleTakeLive = async () => {
    if (isOnAir) {
      setActiveScene('IN_GAME_HUD');
      return;
    }
    const fresh = runCompose(titleInput, contextInput, layoutVariantIndex, autoHideOnLiveRound);
    await commitSceneToLive(fresh);
  };

  const handlePushUpdateLive = async () => {
    const fresh = runCompose(titleInput, contextInput, layoutVariantIndex, autoHideOnLiveRound);
    await commitSceneToLive(fresh);
  };

  const hudCssVars = useMemo(() => {
    const hudTheme = resolveHudTheme(branding);
    const hudFonts = resolveHudFonts(branding);
    return {
      ...buildHudThemeCssVars(hudTheme),
      ...buildHudFontCssVars(hudFonts),
    } as React.CSSProperties;
  }, [branding]);

  const activeLayoutMeta = DYNAMIC_LAYOUT_STYLE_META[composed.layoutStyle];
  const hasNewContext = shouldAutoTakeNewCompositionLive(
    isOnAir ? initialStored : composed,
    { context: contextInput },
  );
  const hasUncomposedEdits =
    titleInput.trim() !== composed.title || contextInput.trim() !== composed.context;

  return (
    <div data-testid="director-deck-scene-composer" className="space-y-4">
      {/* Top Broadcast Control Header */}
      <section className="bg-white border border-slate-200 rounded-[12px] p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="w-8 h-8 rounded-[8px] bg-[#030918] text-[#FFE314] flex items-center justify-center shrink-0">
            <Wand2 className="w-4 h-4" />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <h2 className="text-sm font-bold text-[#0F172A] uppercase tracking-wider">
                Dynamic Scene Composer
              </h2>
              <span
                data-testid="scene-composer-air-status"
                className={`px-2 py-0.5 rounded text-[10px] font-mono-tabular font-bold uppercase whitespace-nowrap ${
                  isOnAir
                    ? 'bg-amber-100 text-[#B45309] border border-amber-300'
                    : 'bg-slate-100 text-slate-600 border border-slate-200'
                }`}
              >
                {isOnAir ? 'ON AIR · /HUD' : 'STANDBY'}
              </span>
            </div>
            <p className="text-xs text-slate-500">
              Type any Title and Context — StageX extracts teams, players, maps, percentages, trophies, and highlight badges to compose a custom broadcast graphic on top of the active StageX background.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <label className="inline-flex items-center gap-2 px-2.5 py-1.5 rounded-[8px] border border-slate-200 bg-slate-50 text-xs font-medium text-slate-700 cursor-pointer select-none whitespace-nowrap">
            <input
              type="checkbox"
              data-testid="scene-composer-auto-hide-toggle"
              checked={autoHideOnLiveRound}
              onChange={(e) => {
                const next = e.target.checked;
                setAutoHideOnLiveRound(next);
                setComposed((prev) => ({ ...prev, autoHideOnLiveRound: next }));
              }}
              className="rounded border-slate-300 text-[#0F172A] focus:ring-0"
            />
            <span>Auto-hide on Live Round</span>
          </label>

          {isOnAir && (
            <button
              type="button"
              data-testid="scene-composer-update-live-btn"
              onClick={() => void handlePushUpdateLive()}
              disabled={pushState === 'PUSHING'}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[8px] border border-slate-300 bg-white hover:bg-slate-50 text-xs font-semibold text-[#0F172A] transition-colors cursor-pointer whitespace-nowrap shrink-0"
            >
              {pushState === 'PUSHED' ? (
                <>
                  <Check className="w-3.5 h-3.5 text-emerald-600" />
                  <span>Updated</span>
                </>
              ) : (
                <>
                  <RefreshCw className="w-3.5 h-3.5" />
                  <span>Push Changes</span>
                </>
              )}
            </button>
          )}

          <button
            type="button"
            data-testid="scene-composer-take-live-toggle"
            onClick={() => void handleToggleTakeLive()}
            disabled={pushState === 'PUSHING'}
            className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-[8px] text-xs font-bold transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
              isOnAir
                ? 'bg-rose-600 hover:bg-rose-700 text-white'
                : 'bg-[#030918] hover:bg-[#0F172A] text-[#FFE314]'
            }`}
          >
            <Radio className="w-3.5 h-3.5" />
            <span>{isOnAir ? 'Take Off Air' : 'Take Live'}</span>
          </button>
        </div>
      </section>

      {/* Main Split Workspace: Freeform Input Left, Live 1920x1080 Composition Right */}
      <div className="grid grid-cols-1 xl:grid-cols-[minmax(0,0.92fr)_minmax(0,1.08fr)] gap-4 items-start">
        {/* Left: Freeform Title + Context Input & Extracted Signals */}
        <section className="bg-white border border-slate-200 rounded-[12px] p-5 space-y-4">
          <div className="space-y-3.5">
            <div>
              <label
                htmlFor="scene-composer-title"
                className="block text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-1"
              >
                Title
              </label>
              <input
                id="scene-composer-title"
                data-testid="scene-composer-title-input"
                type="text"
                maxLength={110}
                value={titleInput}
                onChange={(e) => setTitleInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
                    void handleGenerateScene();
                  }
                }}
                placeholder="e.g. DOMINANCE VS SILVERWARE"
                className="w-full px-3 py-2 bg-white border border-slate-300 rounded-[8px] text-sm font-bold text-[#0F172A] focus:outline-none focus:border-sky-600"
              />
            </div>

            <div>
              <div className="flex items-center justify-between mb-1">
                <label
                  htmlFor="scene-composer-context"
                  className="block text-[11px] font-bold uppercase tracking-wider text-slate-500"
                >
                  Context Paragraph
                </label>
                <span className="text-[11px] font-mono-tabular text-slate-400">
                  {contextInput.length}/600
                </span>
              </div>
              <textarea
                id="scene-composer-context"
                data-testid="scene-composer-context-input"
                rows={5}
                maxLength={600}
                value={contextInput}
                onChange={(e) => setContextInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
                    void handleGenerateScene();
                  }
                }}
                placeholder='e.g. "NAVI wins 68.8% of the rounds they played so far this year, winning 0 events while FaZe 51.1% winning 4 events"'
                className="w-full px-3 py-2.5 bg-white border border-slate-300 rounded-[8px] text-sm text-[#0F172A] leading-relaxed focus:outline-none focus:border-sky-600"
              />
            </div>

            {/* Primary Generate & Regenerate Actions */}
            <div className="flex flex-wrap items-center gap-2 pt-1">
              <button
                type="button"
                data-testid="scene-composer-generate-btn"
                onClick={() => void handleGenerateScene()}
                disabled={pushState === 'PUSHING'}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-[8px] bg-sky-600 hover:bg-sky-700 disabled:opacity-50 text-xs font-bold text-white transition-colors cursor-pointer whitespace-nowrap shrink-0"
              >
                <Sparkles className="w-3.5 h-3.5" />
                <span>
                  {hasNewContext
                    ? 'Generate & Go Live'
                    : hasUncomposedEdits
                      ? 'Generate Scene'
                      : 'Refresh Composition'}
                </span>
              </button>

              <button
                type="button"
                data-testid="scene-composer-regenerate-layout-btn"
                onClick={() => void handleRegenerateLayout()}
                disabled={pushState === 'PUSHING'}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-[8px] border border-slate-300 bg-white hover:bg-slate-50 disabled:opacity-50 text-xs font-semibold text-[#0F172A] transition-colors cursor-pointer whitespace-nowrap shrink-0"
              >
                <LayoutGrid className="w-3.5 h-3.5" />
                <span>
                  Regenerate Layout ({(layoutVariantIndex % DYNAMIC_LAYOUT_STYLES.length) + 1}/
                  {DYNAMIC_LAYOUT_STYLES.length})
                </span>
              </button>
            </div>
          </div>

          {/* Quick Storyline Examples */}
          <div className="pt-3 border-t border-slate-200/80 space-y-2">
            <span className="block text-[11px] font-bold uppercase tracking-wider text-slate-500">
              Try Broadcast Storylines
            </span>
            <div className="flex flex-wrap gap-1.5">
              {SCENE_COMPOSER_EXAMPLE_PRESETS.map((preset) => (
                <button
                  key={preset.id}
                  type="button"
                  data-testid={`scene-composer-preset-${preset.id}`}
                  onClick={() => void handleApplyPreset(preset.id)}
                  className="px-2.5 py-1.5 rounded-[7px] border border-slate-200 bg-slate-50 hover:bg-[#0F172A] hover:text-white hover:border-[#0F172A] text-[11px] font-semibold text-slate-700 transition-colors cursor-pointer whitespace-nowrap"
                >
                  {preset.label}
                </button>
              ))}
            </div>
          </div>

          {/* Extracted Entities, Assets & Quantitative Contrasts Readout */}
          <div className="pt-3 border-t border-slate-200/80 space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                Auto-Extracted Entities &amp; Figures
              </span>
              <span className="text-[11px] font-mono-tabular text-slate-500">
                {composed.blocks.length} visual primitives
              </span>
            </div>

            {/* Detected Entities */}
            {composed.entities.length > 0 ? (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {composed.entities.map((ent) => (
                  <div
                    key={ent.id}
                    className="flex items-center gap-2.5 p-2 rounded-[8px] border border-slate-200 bg-slate-50/80"
                  >
                    {ent.kind === 'player' ? (
                      <PlayerAvatar
                        avatarUrl={ent.avatarUrl}
                        alt={ent.name}
                        className="w-8 h-8 rounded bg-slate-900 shrink-0"
                        iconClassName="w-4 h-4 text-slate-500"
                      />
                    ) : (
                      <div className="w-8 h-8 rounded bg-slate-900 flex items-center justify-center p-1 shrink-0">
                        <TeamLogo
                          team={{
                            name: ent.name,
                            shortName: ent.shortName,
                            logoUrl: ent.logoUrl || '',
                            primaryColor: ent.accentColor,
                          }}
                          size={22}
                        />
                      </div>
                    )}
                    <div className="min-w-0 flex-1">
                      <div className="text-xs font-bold text-[#0F172A] truncate">{ent.name}</div>
                      <div className="text-[10px] font-semibold uppercase tracking-wide text-slate-500">
                        {ent.kind} · {ent.matchedFromRegistry ? 'StageX asset matched' : 'Auto-styled'}
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <div className="text-xs text-slate-500 bg-slate-50 border border-slate-200 rounded-[8px] px-3 py-2">
                No specific team or player detected — composing hero stat &amp; highlight badge graphic layout.
              </div>
            )}

            {/* Detected Quantitative Contrasts / Stats */}
            {(composed.comparisons.length > 0 || composed.extractedStats.length > 0) && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {composed.comparisons.map((cmp) => (
                  <div
                    key={cmp.id}
                    className="p-2.5 rounded-[8px] border border-slate-200 bg-slate-50/80 flex items-center justify-between gap-2"
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider text-slate-500">
                        {cmp.kind === 'trophy' && <Trophy className="w-3 h-3 text-amber-600" />}
                        <span className="truncate">{cmp.label}</span>
                      </div>
                      <div className="mt-0.5 text-xs font-mono-tabular font-bold text-[#0F172A]">
                        {cmp.valueA} vs {cmp.valueB}
                      </div>
                    </div>
                    {cmp.deltaLabel && (
                      <span className="text-[10px] font-mono-tabular font-bold text-amber-700 bg-amber-50 border border-amber-200 px-1.5 py-0.5 rounded whitespace-nowrap shrink-0">
                        {cmp.deltaLabel}
                      </span>
                    )}
                  </div>
                ))}
                {composed.comparisons.length === 0 &&
                  composed.extractedStats.slice(0, 4).map((stat) => (
                    <div
                      key={stat.id}
                      className="p-2.5 rounded-[8px] border border-slate-200 bg-slate-50/80 flex items-center justify-between gap-2"
                    >
                      <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500 truncate">
                        {stat.label}
                      </span>
                      <span className="text-xs font-mono-tabular font-bold text-[#0F172A] shrink-0">
                        {stat.displayValue}
                      </span>
                    </div>
                  ))}
              </div>
            )}
          </div>
        </section>

        {/* Right: Instant 1920x1080 Composed Broadcast Preview */}
        <section className="bg-white border border-slate-200 rounded-[12px] p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-xs font-bold uppercase tracking-wider text-[#0F172A]">
                Live StageX Composition Preview (1920×1080)
              </h3>
              <p className="text-[11px] text-slate-500">
                Active layout: <strong className="text-slate-700">{activeLayoutMeta.label}</strong> —{' '}
                {activeLayoutMeta.description}
              </p>
            </div>
            <button
              type="button"
              onClick={() => void handleRegenerateLayout()}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-[7px] border border-slate-200 bg-slate-50 hover:bg-slate-100 text-[11px] font-semibold text-slate-700 transition-colors cursor-pointer whitespace-nowrap shrink-0"
            >
              <RefreshCw className="w-3 h-3" />
              <span>Next Layout</span>
            </button>
          </div>

          <div
            ref={previewRef}
            data-testid="scene-composer-live-preview"
            className="relative w-full aspect-video overflow-hidden rounded-[8px] bg-[#000000] border border-slate-800"
          >
            <div
              style={{
                ...hudCssVars,
                width: 1920,
                height: 1080,
                transform: `scale(${previewScale})`,
                transformOrigin: 'top left',
              }}
              className="pointer-events-none absolute top-0 left-0 overflow-hidden"
            >
              <HudEmbeddedProvider
                embedded
                railTransitionKind="SETTLED"
                isTransitioning={false}
              >
                <DynamicComposedScene compositionOverride={composed} />
              </HudEmbeddedProvider>
            </div>
          </div>

          {/* Layout Variant Quick Selector */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5 pt-1">
            {DYNAMIC_LAYOUT_STYLES.map((styleId, idx) => {
              const isCurrent = composed.layoutStyle === styleId;
              return (
                <button
                  key={styleId}
                  type="button"
                  onClick={() => {
                    const previousScene = isOnAir ? initialStored : composed;
                    const nextComp = {
                      ...composeDynamicScene({
                        title: titleInput,
                        context: contextInput,
                        teams,
                        players,
                        fallbackLiveTeams,
                        layoutVariantIndex: idx,
                        autoHideOnLiveRound,
                      }),
                      layoutStyle: styleId,
                    };
                    setLayoutVariantIndex(idx);
                    setComposed(nextComp);
                    setPushState('IDLE');
                    if (shouldAutoTakeNewCompositionLive(previousScene, nextComp) || isOnAir) {
                      void commitSceneToLive(nextComp);
                    }
                  }}
                  className={`px-2.5 py-1.5 rounded-[7px] border text-left transition-colors cursor-pointer ${
                    isCurrent
                      ? 'bg-[#0F172A] text-white border-[#0F172A]'
                      : 'bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100'
                  }`}
                >
                  <div className="text-[11px] font-bold leading-tight truncate">
                    {DYNAMIC_LAYOUT_STYLE_META[styleId].label}
                  </div>
                </button>
              );
            })}
          </div>
        </section>
      </div>
    </div>
  );
}
