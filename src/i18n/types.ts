import type { SupportedLanguageCode } from '../utils/clientPreferences';

export interface LanguageMeta {
  code: SupportedLanguageCode;
  nativeName: string;
  englishName: string;
  shortBadge: string;
}

export const LANGUAGE_META: ReadonlyArray<LanguageMeta> = [
  { code: 'en', nativeName: 'English', englishName: 'English', shortBadge: 'EN' },
  { code: 'vi', nativeName: 'Tiếng Việt', englishName: 'Vietnamese', shortBadge: 'VI' },
  { code: 'ru', nativeName: 'Русский', englishName: 'Russian', shortBadge: 'RU' },
  { code: 'fr', nativeName: 'Français', englishName: 'French', shortBadge: 'FR' },
  { code: 'es', nativeName: 'Español', englishName: 'Spanish', shortBadge: 'ES' },
  { code: 'pt', nativeName: 'Português', englishName: 'Portuguese', shortBadge: 'PT' },
  { code: 'de', nativeName: 'Deutsch', englishName: 'German', shortBadge: 'DE' },
  { code: 'zh', nativeName: '中文', englishName: 'Chinese', shortBadge: 'ZH' },
  { code: 'ko', nativeName: '한국어', englishName: 'Korean', shortBadge: 'KO' },
  { code: 'ja', nativeName: '日本語', englishName: 'Japanese', shortBadge: 'JA' },
] as const;

export interface UiTranslationCatalog {
  common: {
    save: string;
    saved: string;
    cancel: string;
    delete: string;
    edit: string;
    clear: string;
    close: string;
    copy: string;
    copied: string;
    search: string;
    reset: string;
    open: string;
    add: string;
    refresh: string;
    enabled: string;
    disabled: string;
    on: string;
    off: string;
    apply: string;
    create: string;
    importLabel: string;
    exportLabel: string;
    loading: string;
  };
  sidebar: {
    navAriaLabel: string;
    expandSidebar: string;
    collapseSidebar: string;
    nav: {
      hud: string;
      caster: string;
      director: string;
      live: string;
      match: string;
      fixtures: string;
      event: string;
      teams: string;
      players: string;
      theme: string;
      hlae: string;
      settings: string;
    };
    profile: {
      tooltip: string;
      switchTournament: string;
      noProfiles: string;
      manageProfiles: string;
      defaultTournament: string;
      teamsCount: string;
      fixturesCount: string;
      switchedTo: string;
      switchFailed: string;
    };
    hudMode: {
      live: string;
      replay: string;
      backdropLabel: string;
      backdropStage: string;
      backdropDark: string;
      backdropAlpha: string;
      testPlayersAlive: string;
      testPlayersAliveActive: string;
      resetPlayersAliveTest: string;
    };
    csVersion: {
      both: string;
      bothShort: string;
      cs2: string;
      csgo: string;
      tooltip: string;
    };
    status: {
      offline: string;
      noObs: string;
      obsClients: string;
      obsTooltip: string;
      gsiLive: string;
      gsiIdle: string;
      gsiWaiting: string;
      gsiDisconnected: string;
    };
    actions: {
      forceSyncObs: string;
      exportDb: string;
      importDb: string;
      setupWizard: string;
      setupGuide: string;
      clearAllData: string;
      confirmClear: string;
      syncedObsToast: string;
      wsOfflineToast: string;
      exportedDbToast: string;
      exportFailedToast: string;
      invalidJsonToast: string;
      allClearedToast: string;
    };
    language: {
      quickButtonTitle: string;
      panelTitle: string;
      uiLanguageLabel: string;
      hudLanguageLabel: string;
    };
    overlay: {
      open: string;
      close: string;
      tooltipOpen: string;
      tooltipClose: string;
      desktopOnlyToast: string;
      openedToast: string;
      closedToast: string;
      failedToast: string;
    };
  };
  csVersionModal: {
    title: string;
    subtitle: string;
    closeAria: string;
    cs2Desc: string;
    csgoDesc: string;
    keyHint: string;
    useToday: string;
    applying: string;
    lastUsed: string;
    footerHint: string;
    showBoth: string;
    skip: string;
  };
  hudDisplay: {
    cardTitle: string;
    cardSubtitle: string;
    minimapMode: string;
    customMinimap: string;
    cutout: string;
    radarAutoZoom: string;
    radarAutoZoomHint: string;
    zoomSubtle: string;
    zoomPro: string;
    zoomTight: string;
    scoreboardWing: string;
    scoreboardWingHint: string;
    autoNameTag: string;
    noTagFullName: string;
    auto1v1Mode: string;
    auto1v1ModeHint: string;
    killfeedTags: string;
    killfeedTagsHint: string;
    showTeamTags: string;
    namesOnly: string;
    avatarPlaceholder: string;
    avatarPlaceholderHint: string;
    silhouette: string;
    teamLogoAccent: string;
    camPlaceholder: string;
    camPlaceholderHint: string;
    teamLogo: string;
    transparent: string;
    mapsPanelLogos: string;
    mapsPanelLogosHint: string;
    logoOriginal: string;
    logoWhite: string;
    logoBlack: string;
  };
  errorBoundary: {
    title: string;
    defaultMessage: string;
    resetAndReload: string;
  };
  languageSettings: {
    cardTitle: string;
    cardSubtitle: string;
    uiLanguageLabel: string;
    uiLanguageHint: string;
    hudLanguageLabel: string;
    hudLanguageHint: string;
    syncNote: string;
  };
  setupGuide: {
    eyebrow: string;
    title: string;
    subtitle: string;
    closeAria: string;
    tabQuickstart: string;
    tabTabs: string;
    tabConsole: string;
    step1Title: string;
    step1Desc: string;
    copyObsUrl: string;
    previewHud: string;
    copiedClipboard: string;
    step2Title: string;
    step2Desc: string;
    cs2PathLabel: string;
    csgoPathLabel: string;
    installToCs2: string;
    downloadCs2Cfg: string;
    downloadCsgoCfg: string;
    step3Title: string;
    step3Desc1: string;
    step3Desc2: string;
    openHlaeSetup: string;
    step4Title: string;
    step4Desc: string;
    killfeedSettingsBtn: string;
    copyCommand: string;
    copyFullPreset: string;
    tabsIntro: string;
    tabsUtilitiesNote: string;
    cs2RefEyebrow: string;
    cs2RefTitle: string;
    cs2RefBody1: string;
    cs2RefBody2: string;
    cs2LaunchFlagsLabel: string;
    cs2ToolsFlagsLabel: string;
    cs2MirvCmdLabel: string;
    csgoRefEyebrow: string;
    csgoRefTitle: string;
    csgoRefBody1: string;
    csgoRefBody2: string;
    csgoMirvCmdLabel: string;
    autoCvarsTitle: string;
    troubleshootingTitle: string;
    testBridgeBtn: string;
    gsiDiagnosticsBtn: string;
    troubleWatchQ: string;
    troubleWatchA: string;
    troubleKillfeedQ: string;
    troubleKillfeedA: string;
    troubleEraQ: string;
    troubleEraA: string;
    tabCards: {
      hudTitle: string;
      hudSubtitle: string;
      hudSubTabs: string;
      hudDesc: string;
      directorTitle: string;
      directorSubtitle: string;
      directorSubTabs: string;
      directorDesc: string;
      liveTitle: string;
      liveSubtitle: string;
      liveSubTabs: string;
      liveDesc: string;
      matchTitle: string;
      matchSubtitle: string;
      matchSubTabs: string;
      matchDesc: string;
      eventTitle: string;
      eventSubtitle: string;
      eventSubTabs: string;
      eventDesc: string;
      teamsTitle: string;
      teamsSubtitle: string;
      teamsSubTabs: string;
      teamsDesc: string;
      themeTitle: string;
      themeSubtitle: string;
      themeSubTabs: string;
      themeDesc: string;
      hlaeTitle: string;
      hlaeSubtitle: string;
      hlaeSubTabs: string;
      hlaeDesc: string;
      settingsTitle: string;
      settingsSubtitle: string;
      settingsSubTabs: string;
      settingsDesc: string;
    };
  };
  settings: {
    pageTitle: string;
    pageSubtitle: string;
    tabs: {
      general: string;
      all: string;
      observer: string;
      bridge: string;
      killfeed: string;
      gsi: string;
      diagnostics: string;
    };
    general: {
      obsSourceTitle: string;
      serverUrlLabel: string;
      obsUrlLabel: string;
      activeGameLabel: string;
      switchGameBtn: string;
      automationTitle: string;
      autoSyncAvatarsLabel: string;
      autoSyncStatsLabel: string;
      socketLabel: string;
      lastHeartbeatLabel: string;
      awaitingHeartbeat: string;
      gsiConfigTitle: string;
      endpointLabel: string;
      consoleLabel: string;
      removeBgConnected: string;
      removeBgNotConfigured: string;
      removeBgPlaceholder: string;
      removeBgHint: string;
    };
    observerTitle: string;
    observerSubtitle: string;
    observerModes: {
      off: string;
      suggest: string;
      auto: string;
    };
    biasOptions: {
      both: string;
      ct: string;
      t: string;
    };
    observerUi: {
      takeControlNow: string;
      observerModeLabel: string;
      directorPresetLabel: string;
      customBadge: string;
      teamBiasOptionsLabel: string;
      freezetimeCam: string;
      matchPauseCam: string;
      stackCams: string;
      autoXray: string;
      utilityThrows: string;
      combatLock: string;
    };
    bridgeTitle: string;
    bridgeSubtitle: string;
    bridgeUi: {
      localNetconTitle: string;
      serverRconTitle: string;
      netconConnected: string;
      netconWaiting: string;
      rconReady: string;
      rconStandby: string;
      transportLabel: string;
      detectedGsiLabel: string;
      takeControl: string;
      targetGameLabel: string;
      netconPortLabel: string;
      rconHostLabel: string;
      rconPortLabel: string;
      commandEndpointLabel: string;
      dispatchDelayLabel: string;
      rconPasswordLabel: string;
      observerSteamIdLabel: string;
      relayCmdLabel: string;
      viewPlugin: string;
      hidePlugin: string;
      copyPlugin: string;
      testing: string;
      saving: string;
    };
    saveBridgeBtn: string;
    testNetconBtn: string;
    testRconBtn: string;
    killfeedTitle: string;
    killfeedSubtitle: string;
    killfeedUi: {
      refreshFeeds: string;
      engineActive: string;
      enginePaused: string;
      connected: string;
      listening: string;
      tailing: string;
      waitingFile: string;
      receiving: string;
      standby: string;
      streaming: string;
      sendToGame: string;
      sending: string;
      enableTailer: string;
      disableTailer: string;
      autoListenOn: string;
      autoListenOff: string;
      consoleLogPathLabel: string;
      rowDurationLabel: string;
      maxRowsLabel: string;
      testKillfeedLabel: string;
      useCustomKillfeed: string;
      teamTagsBeforeNames: string;
      hideDeathnotices: string;
      fallbackNative: string;
      recentLogLines: string;
    };
    diagnosticsUi: {
      subtitle: string;
      socketBridge: string;
      gsiEndpoint: string;
      packetsCached: string;
      entriesUnit: string;
      feedHeader: string;
      playersCount: string;
      agoSec: string;
    };
    saveKillfeedBtn: string;
    clearKillfeedBtn: string;
    gsiCardTitle: string;
    removeBgSectionTitle: string;
    autoRemoveBgLabel: string;
    resetAllTitle: string;
    resetAllBtn: string;
    confirmResetBtn: string;
    saveBar: {
      saveSettingsBtn: string;
      savingBtn: string;
      discardBtn: string;
      unsavedChanges: string;
      allSaved: string;
      savedToast: string;
      saveErrorToast: string;
      modalTitle: string;
      modalMessage: string;
      saveAndLeaveBtn: string;
      discardAndLeaveBtn: string;
      stayBtn: string;
    };
  };
  director: {
    tabs: {
      scenes: string;
      observer: string;
      controls: string;
      audio: string;
    };
    sceneTabs: {
      switcher: string;
      sceneComposer: string;
      announcement: string;
      champions: string;
      mvp: string;
      breakBroll: string;
    };
    audioTabs: {
      music: string;
      stingers: string;
    };
    sceneSwitcherTitle: string;
    activeSceneBadge: string;
    hudComponentsTitle: string;
    broadcastControlsTitle: string;
    breakBrollTitle: string;
    musicDeckTitle: string;
    stingersTitle: string;
    announcementTitle: string;
    championsTitle: string;
    tournamentMvpTitle: string;
    showOnHud: string;
    hideOverlay: string;
    returnToLiveHud: string;
    swapSidesBtn: string;
    trackNamePlaceholder: string;
    trackAuthorPlaceholder: string;
  };
  live: {
    tabs: {
      roster: string;
      demo: string;
      debug: string;
    };
    title: string;
    subtitle: string;
    commitStatsBtn: string;
    resetLedgerBtn: string;
    confirmResetBtn: string;
    autoSyncLabel: string;
    importAllUnregistered: string;
    registerPlayer: string;
    playersRegistered: string;
    altOrNameMatched: string;
    unregisteredNotice: string;
    awaitingGsi: string;
    watchCam: string;
    demoTabs: {
      overview: string;
      players: string;
      rounds: string;
      combat: string;
      utility: string;
      telemetry: string;
      smartObserver: string;
    };
    demoTitle: string;
    noDemoParsed: string;
    parseDemoBtn: string;
  };
  match: {
    tabs: {
      setup: string;
      veto: string;
      styles: string;
      scanner: string;
    };
    pageTitle: string;
    matchSetupTitle: string;
    teamASideLabel: string;
    teamBSideLabel: string;
    swapSidesBtn: string;
    liveOnHudBadge: string;
    activeMatchBannerDesc: string;
    createSwitchFixturesBtn: string;
    seriesFormatLabel: string;
    rulesFormatLabel: string;
    mr12Label: string;
    mr15Label: string;
    assignSlotsBtn: string;
    hudComponentsTitle: string;
    showAllBtn: string;
    hideAllBtn: string;
    hudElements: {
      scoreboard: string;
      playerCards: string;
      focusedPlayer: string;
      radar: string;
      topRight: string;
      killfeed: string;
      lowerThird: string;
    };
    pauseModes: {
      off: string;
      techPause: string;
      tacticalPause: string;
      adminPause: string;
      timeout: string;
    };
    lowerThirdHeadline: string;
    lowerThirdSubtext: string;
    vetoTitle: string;
    scannerTitle: string;
    scannerSubtitle: string;
    scannerEmpty: string;
    scannerInDb: string;
    scannerAltIdMatch: string;
    scannerNameMatch: string;
    scannerSaveAltId: string;
    scannerRegisterBtn: string;
    scannerImportAll: string;
  };
  tournament: {
    tabs: {
      profiles: string;
      event: string;
      fixtures: string;
      groups: string;
      architect: string;
    };
    pageTitle: string;
    eventMetadataTitle: string;
    mapPoolTitle: string;
    groupsTitle: string;
    architectTitle: string;
    profilesTitle: string;
    fixturesPageTitle: string;
    fixturesTabs: {
      list: string;
      add: string;
      edit: string;
      scene: string;
    };
    scheduleTitle: string;
    addFixtureTitle: string;
    editFixtureTitle: string;
    matchupsSceneTitle: string;
    noFixtures: string;
  };
  teams: {
    tabs: {
      teams: string;
      roster: string;
    };
    pageTitle: string;
    pageSubtitle: string;
    registeredTeamsTitle: string;
    addTeamTitle: string;
    editTeamTitle: string;
    teamNameLabel: string;
    teamTagLabel: string;
    broadcastNameLabel: string;
    teamLogoLabel: string;
    linkLogosBtn: string;
    linkLogosToast: string;
    saveTeamBtn: string;
    createTeamBtn: string;
    noTeams: string;
  };
  players: {
    pageTitle: string;
    pageSubtitle: string;
    directoryTitle: string;
    searchPlaceholder: string;
    addPlayerTitle: string;
    editPlayerTitle: string;
    primarySteamIdLabel: string;
    altSteamIdsLabel: string;
    altSteamIdsHint: string;
    addAltIdBtn: string;
    aliasLabel: string;
    realNameLabel: string;
    teamLabel: string;
    roleLabel: string;
    countryLabel: string;
    avatarLabel: string;
    autoSyncSteamAvatars: string;
    fetchAvatarBtn: string;
    linkAvatarsBtn: string;
    savePlayerBtn: string;
    createPlayerBtn: string;
    csvImportTitle: string;
    altIdBadge: string;
  };
  theme: {
    tabs: {
      all: string;
      colors: string;
      opacity: string;
      fonts: string;
      backgrounds: string;
      logos: string;
      identity: string;
    };
    pageTitle: string;
    pageSubtitle: string;
    colorsTitle: string;
    fontsTitle: string;
    backgroundsTitle: string;
    logosTitle: string;
    identityTitle: string;
    exportThemeBtn: string;
    importThemeBtn: string;
    resetThemeBtn: string;
  };
  hlae: {
    tabs: {
      all: string;
      setup: string;
      xray: string;
      names: string;
      campath: string;
    };
    pageTitle: string;
    pageSubtitle: string;
    installerTitle: string;
    launchCsBtn: string;
    xrayTitle: string;
    namesTitle: string;
    campathTitle: string;
    autoKillfeedNotice: string;
  };
  welcomeWizard: {
    eyebrow: string;
    title: string;
    subtitle: string;
    closeAria: string;
    step1Label: string;
    step2Label: string;
    step3Label: string;
    languageLabel: string;
    editionLabel: string;
    cs2Desc: string;
    csgoDesc: string;
    bothTitle: string;
    bothDesc: string;
    detectTitle: string;
    detectDesc: string;
    scanSteamBtn: string;
    scanningLabel: string;
    detectUnavailable: string;
    installFailed: string;
    installedToast: string;
    statusSynced: string;
    statusNeedsUpdate: string;
    statusReady: string;
    reinstallBtn: string;
    installBtn: string;
    noneDetectedTitle: string;
    noneDetectedDesc: string;
    customPathLabel: string;
    installHereBtn: string;
    separatePcHint: string;
    downloadCfgBtn: string;
    obsTitle: string;
    copyObsBtn: string;
    obsHint: string;
    tip1Title: string;
    tip1Desc: string;
    tip2Title: string;
    tip2Desc: string;
    tip3Title: string;
    tip3Desc: string;
    footerNote: string;
    backBtn: string;
    continueBtn: string;
    createMatchBtn: string;
    startBtn: string;
  };
  smartObserverTags: {
    DEFUSING: string;
    PLANTING: string;
    FIRING: string;
    'IN COMBAT': string;
    'HOT HAND': string;
    PEEKING: string;
    FLANK: string;
    ENTRY: string;
    'UTIL LINEUP': string;
    'UTIL THROW': string;
    'UTIL EXEC': string;
    CLUTCH: string;
    DUEL: string;
    'AIM LOCK': string;
    MULTIKILL: string;
    HERO: string;
    AWP: string;
    BOMB: string;
    RETAKE: string;
    TRADE: string;
    CROSSFIRE?: string;
    MOMENTUM?: string;
    'MAP CTRL'?: string;
    STACK: string;
    'LOW HP': string;
    RELOAD: string;
    SMOKED: string;
    SAVING: string;
    PINNED: string;
  };
}

export interface HudTranslationCatalog {
  scoreboard: {
    warmup: string;
    timeout: string;
    roundLabel: string; // template: "Round {round}"
    winsThe: string;
    roundUpper: string;
    winsTheMatch: string; // template: "{team} WINS THE MATCH"
    matchDraw: string;
    overtimeNumber: string; // template: "Overtime #{num}"
    firstTo: string; // template: "First to {score}"
    bombUpper: string;
    explodedUpper: string;
    defusedUpper: string;
    siteUpper: string;
    matchPausedUpper: string;
    matchUpper: string;
    seriesUpper: string;
    mapUpper: string;
    championshipUpper: string;
    pointUpper: string;
    isPlantingUpper: string;
    isDefusingUpper: string;
    defuseKitAria: string;
    tacticalTimeoutUpper: string;
    usedCount: string; // template: "USED {used}/{max}"
    terroristFallback: string;
    counterTerroristFallback: string;
    equipValueShort: string;
  };
  minimap: {
    playingOn: string; // template: "Playing on {map}"
    pickedBy: string; // template: "Picked by {team}"
    decider: string;
    obsCutout: string;
  };
  utility: {
    noun: string;
    no: string;
    low: string;
    good: string;
    great: string;
  };
  overlays: {
    playersAlive: string;
    clutchSituation: string;
    vs: string;
    impactPlayer: string;
    kills: string;
    damage: string;
    adr: string;
    roundUpper: string; // template: "ROUND {round}"
    playing: string;
    decider: string;
    pickedByTooltip: string;
    mapWinnerTooltip: string;
    mapScoreTooltip: string;
  };
  timeout: {
    timeout: string;
    pause: string;
    adminPause: string;
    technicalPause: string;
    equipmentValue: string;
    lossBonus: string;
  };
  pauseBug: {
    techTop: string;
    techBottom: string;
    tacticalTop: string;
    tacticalBottom: string;
    adminTop: string;
    adminBottom: string;
    timeoutTop: string;
    timeoutBottom: string;
  };
  scenes: {
    startingSoon: string;
    thanksForWatching: string;
    mapVeto: string;
    standings: string;
    bracket: string;
    fixtures: string;
    champions: string;
    championsExcl: string;
    tournamentMvp: string;
    matchSummary: string;
    seriesWinner: string;
    playerStats: string;
    teamStats: string;
    matchup: string;
    headToHead: string;
    postMap: string;
    postMatch: string;
    tournamentInfo: string;
    nextMatch: string;
    live: string;
    finished: string;
    upcoming: string;
    ban: string;
    pick: string;
    decider: string;
    noPlayerStatsRecorded: string;
    configureFixturesHint: string;
    forfeited: string;
    defaultWin: string;
    justPlayed: string;
    nowPlaying: string;
    noTrackSelected: string;
    mapMvp: string;
    mapNumber: string; // template: "MAP {num}"
    nextUp: string;
    scheduledCount: string; // template: "{count} SCHEDULED"
    seeYouNextDay: string;
    tbd: string;
    vs: string;
  };
}

export interface StageXTranslations {
  ui: UiTranslationCatalog;
  hud: HudTranslationCatalog;
}
