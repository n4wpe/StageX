/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { CastersPage } from './components/admin/CastersPage';
import { DemoPage } from './components/admin/DemoPage';
import { DirectorPage } from './components/admin/DirectorPage';
import { FixturesPage } from './components/admin/FixturesPage';
import { HlaePage } from './components/admin/HlaePage';
import { LivePage } from './components/admin/LivePage';
import { MatchOverlaysTab } from './components/admin/MatchOverlaysTab';
import { PlayersPage } from './components/admin/PlayersPage';
import { SettingsPage, type UnsavedChangesGuard } from './components/admin/SettingsPage';
import { TeamsPage } from './components/admin/TeamsPage';
import { ThemePage } from './components/admin/ThemePage';
import { TournamentPage } from './components/admin/TournamentPage';
import { WorkspacePage } from './components/admin/WorkspacePage';
import { CasterPage } from './components/caster/CasterPage';
import { BroadcastMinimap } from './components/hud/BroadcastMinimap';
import { HudAudioStingerLayer } from './components/hud/HudAudioStingerLayer';
import { HudCanvas } from './components/hud/HudCanvas';
import { CsVersionLaunchModal } from './components/shared/CsVersionLaunchModal';
import { GlobalHotkeyManager } from './components/shared/GlobalHotkeyManager';
import { HudFontsStyleSync } from './components/shared/HudFontsStyleSync';
import { TopSwitcherBar, type StageXRoute } from './components/shared/TopSwitcherBar';
import {
  WelcomeSetupWizardModal,
  hasDismissedWelcomeWizard,
  setWelcomeWizardDismissed,
} from './components/shared/WelcomeSetupWizardModal';
import { LanguageProvider, useUiTranslation } from './context/LanguageContext';
import { StageXProvider, useStageX } from './context/StageXContext';
import { SmartObserverProvider } from './context/SmartObserverContext';
import { TeamWorkspaceProvider } from './context/TeamWorkspaceContext';
import { MobileCopilotPage } from './pages/MobileCopilotPage';
import { WebVetoPage } from './pages/WebVetoPage';
import type { BroadcastScene, HudPreviewBackdrop } from './types/stagex';
import {
  buildHudFontCssVars,
  hasCustomHudFonts,
  hasCustomHudFontScales,
  resolveHudFonts,
} from './utils/hudFonts';
import { resolveDisplayedHudScene } from './utils/stagexLogic';

function resolveRoute(pathname: string): StageXRoute {
  if (pathname.startsWith('/copilot')) return '/copilot';
  if (pathname.startsWith('/casters')) return '/casters';
  if (pathname === '/caster' || pathname.startsWith('/caster/')) return '/caster';
  if (pathname.startsWith('/minimap')) return '/minimap';
  if (pathname.startsWith('/live')) return '/live';
  if (pathname.startsWith('/demo')) return '/demo';
  if (pathname.startsWith('/hlae')) return '/hlae';
  if (
    pathname.startsWith('/director') ||
    pathname.startsWith('/manager') ||
    pathname.startsWith('/admin')
  ) {
    return '/director';
  }
  if (pathname.startsWith('/theme')) return '/theme';
  if (pathname.startsWith('/tournament')) return '/tournament';
  if (pathname.startsWith('/fixtures')) return '/fixtures';
  if (pathname.startsWith('/match')) return '/match';
  if (pathname.startsWith('/teams')) return '/teams';
  if (pathname.startsWith('/players')) return '/players';
  if (pathname.startsWith('/workspace')) return '/workspace';
  if (pathname.startsWith('/settings')) return '/settings';
  return '/hud';
}

function StageXShell() {
  const {
    activeScene,
    isServerHydrated,
    forceRefreshNonce,
    branding,
    screenshotGameVersion,
    preferredCsVersion,
    setPreferredCsVersion,
  } = useStageX();
  const hudFonts = resolveHudFonts(branding);
  const hudFontVars = buildHudFontCssVars(hudFonts);
  const customFontsActive = hasCustomHudFonts(hudFonts);
  const fontScalesActive = hasCustomHudFontScales(hudFonts);
  const [route, setRoute] = useState<StageXRoute>(() =>
    typeof window !== 'undefined' ? resolveRoute(window.location.pathname) : '/hud',
  );
  const [isObsMode, setIsObsMode] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    return new URLSearchParams(window.location.search).get('obs') === 'true';
  });
  const [isOverlayMode, setIsOverlayMode] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    return new URLSearchParams(window.location.search).get('overlay') === 'true';
  });
  const [sceneQuery, setSceneQuery] = useState<BroadcastScene | undefined>(() => {
    if (typeof window === 'undefined') return undefined;
    const s = new URLSearchParams(window.location.search).get('scene');
    return (s as BroadcastScene) || undefined;
  });
  const [hudBackdrop, setHudBackdrop] = useState<HudPreviewBackdrop>('MAP_STAGE');
  const [welcomeWizardOpen, setWelcomeWizardOpen] = useState<boolean>(false);
  const [firstRunChecked, setFirstRunChecked] = useState<boolean>(() => {
    if (typeof window === 'undefined') return true;
    const isObs = new URLSearchParams(window.location.search).get('obs') === 'true';
    return isObs || hasDismissedWelcomeWizard();
  });
  const [csVersionPromptOpen, setCsVersionPromptOpen] = useState<boolean>(false);
  const [isTraySuspended, setIsTraySuspended] = useState<boolean>(() =>
    typeof document !== 'undefined' && document.visibilityState === 'hidden',
  );

  useEffect(() => {
    if (isObsMode) {
      setIsTraySuspended(false);
      return undefined;
    }
    const syncFromVisibility = () => {
      if (document.visibilityState === 'hidden') {
        setIsTraySuspended(true);
      } else {
        setIsTraySuspended(false);
      }
    };
    document.addEventListener('visibilitychange', syncFromVisibility);
    const unsubDesktop = window.stagexDesktop?.onWindowHiddenChange?.((hidden) => {
      setIsTraySuspended(hidden);
    });
    return () => {
      document.removeEventListener('visibilitychange', syncFromVisibility);
      unsubDesktop?.();
    };
  }, [isObsMode]);

  useEffect(() => {
    if (isObsMode) {
      setFirstRunChecked(true);
      return;
    }
    if (hasDismissedWelcomeWizard()) {
      setFirstRunChecked(true);
      return;
    }
    let cancelled = false;
    fetch('/api/setup/first-run')
      .then((res) => (res.ok ? res.json() : null))
      .then((data: { isFirstInstallStartup?: boolean; completed?: boolean } | null) => {
        if (cancelled) return;
        if (data?.isFirstInstallStartup === true) {
          setWelcomeWizardOpen(true);
        } else if (data?.completed === true) {
          setWelcomeWizardDismissed(true);
        }
      })
      .catch(() => {
        // If server is unreachable, do not ambush with the first-install wizard
      })
      .finally(() => {
        if (!cancelled) setFirstRunChecked(true);
      });
    return () => {
      cancelled = true;
    };
  }, [isObsMode]);

  useEffect(() => {
    if (!firstRunChecked || welcomeWizardOpen) {
      setCsVersionPromptOpen(false);
      return;
    }
    if (route === '/hud') {
      const isObs = new URLSearchParams(window.location.search).get('obs') === 'true';
      if (!isObs) {
        try {
          const picked = window.sessionStorage.getItem('stagex:sessionCsVersionPicked') === '1';
          if (!picked) {
            setCsVersionPromptOpen(true);
          }
        } catch {
          setCsVersionPromptOpen(true);
        }
      }
    } else {
      setCsVersionPromptOpen(false);
    }
  }, [route, welcomeWizardOpen, firstRunChecked]);

  useEffect(() => {
    const handlePopState = () => {
      setRoute(resolveRoute(window.location.pathname));
      const params = new URLSearchParams(window.location.search);
      setIsObsMode(params.get('obs') === 'true');
      setIsOverlayMode(params.get('overlay') === 'true');
      setSceneQuery((params.get('scene') as BroadcastScene) || undefined);
    };
    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, []);

  const effectiveScene = resolveDisplayedHudScene({
    activeScene,
    sceneOverride: sceneQuery,
    isOverlayMode,
  });
  const isCasterRoute = route === '/caster' || route === '/minimap';
  const isTransparentBroadcastRoute =
    (isObsMode && route !== '/caster') ||
    (route === '/hud' && effectiveScene === 'IN_GAME_HUD');

  useEffect(() => {
    if (isObsMode) {
      document.documentElement.setAttribute('data-obs-mode', 'true');
    } else {
      document.documentElement.removeAttribute('data-obs-mode');
    }
    if (isTransparentBroadcastRoute) {
      document.documentElement.style.background = 'transparent';
      document.body.style.background = 'transparent';
      document.body.style.overflow = 'hidden';
      return;
    }

    if (route === '/copilot') {
      document.documentElement.style.background = '#070B14';
      document.body.style.background = '#070B14';
      document.body.style.overflowX = 'hidden';
      document.body.style.overflowY = 'auto';
      return;
    }

    const isDarkViewportRoute = route === '/hud' || isCasterRoute;
    const bgColor = isDarkViewportRoute ? '#07090E' : '#FAFAFA';
    document.documentElement.style.background = bgColor;
    document.body.style.background = bgColor;
    document.body.style.overflowX = 'hidden';
    document.body.style.overflowY = isDarkViewportRoute ? 'hidden' : 'auto';
  }, [isTransparentBroadcastRoute, isObsMode, route, isCasterRoute]);

  const unsavedGuardRef = useRef<UnsavedChangesGuard | null>(null);
  const registerUnsavedGuard = useCallback((guard: UnsavedChangesGuard | null) => {
    unsavedGuardRef.current = guard;
  }, []);

  const navigate = (nextRoute: StageXRoute) => {
    if (nextRoute === route) return;
    const doNavigate = () => {
      window.history.pushState({}, '', nextRoute);
      setRoute(nextRoute);
    };
    if (unsavedGuardRef.current?.isDirty()) {
      unsavedGuardRef.current.requestLeave(doNavigate);
      return;
    }
    doNavigate();
  };

  if (isObsMode) {
    // Wait for GET /api/state before mounting defaults so OBS never flashes TEAM A vs TEAM B
    if (!isServerHydrated) {
      return (
        <div
          data-testid="obs-hydrating-frame"
          className="h-screen w-screen bg-transparent overflow-hidden"
        />
      );
    }
    if (route === '/caster') {
      return (
        <>
          <HudFontsStyleSync />
          <CasterPage key={`obs-caster-${forceRefreshNonce}`} />
        </>
      );
    }
    if (route === '/minimap') {
      return (
        <>
          <HudFontsStyleSync />
          <main
            key={`obs-minimap-${forceRefreshNonce}`}
            data-testid="standalone-minimap-obs"
            data-stagex-minimap-canvas="true"
            data-stagex-custom-fonts={customFontsActive ? 'true' : 'false'}
            data-stagex-font-scaled={fontScalesActive ? 'true' : 'false'}
            style={hudFontVars}
            className="flex h-screen w-screen items-center justify-center bg-transparent overflow-hidden"
          >
            <BroadcastMinimap sizePx={920} maxHeightPx={1048} standalone />
          </main>
        </>
      );
    }
    return (
      <>
        <HudFontsStyleSync />
        <HudCanvas
          key={`obs-hud-${forceRefreshNonce}`}
          isObsMode
          sceneOverride={isOverlayMode ? 'IN_GAME_HUD' : sceneQuery}
        />
      </>
    );
  }

  if (route === '/copilot') {
    return (
      <>
        <HudFontsStyleSync />
        <GlobalHotkeyManager />
        <MobileCopilotPage onNavigateDesktop={() => navigate('/director')} />
      </>
    );
  }

  // When the desktop control-room window is minimized or hidden in the system tray,
  // unmount heavy visible pages and embedded live HUD monitors to drop CPU usage near 0%
  // while keeping GSI, OBS HUD, Auto-Director, and global hotkeys fully active.
  const canSuspendInBackground = route !== '/hud' && !isCasterRoute;
  const shouldMountPersistentShellAudio =
    !isObsMode && !isOverlayMode && route !== '/hud' && !isCasterRoute;

  return (
    <>
      <GlobalHotkeyManager disabled={route === '/hud' || isCasterRoute} />
      {shouldMountPersistentShellAudio && (
        <HudAudioStingerLayer audioOnly allowAllCategoriesWhenNoObs />
      )}
      {canSuspendInBackground && isTraySuspended ? null : (
        <div
          className={`flex min-h-screen w-full ${
            isTransparentBroadcastRoute
              ? 'bg-transparent text-slate-900'
              : route === '/hud' || isCasterRoute
              ? 'bg-[#07090E] text-slate-100'
              : 'bg-[#FAFAFA] text-[#0F172A]'
          }`}
        >
          <HudFontsStyleSync />
          <TopSwitcherBar
        route={route}
        onNavigate={navigate}
        hudBackdrop={hudBackdrop}
        onChangeHudBackdrop={setHudBackdrop}
        onOpenCsVersionModal={() => setCsVersionPromptOpen(true)}
        onOpenWelcomeWizard={() => setWelcomeWizardOpen(true)}
      />
      <div className="flex-1 min-w-0">
        {route === '/hud' && <HudCanvas backdrop={hudBackdrop} sceneOverride={sceneQuery} />}
        {isCasterRoute && <CasterPage />}
        {route === '/live' && <LivePage />}
        {route === '/director' && <DirectorPage onNavigate={navigate} />}
        {route === '/demo' && <DemoPage />}
        {route === '/hlae' && <HlaePage />}
        {route === '/theme' && <ThemePage />}
        {route === '/tournament' && <TournamentPage />}
        {route === '/fixtures' && <FixturesPage onNavigate={navigate} />}
        {route === '/match' && <MatchOverlaysTab onNavigate={navigate} />}
        {route === '/teams' && <TeamsPage />}
        {route === '/players' && <PlayersPage />}
        {route === '/casters' && <CastersPage />}
        {route === '/workspace' && <WorkspacePage />}
        {route === '/settings' && (
          <SettingsPage
            onOpenCsVersionModal={() => setCsVersionPromptOpen(true)}
            onOpenWelcomeWizard={() => setWelcomeWizardOpen(true)}
            onRegisterUnsavedGuard={registerUnsavedGuard}
          />
        )}
      </div>
      <WelcomeSetupWizardModal
        isOpen={welcomeWizardOpen}
        onClose={() => setWelcomeWizardOpen(false)}
        onNavigate={(next) => navigate(next)}
      />
      <CsVersionLaunchModal
        isOpen={csVersionPromptOpen && !welcomeWizardOpen}
        currentVersion={screenshotGameVersion}
        lastSavedVersion={preferredCsVersion}
        onSelect={async (version) => {
          await setPreferredCsVersion(version);
          setCsVersionPromptOpen(false);
        }}
        onUseBoth={async () => {
          await setPreferredCsVersion(null);
          setCsVersionPromptOpen(false);
        }}
        onDismiss={() => {
          try {
            window.sessionStorage.setItem('stagex:sessionCsVersionPicked', '1');
          } catch {
            // ignore storage errors
          }
          setCsVersionPromptOpen(false);
        }}
      />
        </div>
      )}
    </>
  );
}

class StageXErrorBoundary extends React.Component<
  { children: React.ReactNode },
  { hasError: boolean; error: unknown }
> {
  state = { hasError: false, error: null };

  static getDerivedStateFromError(error: unknown) {
    return { hasError: true, error };
  }

  componentDidCatch(error: unknown, errorInfo: React.ErrorInfo) {
    console.error('StageX Error Boundary caught error:', error, errorInfo);
  }

  render() {
    if (this.state.hasError) {
      const err = this.state.error as any;
      const errMessage = err?.message || String(err || 'An unexpected error occurred.');
      return (
        <ErrorBoundaryFallbackView
          errMessage={errMessage}
          onReset={() => {
            this.setState({ hasError: false, error: null });
            window.location.href = '/director';
          }}
        />
      );
    }
    return this.props.children;
  }
}

function ErrorBoundaryFallbackView({
  errMessage,
  onReset,
}: {
  errMessage: string;
  onReset: () => void;
}) {
  const { ui } = useUiTranslation();
  return (
    <div className="min-h-screen bg-[#F8FAFC] text-[#0F172A] flex items-center justify-center p-6">
      <div className="max-w-md w-full bg-white border border-slate-200 rounded-2xl p-8 text-center space-y-4 shadow-lg">
        <h2 className="text-2xl font-bold text-[#0F172A] uppercase tracking-wide">
          {ui.errorBoundary.title}
        </h2>
        <p className="text-sm text-[#475569]">{errMessage || ui.errorBoundary.defaultMessage}</p>
        <button
          onClick={onReset}
          className="px-5 py-2.5 rounded-xl bg-[#0284C7] hover:bg-[#0369A1] text-white font-semibold text-sm transition-colors shadow-sm cursor-pointer"
        >
          {ui.errorBoundary.resetAndReload}
        </button>
      </div>
    </div>
  );
}

export default function App() {
  const [isWebVetoRoute, setIsWebVetoRoute] = useState<boolean>(() =>
    typeof window !== 'undefined' ? window.location.pathname.startsWith('/veto') : false,
  );

  useEffect(() => {
    const onPop = () => {
      setIsWebVetoRoute(window.location.pathname.startsWith('/veto'));
    };
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);

  useEffect(() => {
    if (!isWebVetoRoute) return;
    document.documentElement.style.background = '#030918';
    document.body.style.background = '#030918';
    document.body.style.overflowX = 'hidden';
    document.body.style.overflowY = 'auto';
  }, [isWebVetoRoute]);

  if (isWebVetoRoute) {
    return (
      <StageXErrorBoundary>
        <LanguageProvider>
          <WebVetoPage />
        </LanguageProvider>
      </StageXErrorBoundary>
    );
  }

  const isObsPureHudRoute =
    typeof window !== 'undefined' &&
    new URLSearchParams(window.location.search).get('obs') === 'true' &&
    !(window.location.pathname === '/caster' || window.location.pathname.startsWith('/caster/'));

  return (
    <StageXErrorBoundary>
      <StageXProvider>
        <LanguageProvider>
          {isObsPureHudRoute ? (
            <StageXShell />
          ) : (
            <SmartObserverProvider>
              <TeamWorkspaceProvider>
                <StageXShell />
              </TeamWorkspaceProvider>
            </SmartObserverProvider>
          )}
        </LanguageProvider>
      </StageXProvider>
    </StageXErrorBoundary>
  );
}
