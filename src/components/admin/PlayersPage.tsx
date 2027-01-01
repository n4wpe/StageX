import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  CheckCircle2,
  ClipboardPaste,
  Copy,
  Crop,
  Download,
  Loader2,
  Pencil,
  RefreshCw,
  Search,
  Sparkles,
  Trash2,
  Upload,
  User,
  UserPlus,
  Video,
  Wand2,
  XCircle,
} from 'lucide-react';
import { useStageX } from '../../context/StageXContext';
import { useUiTranslation } from '../../context/LanguageContext';
import type {
  PlayerAvatarFraming,
  PlayerCtSideSubrole,
  PlayerMetadata,
  PlayerTSideSubrole,
} from '../../types/stagex';
import { LiveGsiPlayerScanner } from '../shared/LiveGsiPlayerScanner';
import { CsvRosterImportBar } from '../shared/CsvRosterImportBar';
import { DemoPlayerRosterImporter } from '../shared/DemoPlayerRosterImporter';
import { DraftInput } from '../shared/DraftInput';
import { CountrySelectorDropdown } from '../shared/CountrySelectorDropdown';
import { PlayerAvatar } from '../shared/PlayerAvatar';
import { AvatarFramingEditor } from './AvatarFramingEditor';
import {
  normalizeClipboardImageBlob,
  useScopedClipboardPaste,
} from '../../utils/clipboardImagePaste';
import { normalizeCountryCode } from '../../utils/flagsApiCountries';
import {
  persistDataUrlIfNeeded,
  persistImageBlobOrFallback,
  persistSvgMarkupOrFallback,
  renameLinkedUploadOnServer,
  resolveLinkedUploadUrlFromServer,
} from '../../utils/mediaUpload';
import {
  normalizeAdditionalSteamId64s,
  parseAdditionalSteamIdInput,
} from '../../utils/playerMatcher';
import {
  DEFAULT_PLAYER_ROLE,
  PLAYER_CT_SUBROLES,
  PLAYER_ROLE_GROUPS,
  PLAYER_T_SUBROLES,
  formatPlayerRoleDisplay,
  normalizeRoleForEditor,
} from '../../utils/playerRoles';
import {
  isBlobLikelySvg,
  isSvgUrlPath,
  looksLikeSvgText,
} from '../../utils/svgSanitizer';
import {
  REMOVE_BG_CONFIG_EVENT,
  fetchRemoveBgServerStatus,
  getAutoRemoveBgPreference,
  isRemoveBgConfigured,
  removeBackgroundFromImage,
  setAutoRemoveBgPreference,
} from '../../utils/removeBg';
import { resolveNextPlayerAfterEdit } from '../../utils/stagexLogic';
import {
  DEFAULT_VDO_NINJA_ROOM,
  buildVdoNinjaPushUrl,
  generatePlayerVdoNinjaLinks,
  generateVdoNinjaRoomAssignments,
  normalizeVdoNinjaEmbedUrl,
  parseVdoNinjaInput,
} from '../../utils/vdoNinja';
import { interpolate } from '../../i18n/translations';

export function PlayersPage({ embedded = false }: { embedded?: boolean }) {
  const {
    teams,
    players,
    matchConfig,
    upsertPlayer,
    upsertPlayersBatch,
    deletePlayer,
    clearAllPlayers,
    sharedPreferences,
    updateSharedPreferences,
  } = useStageX();
  const { ui, tr } = useUiTranslation();

  const [searchQuery, setSearchQuery] = useState('');
  const [teamFilter, setTeamFilter] = useState<string>('ALL');
  const [rosterSubView, setRosterSubView] = useState<'directory' | 'scanner' | 'demo'>('directory');

  const [editingSteamId, setEditingSteamId] = useState<string | null>(null);
  const [steamId64, setSteamId64] = useState('');
  const [additionalSteamId64s, setAdditionalSteamId64s] = useState<string[]>([]);
  const [altSteamIdInput, setAltSteamIdInput] = useState('');
  const [alias, setAlias] = useState('');
  const [realName, setRealName] = useState('');
  const [playerTeamId, setPlayerTeamId] = useState('');
  const [role, setRole] = useState<PlayerMetadata['role']>(DEFAULT_PLAYER_ROLE);
  const [tSubrole, setTSubrole] = useState<PlayerTSideSubrole | ''>('');
  const [ctSubrole, setCtSubrole] = useState<PlayerCtSideSubrole | ''>('');
  const [country, setCountry] = useState('');
  const [avatarUrl, setAvatarUrl] = useState('');
  const [avatarFraming, setAvatarFraming] = useState<PlayerAvatarFraming | undefined>(undefined);
  const [isFramingEditorOpen, setIsFramingEditorOpen] = useState(false);
  const [vdoNinjaUrl, setVdoNinjaUrl] = useState('');
  const [vdoRoomName, setVdoRoomName] = useState(DEFAULT_VDO_NINJA_ROOM);
  const [copiedPushKey, setCopiedPushKey] = useState<string | null>(null);
  const copiedPushTimerRef = useRef<number | null>(null);
  const [autoRemoveBgOnUpload, setAutoRemoveBgOnUpload] = useState<boolean>(
    () => sharedPreferences.autoRemoveBgOnUpload ?? getAutoRemoveBgPreference(),
  );
  const [serverRemoveBgConfigured, setServerRemoveBgConfigured] = useState(false);
  const [removeBgConfigVersion, setRemoveBgConfigVersion] = useState(0);
  const [isRemovingBg, setIsRemovingBg] = useState(false);
  const [isAvatarDragOver, setIsAvatarDragOver] = useState(false);
  const [avatarNotice, setAvatarNotice] = useState<{ type: 'info' | 'error'; text: string } | null>(
    null,
  );
  const [isSavingPlayer, setIsSavingPlayer] = useState(false);
  const [playerError, setPlayerError] = useState('');
  const [confirmClearAll, setConfirmClearAll] = useState(false);
  const [fetchingSteamId, setFetchingSteamId] = useState<string | null>(null);
  const [isSyncingAllSteamAvatars, setIsSyncingAllSteamAvatars] = useState(false);
  const [autoSyncSteamAvatars, setAutoSyncSteamAvatars] = useState<boolean>(
    () => sharedPreferences.autoSyncSteamAvatars,
  );
  const [fetchedSteamPersona, setFetchedSteamPersona] = useState<string | null>(null);
  const [avatarPreviewRev, setAvatarPreviewRev] = useState<Record<string, number>>({});
  const [steamToast, setSteamToast] = useState<{
    type: 'success' | 'error' | 'info';
    text: string;
  } | null>(null);
  const steamToastTimerRef = useRef<number | null>(null);
  const lastAutoFetchedFormIdRef = useRef<string | null>(null);
  const knownPlayerIdsRef = useRef<Set<string>>(
    new Set(players.map((p) => p.steamId64.trim()).filter(Boolean)),
  );
  const autoSyncedDirectoryIdsRef = useRef<Set<string>>(new Set());
  const playerRowRefs = useRef<Map<string, HTMLTableRowElement>>(new Map());
  const editFormRef = useRef<HTMLElement | null>(null);
  const avatarFileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    setAutoSyncSteamAvatars(sharedPreferences.autoSyncSteamAvatars);
  }, [sharedPreferences.autoSyncSteamAvatars]);

  useEffect(() => {
    setAutoRemoveBgOnUpload(sharedPreferences.autoRemoveBgOnUpload);
    setAutoRemoveBgPreference(sharedPreferences.autoRemoveBgOnUpload);
  }, [sharedPreferences.autoRemoveBgOnUpload]);

  const toggleAutoSyncSteamAvatars = () => {
    const next = !autoSyncSteamAvatars;
    setAutoSyncSteamAvatars(next);
    updateSharedPreferences({ autoSyncSteamAvatars: next });
    try {
      window.localStorage.setItem('stagex_auto_sync_steam_avatars_v1', String(next));
    } catch {
      // Ignore storage restrictions
    }
  };

  const showSteamToast = (type: 'success' | 'error' | 'info', text: string) => {
    setSteamToast({ type, text });
    if (steamToastTimerRef.current !== null) {
      window.clearTimeout(steamToastTimerRef.current);
    }
    steamToastTimerRef.current = window.setTimeout(() => {
      setSteamToast(null);
      steamToastTimerRef.current = null;
    }, 5000);
  };

  useEffect(() => {
    return () => {
      if (steamToastTimerRef.current !== null) {
        window.clearTimeout(steamToastTimerRef.current);
      }
      if (copiedPushTimerRef.current !== null) {
        window.clearTimeout(copiedPushTimerRef.current);
      }
    };
  }, []);

  const copyTextToClipboard = async (text: string): Promise<boolean> => {
    if (!text) return false;
    try {
      if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
        await navigator.clipboard.writeText(text);
        return true;
      }
    } catch {
      // Fallback below
    }
    try {
      const textarea = document.createElement('textarea');
      textarea.value = text;
      textarea.setAttribute('readonly', '');
      textarea.style.position = 'fixed';
      textarea.style.opacity = '0';
      document.body.appendChild(textarea);
      textarea.select();
      const copied = document.execCommand('copy');
      document.body.removeChild(textarea);
      return copied;
    } catch {
      return false;
    }
  };

  const handleCopyPlayerPushLink = async (
    rawUrl: string | undefined,
    playerAlias: string,
    copyKey: string,
  ) => {
    const pushUrl = buildVdoNinjaPushUrl(rawUrl, {
      defaultRoom: vdoRoomName,
      label: playerAlias,
    });
    if (!pushUrl) {
      showSteamToast(
        'error',
        `Enter a valid VDO.Ninja link or Stream ID for ${playerAlias || 'this player'} first.`,
      );
      return;
    }
    const ok = await copyTextToClipboard(pushUrl);
    if (ok) {
      setCopiedPushKey(copyKey);
      if (copiedPushTimerRef.current !== null) {
        window.clearTimeout(copiedPushTimerRef.current);
      }
      copiedPushTimerRef.current = window.setTimeout(() => {
        setCopiedPushKey(null);
        copiedPushTimerRef.current = null;
      }, 2200);
      showSteamToast(
        'success',
        `Copied VDO.Ninja Player Push Link for ${playerAlias || 'player'} — send directly to their browser.`,
      );
    } else {
      showSteamToast('error', 'Clipboard copy was blocked by the browser.');
    }
  };

  const handleCopyPlayerViewLink = async (
    rawUrl: string | undefined,
    playerAlias: string,
    copyKey: string,
  ) => {
    const viewUrl = normalizeVdoNinjaEmbedUrl(rawUrl, vdoRoomName);
    if (!viewUrl) {
      showSteamToast(
        'error',
        `Enter a valid VDO.Ninja link or Stream ID for ${playerAlias || 'this player'} first.`,
      );
      return;
    }
    const ok = await copyTextToClipboard(viewUrl);
    if (ok) {
      setCopiedPushKey(copyKey);
      if (copiedPushTimerRef.current !== null) {
        window.clearTimeout(copiedPushTimerRef.current);
      }
      copiedPushTimerRef.current = window.setTimeout(() => {
        setCopiedPushKey(null);
        copiedPushTimerRef.current = null;
      }, 2200);
      showSteamToast(
        'success',
        interpolate(ui.players.vdoCopiedViewToast, {
          player: playerAlias || 'player',
        }),
      );
    } else {
      showSteamToast('error', 'Clipboard copy was blocked by the browser.');
    }
  };

  const handleGenerateVdoNinjaRoomLinks = () => {
    if (players.length === 0) {
      showSteamToast('error', 'Add players to the roster before generating VDO.Ninja room links.');
      return;
    }

    const assignments = generateVdoNinjaRoomAssignments(players, {
      roomName: vdoRoomName,
      teamAId: matchConfig.teamAId,
      teamBId: matchConfig.teamBId,
      maxPlayers: 10,
    });
    if (assignments.length === 0) return;

    const bySteamId = new Map(assignments.map((a) => [a.steamId64, a]));
    const updatedPlayers: PlayerMetadata[] = [];
    for (const player of players) {
      const assigned = bySteamId.get(player.steamId64);
      if (!assigned) continue;
      updatedPlayers.push({
        ...player,
        vdoNinjaUrl: assigned.viewUrl,
      });
    }

    upsertPlayersBatch(updatedPlayers);

    if (editingSteamId) {
      const editedAssigned = bySteamId.get(editingSteamId);
      if (editedAssigned) {
        setVdoNinjaUrl(editedAssigned.viewUrl);
      }
    }

    const activeRoom = assignments[0].room;
    showSteamToast(
      'success',
      `Generated clean VDO.Ninja room links (${activeRoom}) for ${updatedPlayers.length} player${updatedPlayers.length === 1 ? '' : 's'}. Use "Copy Player Push Link" to send each player their camera link.`,
    );
  };

  const resolvePreviewAvatarUrl = (url: string | undefined, targetSteamId: string): string => {
    const clean = (url ?? '').trim();
    if (!clean) return '';
    const rev = avatarPreviewRev[targetSteamId];
    if (!rev || !clean.startsWith('/uploads/')) return clean;
    const sep = clean.includes('?') ? '&' : '?';
    return `${clean}${sep}v=${rev}`;
  };

  useEffect(() => {
    let active = true;
    const syncRemoveBgConfig = () => {
      setAutoRemoveBgOnUpload(sharedPreferences.autoRemoveBgOnUpload ?? getAutoRemoveBgPreference());
      setRemoveBgConfigVersion((v) => v + 1);
      void fetchRemoveBgServerStatus().then((status) => {
        if (active) {
          setServerRemoveBgConfigured(status.configured);
        }
      });
    };
    syncRemoveBgConfig();
    window.addEventListener(REMOVE_BG_CONFIG_EVENT, syncRemoveBgConfig);
    return () => {
      active = false;
      window.removeEventListener(REMOVE_BG_CONFIG_EVENT, syncRemoveBgConfig);
    };
  }, [sharedPreferences.autoRemoveBgOnUpload]);

  const removeBgReady = useMemo(
    () => isRemoveBgConfigured(serverRemoveBgConfigured),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [serverRemoveBgConfigured, removeBgConfigVersion],
  );

  const teamMap = useMemo(() => new Map(teams.map((t) => [t.id, t])), [teams]);

  const filteredPlayers = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return players.filter((p) => {
      if (teamFilter === 'UNASSIGNED') {
        if (p.teamId && teamMap.has(p.teamId)) return false;
      } else if (teamFilter !== 'ALL' && p.teamId !== teamFilter) {
        return false;
      }
      if (!q) return true;
      return (
        p.alias.toLowerCase().includes(q) ||
        p.realName.toLowerCase().includes(q) ||
        p.steamId64.includes(q) ||
        (p.additionalSteamId64s ?? []).some((id) => id.includes(q)) ||
        formatPlayerRoleDisplay(p.role).toLowerCase().includes(q) ||
        (p.tSubrole ?? '').toLowerCase().includes(q) ||
        (p.ctSubrole ?? '').toLowerCase().includes(q)
      );
    });
  }, [players, searchQuery, teamFilter, teamMap]);

  const resetForm = () => {
    setEditingSteamId(null);
    setSteamId64('');
    setAdditionalSteamId64s([]);
    setAltSteamIdInput('');
    setAlias('');
    setRealName('');
    setPlayerTeamId('');
    setRole(DEFAULT_PLAYER_ROLE);
    setTSubrole('');
    setCtSubrole('');
    setCountry('');
    setAvatarUrl('');
    setAvatarFraming(undefined);
    setIsFramingEditorOpen(false);
    setVdoNinjaUrl('');
    setAvatarNotice(null);
    setFetchedSteamPersona(null);
    lastAutoFetchedFormIdRef.current = null;
    setPlayerError('');
  };

  const handleEditPlayer = (player: PlayerMetadata) => {
    setEditingSteamId(player.steamId64);
    setSteamId64(player.steamId64);
    setAdditionalSteamId64s(
      normalizeAdditionalSteamId64s(player.additionalSteamId64s, player.steamId64),
    );
    setAltSteamIdInput('');
    setAlias(player.alias);
    setRealName(player.realName);
    setPlayerTeamId(player.teamId && teamMap.has(player.teamId) ? player.teamId : '');
    setRole(normalizeRoleForEditor(player.role));
    setTSubrole(player.tSubrole ?? '');
    setCtSubrole(player.ctSubrole ?? '');
    setCountry(normalizeCountryCode(player.countryCode ?? player.country));
    setAvatarUrl(player.avatarUrl ?? '');
    setAvatarFraming(player.avatarFraming);
    setVdoNinjaUrl(player.vdoNinjaUrl ?? '');
    setAvatarNotice(null);
    setFetchedSteamPersona(null);
    // Avoid re-fetching when opening an existing player who already has an avatar
    lastAutoFetchedFormIdRef.current = player.avatarUrl?.trim() ? player.steamId64.trim() : null;
    setPlayerError('');
  };

  const handleSaveAvatarFraming = (nextFraming: PlayerAvatarFraming | undefined) => {
    setAvatarFraming(nextFraming);
    if (!editingSteamId) return;
    const existing = players.find((p) => p.steamId64 === editingSteamId);
    if (!existing) return;
    const updated: PlayerMetadata = { ...existing };
    if (nextFraming) {
      updated.avatarFraming = nextFraming;
    } else {
      delete updated.avatarFraming;
    }
    upsertPlayer(updated, editingSteamId);
    showSteamToast(
      'success',
      nextFraming
        ? tr(
            `Saved focus card framing for ${existing.alias}`,
            `已保存 ${existing.alias} 的聚焦卡片构图`,
          )
        : tr(
            `Reset focus card framing to default for ${existing.alias}`,
            `已恢复 ${existing.alias} 的默认聚焦卡片构图`,
          ),
    );
  };

  const handleSyncAvatarFramingToPlayers = (
    targetSteamIds: string[],
    nextFraming: PlayerAvatarFraming | undefined,
  ) => {
    const idSet = new Set(targetSteamIds);
    const updates: PlayerMetadata[] = [];
    for (const p of players) {
      if (!idSet.has(p.steamId64)) continue;
      const copy: PlayerMetadata = { ...p };
      if (nextFraming) {
        copy.avatarFraming = nextFraming;
      } else {
        delete copy.avatarFraming;
      }
      updates.push(copy);
    }
    if (updates.length > 0) {
      upsertPlayersBatch(updates);
    }
  };

  const handleFetchSteamAvatar = async (
    targetSteamIdRaw: string,
    mode: 'form' | 'row' = 'form',
  ) => {
    const cleanId = targetSteamIdRaw.trim();
    if (!/^\d{17}$/.test(cleanId)) {
      const msg = 'Enter a valid 17-digit SteamID64 before fetching a Steam avatar.';
      if (mode === 'form') {
        setAvatarNotice({ type: 'error', text: msg });
      }
      showSteamToast('error', msg);
      return;
    }

    if (fetchingSteamId || isSyncingAllSteamAvatars) return;
    setFetchingSteamId(cleanId);
    if (mode === 'form') {
      setAvatarNotice(null);
      setFetchedSteamPersona(null);
    }

    try {
      const res = await fetch('/api/players/fetch-steam-avatar', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ steamid64: cleanId }),
      });
      const data = (await res.json().catch(() => null)) as {
        ok?: boolean;
        avatarUrl?: string;
        personaName?: string | null;
        playerUpdated?: boolean;
        error?: string;
      } | null;

      if (!res.ok || !data?.ok || !data.avatarUrl) {
        throw new Error(data?.error || `Steam avatar fetch failed (HTTP ${res.status}).`);
      }

      const nowRev = Date.now();
      setAvatarPreviewRev((prev) => ({ ...prev, [cleanId]: nowRev }));

      if (mode === 'form' || editingSteamId === cleanId || steamId64.trim() === cleanId) {
        setAvatarUrl(data.avatarUrl);
        if (data.personaName) {
          if (!alias.trim()) {
            setAlias(data.personaName);
            setFetchedSteamPersona(null);
          } else if (alias.trim() !== data.personaName) {
            setFetchedSteamPersona(data.personaName);
          }
        }
        setAvatarNotice({
          type: 'info',
          text: data.personaName
            ? `Saved Steam avatar for ${data.personaName} (${data.avatarUrl}).`
            : `Saved Steam avatar (${data.avatarUrl}).`,
        });
      }

      showSteamToast(
        'success',
        data.personaName
          ? `Fetched Steam avatar for ${data.personaName}.`
          : `Fetched Steam avatar for ${cleanId}.`,
      );
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Failed to fetch Steam avatar.';
      if (mode === 'form') {
        setAvatarNotice({ type: 'error', text: message });
      }
      showSteamToast('error', message);
    } finally {
      setFetchingSteamId(null);
    }
  };

  const handleSyncAllSteamAvatars = async (targetSteamIds?: string[]) => {
    if (isSyncingAllSteamAvatars || fetchingSteamId) return;
    const requestedIds = Array.isArray(targetSteamIds)
      ? targetSteamIds.map((id) => id.trim()).filter((id) => /^\d{17}$/.test(id))
      : null;
    const validPlayers = players.filter((p) => {
      const clean = p.steamId64.trim();
      if (!/^\d{17}$/.test(clean)) return false;
      if (requestedIds && !requestedIds.includes(clean)) return false;
      return true;
    });
    if (validPlayers.length === 0 && (!requestedIds || requestedIds.length === 0)) {
      if (!requestedIds) {
        showSteamToast('info', 'No players with valid 17-digit SteamID64s to sync.');
      }
      return;
    }

    setIsSyncingAllSteamAvatars(true);
    try {
      const res = await fetch('/api/players/sync-all-steam-avatars', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(requestedIds ? { steamIds: requestedIds } : {}),
      });
      const data = (await res.json().catch(() => null)) as {
        ok?: boolean;
        total?: number;
        syncedCount?: number;
        failedCount?: number;
        results?: Array<{ steamId64: string; ok: boolean; avatarUrl?: string }>;
        error?: string;
      } | null;

      if (!res.ok || !data?.ok) {
        throw new Error(data?.error || `Batch Steam sync failed (HTTP ${res.status}).`);
      }

      const nowRev = Date.now();
      const revUpdates: Record<string, number> = {};
      for (const item of data.results ?? []) {
        if (item.ok) {
          revUpdates[item.steamId64] = nowRev;
          if (
            (editingSteamId === item.steamId64 || steamId64.trim() === item.steamId64) &&
            item.avatarUrl
          ) {
            setAvatarUrl(item.avatarUrl);
          }
        }
      }
      if (Object.keys(revUpdates).length > 0) {
        setAvatarPreviewRev((prev) => ({ ...prev, ...revUpdates }));
      }

      const synced = data.syncedCount ?? 0;
      const total = data.total ?? (requestedIds ? requestedIds.length : validPlayers.length);
      const failed = data.failedCount ?? 0;
      if (failed > 0 && synced === 0) {
        showSteamToast('error', `Could not sync Steam avatars (${failed} failed).`);
      } else if (failed > 0) {
        showSteamToast('info', `Synced ${synced}/${total} Steam avatars (${failed} unavailable).`);
      } else {
        showSteamToast('success', `Synced ${synced}/${total} Steam avatars.`);
      }
    } catch (err) {
      showSteamToast(
        'error',
        err instanceof Error ? err.message : 'Failed to sync Steam avatars.',
      );
    } finally {
      setIsSyncingAllSteamAvatars(false);
    }
  };

  // Trigger A: Auto-fetch when typing/pasting a new valid 17-digit SteamID64 into the form
  useEffect(() => {
    if (!autoSyncSteamAvatars) return;
    const cleanId = steamId64.trim();
    if (!/^\d{17}$/.test(cleanId)) return;
    if (lastAutoFetchedFormIdRef.current === cleanId) return;

    const timer = window.setTimeout(() => {
      lastAutoFetchedFormIdRef.current = cleanId;
      autoSyncedDirectoryIdsRef.current.add(cleanId);
      void handleFetchSteamAvatar(cleanId, 'form');
    }, 450);

    return () => {
      window.clearTimeout(timer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [steamId64, autoSyncSteamAvatars]);

  // Trigger B: Auto-fetch when new SteamID64s are added to the directory (e.g., CSV import or Live GSI Scanner)
  useEffect(() => {
    const prevIds = knownPlayerIdsRef.current;
    const currentIds = new Set(players.map((p) => p.steamId64.trim()).filter(Boolean));
    const newlyAddedIds: string[] = [];

    for (const player of players) {
      const cleanId = player.steamId64.trim();
      if (!/^\d{17}$/.test(cleanId)) continue;
      if (prevIds.has(cleanId)) continue;
      if (autoSyncedDirectoryIdsRef.current.has(cleanId)) continue;
      if ((player.avatarUrl ?? '').trim() === `/uploads/avatars/${cleanId}.jpg`) continue;
      newlyAddedIds.push(cleanId);
    }

    knownPlayerIdsRef.current = currentIds;

    if (!autoSyncSteamAvatars || newlyAddedIds.length === 0) return;

    newlyAddedIds.forEach((id) => autoSyncedDirectoryIdsRef.current.add(id));
    const timer = window.setTimeout(() => {
      if (newlyAddedIds.length === 1) {
        void handleFetchSteamAvatar(newlyAddedIds[0], 'row');
      } else {
        void handleSyncAllSteamAvatars(newlyAddedIds);
      }
    }, 350);

    return () => {
      window.clearTimeout(timer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [players, autoSyncSteamAvatars]);

  const processAvatarFile = async (file: File, sourceLabel = 'avatar') => {
    const looksSvg = await isBlobLikelySvg(file);
    if (
      !looksSvg &&
      !file.type.startsWith('image/') &&
      !/\.(png|jpe?g|webp|gif|svg)$/i.test(file.name)
    ) {
      const msg = 'Unsupported file type. Choose a PNG, SVG, JPG, or WebP image.';
      setAvatarNotice({ type: 'error', text: msg });
      showSteamToast('error', msg);
      return;
    }

    setAvatarNotice(null);
    const linkedStem = alias.trim() || steamId64.trim() || undefined;
    const uploadOpts = {
      fileNameHint: file.name || 'avatar.png',
      linkedName: linkedStem,
      convertSvgToPng: true,
    };

    if (looksSvg) {
      try {
        const savedUrl = await persistImageBlobOrFallback(file, {
          fileNameHint: file.name || 'avatar.svg',
          linkedName: linkedStem,
          convertSvgToPng: true,
        });
        setAvatarUrl(savedUrl);
        if (steamId64.trim()) {
          setAvatarPreviewRev((prev) => ({ ...prev, [steamId64.trim()]: Date.now() }));
        }
        setAvatarNotice({
          type: 'info',
          text: `Converted SVG & saved ${sourceLabel} as persistent PNG (${savedUrl}).`,
        });
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Failed to save SVG avatar file.';
        setAvatarNotice({ type: 'error', text: msg });
        showSteamToast('error', msg);
      }
      return;
    }

    if (autoRemoveBgOnUpload) {
      if (!removeBgReady) {
        try {
          const fallbackUrl = await persistImageBlobOrFallback(file, uploadOpts);
          setAvatarUrl(fallbackUrl);
        } catch {
          // ignore fallback error
        }
        const msg =
          'Missing Poof API key — kept original image. Get a free key at poof.bg and enter it in Settings -> GSI & API Keys (or POOF_API_KEY in .env).';
        setAvatarNotice({ type: 'error', text: msg });
        showSteamToast('error', msg);
        return;
      }

      setIsRemovingBg(true);
      setAvatarNotice({ type: 'info', text: 'Removing background via Poof...' });
      try {
        const cutoutDataUrl = await removeBackgroundFromImage(file, {
          serverConfigured: serverRemoveBgConfigured,
        });
        const savedCutoutUrl = await persistDataUrlIfNeeded(
          cutoutDataUrl,
          `${(file.name || 'avatar').replace(/\.[^/.]+$/, '')}-cutout.png`,
          undefined,
          linkedStem,
        );
        setAvatarUrl(savedCutoutUrl);
        setAvatarNotice({
          type: 'info',
          text: `Saved ${sourceLabel} & removed background via Poof (${savedCutoutUrl}).`,
        });
        showSteamToast('success', 'Removed player avatar background via Poof.');
      } catch (err) {
        try {
          const fallbackUrl = await persistImageBlobOrFallback(file, uploadOpts);
          setAvatarUrl(fallbackUrl);
        } catch {
          // ignore fallback error
        }
        const rawErr =
          err instanceof Error && err.message
            ? err.message
            : 'Poof background removal failed.';
        const fallbackMsg = rawErr.toLowerCase().includes('kept original')
          ? rawErr
          : `${rawErr} Kept original avatar.`;
        setAvatarNotice({ type: 'error', text: fallbackMsg });
        showSteamToast('error', fallbackMsg);
      } finally {
        setIsRemovingBg(false);
      }
      return;
    }

    try {
      const savedUrl = await persistImageBlobOrFallback(file, uploadOpts);
      setAvatarUrl(savedUrl);
      if (steamId64.trim()) {
        setAvatarPreviewRev((prev) => ({ ...prev, [steamId64.trim()]: Date.now() }));
      }
      setAvatarNotice({
        type: 'info',
        text: `Saved ${sourceLabel} to persistent uploads (${savedUrl}).`,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to upload avatar file.';
      setAvatarNotice({ type: 'error', text: msg });
      showSteamToast('error', msg);
    }
  };

  const { isPasteReady: isAvatarPasteReady, dropzoneProps: avatarPasteDropzoneProps } =
    useScopedClipboardPaste({
      enabled: rosterSubView === 'directory',
      onImageFile: async (file) => {
        const normalized = await normalizeClipboardImageBlob(file);
        const pastedFile =
          normalized instanceof File
            ? normalized
            : new File([normalized], file.name || 'clipboard.png', {
                type: normalized.type || 'image/png',
              });
        await processAvatarFile(pastedFile, 'clipboard image');
      },
    });

  const handleAvatarClipboardButtonClick = async () => {
    setAvatarNotice(null);
    if (!navigator.clipboard) {
      setAvatarNotice({
        type: 'info',
        text: 'Focus or hover this avatar box and press Ctrl+V (or Cmd+V) to paste an image.',
      });
      return;
    }

    try {
      if (typeof navigator.clipboard.read === 'function') {
        const clipboardItems = await navigator.clipboard.read();
        for (const item of clipboardItems) {
          const imgType = item.types.find((t) => t.startsWith('image/'));
          if (imgType) {
            const blob = await item.getType(imgType);
            const normalized = await normalizeClipboardImageBlob(blob);
            const fallbackName = imgType === 'image/svg+xml' ? 'clipboard.svg' : 'clipboard.png';
            const pastedFile =
              normalized instanceof File
                ? normalized
                : new File([normalized], fallbackName, {
                    type: normalized.type || imgType || 'image/png',
                  });
            await processAvatarFile(pastedFile, 'clipboard image');
            return;
          }
        }
      }

      if (typeof navigator.clipboard.readText === 'function') {
        const text = (await navigator.clipboard.readText()).trim();
        if (text && looksLikeSvgText(text)) {
          const result = await persistSvgMarkupOrFallback(text, {
            fileNameHint: 'pasted-avatar.png',
            linkedName: alias.trim() || steamId64.trim() || undefined,
            convertSvgToPng: true,
          });
          if (!result.valid) {
            setAvatarNotice({ type: 'error', text: result.reason });
            showSteamToast('error', result.reason);
            return;
          }
          setAvatarUrl(result.url);
          setAvatarNotice({
            type: 'info',
            text: `Converted pasted SVG & saved to ${result.url}.`,
          });
          return;
        }
        if (text && /^(https?:\/\/|data:image\/|\/)/i.test(text)) {
          setAvatarUrl(text);
          setAvatarNotice({ type: 'info', text: 'Pasted avatar URL from clipboard.' });
          return;
        }
      }

      setAvatarNotice({
        type: 'error',
        text: 'No image found on clipboard. Copy an image or press Ctrl+V directly over this card.',
      });
    } catch {
      setAvatarNotice({
        type: 'info',
        text: 'Clipboard access blocked — hover or click this card and press Ctrl+V to paste.',
      });
    }
  };

  const handleAvatarFileSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0] ?? null;
    e.target.value = '';
    if (!file) return;
    await processAvatarFile(file, file.name || 'avatar');
  };

  const handleRemoveBgClick = async () => {
    if (!avatarUrl.trim() || isRemovingBg) return;
    if (isSvgUrlPath(avatarUrl)) {
      setAvatarNotice({
        type: 'info',
        text: 'SVG avatars already preserve vector transparency — no background removal needed.',
      });
      return;
    }
    if (!removeBgReady) {
      const msg =
        'Missing Poof API key. Get a free key at poof.bg and enter it in Settings -> GSI & API Keys (or POOF_API_KEY in .env).';
      setAvatarNotice({ type: 'error', text: msg });
      showSteamToast('error', msg);
      return;
    }

    setIsRemovingBg(true);
    setAvatarNotice({ type: 'info', text: 'Removing background via Poof...' });
    try {
      const cutoutDataUrl = await removeBackgroundFromImage(avatarUrl.trim(), {
        serverConfigured: serverRemoveBgConfigured,
      });
      const savedCutoutUrl = await persistDataUrlIfNeeded(
        cutoutDataUrl,
        'player-cutout.png',
        undefined,
        alias.trim() || steamId64.trim() || undefined,
      );
      setAvatarUrl(savedCutoutUrl);
      setAvatarNotice({
        type: 'info',
        text: 'Background removed cleanly via Poof — transparent PNG saved to uploads/images/.',
      });
      showSteamToast('success', 'Removed player avatar background via Poof.');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Poof background removal failed.';
      setAvatarNotice({ type: 'error', text: msg });
      showSteamToast('error', msg);
    } finally {
      setIsRemovingBg(false);
    }
  };

  const handleAutoLinkPlayerAvatars = async () => {
    try {
      const res = await fetch('/api/media/auto-link', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ overwriteExisting: false }),
      });
      const data = (await res.json().catch(() => null)) as {
        ok?: boolean;
        linkedPlayersCount?: number;
      } | null;
      if (res.ok && data?.ok) {
        showSteamToast(
          'info',
          data.linkedPlayersCount && data.linkedPlayersCount > 0
            ? `Linked ${data.linkedPlayersCount} player avatar${data.linkedPlayersCount === 1 ? '' : 's'} from uploads/images/.`
            : 'No new matching avatars found in uploads/images/ (e.g. s1mple.png).',
        );
      }
    } catch {
      // Ignore offline error
    }
  };

  const handleAddAltSteamIds = () => {
    if (!altSteamIdInput.trim()) return;
    const { validIds, invalidTokens } = parseAdditionalSteamIdInput(altSteamIdInput, steamId64);
    if (invalidTokens.length > 0 && validIds.length === 0) {
      setPlayerError(
        `Alternate SteamID64 must be an exact 17-digit number (invalid: ${invalidTokens[0]}).`,
      );
      return;
    }
    setPlayerError('');
    setAdditionalSteamId64s((prev) =>
      normalizeAdditionalSteamId64s([...prev, ...validIds], steamId64),
    );
    setAltSteamIdInput(invalidTokens.join(', '));
  };

  const handleSavePlayer = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSavingPlayer) return;
    const cleanId = steamId64.trim();
    const cleanAlias = alias.trim();
    if (!cleanId || !cleanAlias) {
      setPlayerError('64-bit SteamID and Broadcast Alias are required.');
      return;
    }

    const pendingAlt = altSteamIdInput.trim()
      ? parseAdditionalSteamIdInput(altSteamIdInput, cleanId)
      : { validIds: [], invalidTokens: [] };
    if (pendingAlt.invalidTokens.length > 0) {
      setPlayerError(
        `Alternate SteamID64 must be an exact 17-digit number (invalid: ${pendingAlt.invalidTokens[0]}).`,
      );
      return;
    }
    const cleanAdditionalIds = normalizeAdditionalSteamId64s(
      [...additionalSteamId64s, ...pendingAlt.validIds],
      cleanId,
    );

    setIsSavingPlayer(true);
    setPlayerError('');
    try {
      const existing = players.find((p) => p.steamId64 === (editingSteamId ?? cleanId));
      const cleanCountry = normalizeCountryCode(country);
      const cleanAvatar = avatarUrl.trim();
      let safeAvatar = /^blob:/i.test(cleanAvatar) ? '' : cleanAvatar;
      const linkedStem = cleanAlias || cleanId;
      if (!safeAvatar) {
        const matched =
          (await resolveLinkedUploadUrlFromServer(cleanAlias)) ??
          (await resolveLinkedUploadUrlFromServer(realName.trim())) ??
          (await resolveLinkedUploadUrlFromServer(cleanId));
        if (matched) safeAvatar = matched;
      } else if (safeAvatar.startsWith('/uploads/images/')) {
        safeAvatar = await renameLinkedUploadOnServer(safeAvatar, linkedStem);
      }

      const rawVdoInput = vdoNinjaUrl.trim();
      let normalizedVdoUrl = rawVdoInput ? normalizeVdoNinjaEmbedUrl(rawVdoInput, vdoRoomName) : '';
      if (rawVdoInput && !normalizedVdoUrl) {
        setPlayerError(
          'Enter a valid VDO.Ninja Stream ID (e.g. b1t_cam) or full https://vdo.ninja/?view=... link.',
        );
        return;
      }

      let autoGeneratedVdo: ReturnType<typeof generatePlayerVdoNinjaLinks> | null = null;
      if (!editingSteamId && !existing && !normalizedVdoUrl) {
        autoGeneratedVdo = generatePlayerVdoNinjaLinks(
          { alias: cleanAlias, steamId64: cleanId },
          players,
          { roomName: vdoRoomName },
        );
        normalizedVdoUrl = autoGeneratedVdo.viewUrl;
      }

      const editedIdBeforeSave = editingSteamId;
      const nextPlayer = resolveNextPlayerAfterEdit(filteredPlayers, editedIdBeforeSave);

      upsertPlayer(
        {
          steamId64: cleanId,
          ...(cleanAdditionalIds.length > 0
            ? { additionalSteamId64s: cleanAdditionalIds }
            : {}),
          alias: cleanAlias,
          realName: realName.trim() || cleanAlias,
          teamId: playerTeamId.trim(),
          role,
          ...(tSubrole ? { tSubrole } : {}),
          ...(ctSubrole ? { ctSubrole } : {}),
          country: cleanCountry,
          countryCode: cleanCountry,
          ...(safeAvatar ? { avatarUrl: safeAvatar } : {}),
          ...(safeAvatar && avatarFraming ? { avatarFraming } : {}),
          ...(normalizedVdoUrl ? { vdoNinjaUrl: normalizedVdoUrl } : {}),
          signatureWeapon: existing?.signatureWeapon ?? 'ak47',
          statKills: existing?.statKills ?? 0,
          statDeaths: existing?.statDeaths ?? 0,
          statHeadshots: existing?.statHeadshots ?? 0,
          statDamage: existing?.statDamage ?? 0,
          statRoundsPlayed: existing?.statRoundsPlayed ?? 0,
          statWeaponKills: existing?.statWeaponKills ?? {},
          statAdr: existing?.statAdr ?? 0,
          statKd: existing?.statKd ?? 0,
          statHsPercent: existing?.statHsPercent ?? 0,
        },
        editedIdBeforeSave ?? undefined,
      );

      if (autoGeneratedVdo) {
        showSteamToast(
          'success',
          interpolate(ui.players.vdoAutoGenAddedToast, {
            player: cleanAlias,
            room: autoGeneratedVdo.room,
            streamId: autoGeneratedVdo.streamId,
          }),
        );
      }

      const shouldAutoFetchAfterSave =
        autoSyncSteamAvatars &&
        /^\d{17}$/.test(cleanId) &&
        lastAutoFetchedFormIdRef.current !== cleanId &&
        (!editedIdBeforeSave || editedIdBeforeSave !== cleanId || !safeAvatar);

      if (shouldAutoFetchAfterSave) {
        autoSyncedDirectoryIdsRef.current.add(cleanId);
        window.setTimeout(() => {
          void handleFetchSteamAvatar(cleanId, 'row');
        }, 300);
      }

      if (nextPlayer) {
        handleEditPlayer(nextPlayer);
        window.requestAnimationFrame(() => {
          playerRowRefs.current
            .get(nextPlayer.steamId64)
            ?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
          editFormRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
        });
      } else {
        resetForm();
      }
    } finally {
      setIsSavingPlayer(false);
    }
  };

  return (
    <section
      className={
        embedded
          ? 'stagex-admin-panel font-sans text-[#0F172A] pt-2'
          : 'stagex-admin-panel font-sans min-h-screen bg-[#F1F5F9] text-[#0F172A]'
      }
    >
      <div className={embedded ? 'space-y-6' : 'max-w-[1440px] mx-auto px-6 py-7 space-y-6'}>
        <div className="pb-5 border-b border-slate-200 flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="font-display text-3xl font-bold tracking-wide text-[#0F172A] uppercase">
              {ui.players.pageTitle}
            </h1>
            <p className="text-xs text-[#475569] mt-1">{ui.players.pageSubtitle}</p>
          </div>
          <div className="flex flex-wrap items-center gap-3">

            <span data-testid="players-count-badge" className="font-mono-tabular text-xs text-[#475569]">
              {tr(`${players.length} Hydrated Players`, `已登记 ${players.length} 名选手`)}
            </span>
            {players.length > 0 && !confirmClearAll && (
              <button
                type="button"
                data-testid="clear-all-players-btn"
                onClick={() => setConfirmClearAll(true)}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-rose-50 hover:bg-rose-100 border border-rose-200 text-xs font-semibold text-rose-700 transition-colors"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>{tr('Clear All Players', '清空所有选手')}</span>
              </button>
            )}
            {confirmClearAll && (
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  data-testid="confirm-clear-all-players-btn"
                  onClick={() => {
                    clearAllPlayers();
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
            <div className="inline-flex items-center p-0.5 rounded-lg bg-white shadow-sm border border-slate-200">
              <button
                type="button"
                data-testid="players-subview-directory"
                onClick={() => setRosterSubView('directory')}
                className={`px-2.5 py-1 rounded-md text-xs font-bold transition-colors ${
                  rosterSubView === 'directory'
                    ? 'bg-[#D97706] text-white'
                    : 'text-slate-700 hover:text-[#0F172A]'
                }`}
              >
                {tr('Roster & Editor', '阵容与编辑')} ({players.length})
              </button>
              <button
                type="button"
                data-testid="players-subview-scanner"
                onClick={() => setRosterSubView('scanner')}
                className={`px-2.5 py-1 rounded-md text-xs font-bold transition-colors ${
                  rosterSubView === 'scanner'
                    ? 'bg-[#0284C7] text-white'
                    : 'text-slate-700 hover:text-[#0F172A]'
                }`}
              >
                {tr('Live GSI Scanner', '实时 GSI 扫描器')}
              </button>
              <button
                type="button"
                data-testid="players-subview-demo"
                onClick={() => setRosterSubView('demo')}
                className={`px-2.5 py-1 rounded-md text-xs font-bold transition-colors ${
                  rosterSubView === 'demo'
                    ? 'bg-emerald-600 text-white'
                    : 'text-slate-700 hover:text-[#0F172A]'
                }`}
              >
                {tr('Import .dem', '导入 .dem')}
              </button>
            </div>
          </div>
        </div>

        {rosterSubView === 'scanner' ? (
          <LiveGsiPlayerScanner />
        ) : rosterSubView === 'demo' ? (
          <DemoPlayerRosterImporter
            onViewDirectory={() => {
              setTeamFilter('ALL');
              setSearchQuery('');
              setRosterSubView('directory');
            }}
          />
        ) : (
        <div className="space-y-6">
          <CsvRosterImportBar mode="players" testIdPrefix="players-csv" />
          <div className="grid grid-cols-1 xl:grid-cols-[minmax(0,1.45fr)_minmax(0,1fr)] gap-6 items-start">
          {/* Player Roster Table */}
          <section className="min-w-0 bg-white shadow-sm border border-slate-200 rounded-xl p-6 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-3">
                <h2 className="text-lg font-semibold text-[#0F172A]">{ui.players.directoryTitle}</h2>

                <label
                  data-testid="auto-sync-steam-avatars-label"
                  className="inline-flex items-center gap-2 cursor-pointer select-none px-2.5 py-1 rounded-lg border border-slate-200 bg-slate-50 hover:bg-slate-100 transition-colors"
                >
                  <button
                    type="button"
                    role="switch"
                    aria-checked={autoSyncSteamAvatars}
                    data-testid="auto-sync-steam-avatars-toggle"
                    onClick={toggleAutoSyncSteamAvatars}
                    className={`relative inline-flex h-4 w-7 shrink-0 items-center rounded-full transition-colors ${
                      autoSyncSteamAvatars ? 'bg-[#0284C7]' : 'bg-slate-300'
                    }`}
                  >
                    <span
                      className={`inline-block h-3 w-3 transform rounded-full bg-white transition-transform ${
                        autoSyncSteamAvatars ? 'translate-x-3.5' : 'translate-x-0.5'
                      }`}
                    />
                  </button>
                  <span className="text-xs font-semibold text-[#0F172A]">{ui.players.autoSyncSteamAvatars}</span>
                </label>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {players.length > 0 && (
                  <button
                    type="button"
                    data-testid="auto-link-player-avatars-btn"
                    onClick={() => void handleAutoLinkPlayerAvatars()}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-100 hover:bg-sky-50 border border-slate-200 hover:border-sky-200 text-xs font-semibold text-[#0F172A] hover:text-[#0284C7] transition-colors cursor-pointer"
                  >
                    {ui.players.linkAvatarsBtn}
                  </button>
                )}
                <button
                  type="button"
                  data-testid="sync-all-steam-avatars-btn"
                  disabled={isSyncingAllSteamAvatars || Boolean(fetchingSteamId) || players.length === 0}
                  onClick={() => void handleSyncAllSteamAvatars()}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#0F172A] hover:bg-slate-800 disabled:opacity-50 text-xs font-semibold text-white transition-colors"
                >
                  {isSyncingAllSteamAvatars ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <RefreshCw className="w-3.5 h-3.5" />
                  )}
                  <span>
                    {isSyncingAllSteamAvatars
                      ? tr('Syncing Steam...', '正在同步 Steam...')
                      : tr('Sync All Steam Avatars', '同步全部 Steam 头像')}
                  </span>
                </button>

                <div className="relative">
                  <Search className="w-3.5 h-3.5 text-[#475569] absolute left-3 top-1/2 -translate-y-1/2" />
                  <DraftInput
                    type="text"
                    aria-label={tr('Search players', '搜索选手')}
                    placeholder={tr('Search alias or SteamID64...', '搜索 ID 或 SteamID64...')}
                    value={searchQuery}
                    onValueChange={setSearchQuery}
                    className="pl-8 pr-3 py-1.5 bg-white border border-slate-300 rounded-lg text-xs text-[#0F172A] focus:outline-none focus:border-[#0284C7]"
                  />
                </div>

                <select
                  aria-label={tr('Filter players by team', '按战队筛选选手')}
                  value={teamFilter}
                  onChange={(e) => setTeamFilter(e.target.value)}
                  className="px-2.5 py-1.5 bg-white border border-slate-300 rounded-lg text-xs text-[#0F172A]"
                >
                  <option value="ALL">{tr('All Teams', '全部战队')}</option>
                  <option value="UNASSIGNED">{tr('No Team', '无战队')}</option>
                  {teams.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.shortName} · {t.name}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {/* VDO.Ninja Live Player Webcam Room Generator Bar */}
            <div
              data-testid="vdo-ninja-room-generator-bar"
              className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-slate-200 bg-slate-50 px-3.5 py-2.5"
            >
              <div className="flex items-center gap-2">
                <Video className="w-4 h-4 text-[#0284C7] shrink-0" />
                <div>
                  <div className="text-xs font-semibold text-[#0F172A]">
                    {tr('VDO.Ninja Live Player Webcams', 'VDO.Ninja 选手实时摄像头')}
                  </div>
                  <div className="text-[11px] text-[#475569]">
                    {players.filter((p) => Boolean(p.vdoNinjaUrl?.trim())).length} / {players.length}{' '}
                    {tr(
                      'linked · Auto-normalized for zero-echo, instant-switch OBS playback',
                      '已绑定 · 已自动优化为无回声、OBS 秒切画面参数',
                    )}
                  </div>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <label className="inline-flex items-center gap-1.5 text-[11px] font-medium text-[#475569]">
                  <span>{tr('Room', '房间')}</span>
                  <DraftInput
                    type="text"
                    data-testid="vdo-room-name-input"
                    aria-label={tr('VDO.Ninja Room Name', 'VDO.Ninja 房间名')}
                    placeholder="StageX"
                    value={vdoRoomName}
                    onValueChange={setVdoRoomName}
                    className="w-28 px-2 py-1 bg-white border border-slate-300 rounded-md text-xs font-mono-tabular text-[#0F172A] focus:outline-none focus:border-[#0284C7]"
                  />
                </label>

                <a
                  href="/docs/StageX-VDO-Ninja-Setup-Guide.pdf?download=1"
                  download="StageX-VDO-Ninja-Setup-Guide.pdf"
                  data-testid="download-vdo-guide-pdf-link"
                  title={tr('Download VDO.Ninja Setup Guide (PDF)', '下载 VDO.Ninja 配置指南 (PDF)')}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-100 text-xs font-medium text-[#0F172A] transition-colors"
                >
                  <Download className="w-3.5 h-3.5 text-[#0284C7]" />
                  <span>{tr('Setup Guide (PDF)', '配置指南 (PDF)')}</span>
                </a>

                <button
                  type="button"
                  data-testid="generate-vdo-ninja-links-btn"
                  disabled={players.length === 0}
                  onClick={handleGenerateVdoNinjaRoomLinks}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#0284C7] hover:bg-[#0369A1] disabled:opacity-50 text-xs font-semibold text-white transition-colors"
                >
                  <Wand2 className="w-3.5 h-3.5" />
                  <span>{tr('Generate VDO.Ninja Room Links', '一键生成房间摄像头链接')}</span>
                </button>
              </div>
            </div>

            {steamToast && (
              <div
                data-testid="steam-avatar-toast"
                role="status"
                className={`flex items-center gap-2 rounded-lg border px-3 py-2 text-xs font-medium ${
                  steamToast.type === 'success'
                    ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                    : steamToast.type === 'error'
                    ? 'border-rose-200 bg-rose-50 text-rose-700'
                    : 'border-sky-200 bg-sky-50 text-sky-800'
                }`}
              >
                {steamToast.type === 'error' ? (
                  <XCircle className="w-4 h-4 shrink-0" />
                ) : (
                  <CheckCircle2 className="w-4 h-4 shrink-0" />
                )}
                <span>{steamToast.text}</span>
              </div>
            )}

            {players.length === 0 ? (
              <div
                data-testid="players-empty-state"
                className="py-12 px-4 rounded-lg bg-[#F8FAFC] border border-dashed border-slate-300 text-center space-y-2"
              >
                <User className="w-8 h-8 text-slate-500 mx-auto" />
                <p className="text-sm font-medium text-slate-700">
                  {tr(
                    'No players added yet — add a SteamID64 mapping on the right.',
                    '暂未添加选手 — 请在右侧添加 SteamID64 映射。',
                  )}
                </p>
                <p className="text-xs text-slate-500">
                  {tr(
                    'Live CS2 GSI players without a SteamID64 mapping display using their in-game Steam nickname.',
                    '未登记 SteamID64 的实时 CS2 选手将默认显示其游戏内 Steam 昵称。',
                  )}
                </p>
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-slate-200 text-[11px] font-mono-tabular text-[#475569] uppercase">
                      <th className="py-2.5 px-2 w-[52px]">{tr('Avatar', '头像')}</th>
                      <th className="py-2.5 px-2">{tr('Player', '选手')}</th>
                      <th className="py-2.5 px-2">{tr('Role', '位置')}</th>
                      <th className="py-2.5 px-2">64-bit SteamID</th>
                      <th className="py-2.5 px-2">{tr('Assigned Team', '所属战队')}</th>
                      <th className="py-2.5 px-2">{tr('VDO.Ninja Cam', 'VDO.Ninja 摄像头')}</th>
                      <th className="py-2.5 px-2 text-right">{tr('Actions', '操作')}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredPlayers.length === 0 ? (
                      <tr>
                        <td colSpan={7} className="py-8 text-center text-xs text-[#475569]">
                          {tr('No players match your filter.', '没有符合筛选条件的选手。')}
                        </td>
                      </tr>
                    ) : (
                      filteredPlayers.map((player) => {
                        const team = teamMap.get(player.teamId);
                        const isCurrentlyEditing = editingSteamId === player.steamId64;
                        return (
                          <tr
                            key={player.steamId64}
                            ref={(el) => {
                              if (el) {
                                playerRowRefs.current.set(player.steamId64, el);
                              } else {
                                playerRowRefs.current.delete(player.steamId64);
                              }
                            }}
                            data-testid={`player-row-${player.steamId64}`}
                            data-editing={isCurrentlyEditing ? 'true' : 'false'}
                            className={`border-b border-slate-200 text-sm transition-colors ${
                              isCurrentlyEditing
                                ? 'bg-amber-50/80 ring-1 ring-inset ring-amber-300'
                                : 'hover:bg-slate-50/70'
                            }`}
                          >
                            <td className="py-2.5 px-2">
                              <PlayerAvatar
                                testId={`player-row-avatar-${player.steamId64}`}
                                avatarUrl={resolvePreviewAvatarUrl(player.avatarUrl, player.steamId64)}
                                alt={player.alias}
                                className="h-[36px] w-[36px] rounded-md border border-slate-200 bg-slate-100"
                                iconClassName="h-5 w-5 text-slate-400"
                              />
                            </td>
                            <td className="py-2.5 px-2">
                              <div>
                                <div className="font-semibold text-[#0F172A]">{player.alias}</div>
                                <div className="text-xs text-[#475569]">{player.realName}</div>
                              </div>
                            </td>
                            <td className="py-2.5 px-2 text-xs text-[#0F172A]">
                              <div className="font-medium text-[#0F172A]">
                                {formatPlayerRoleDisplay(player.role)}
                              </div>
                              {(player.tSubrole || player.ctSubrole) && (
                                <div className="text-[11px] text-[#475569] mt-0.5">
                                  {[
                                    player.tSubrole ? `T: ${player.tSubrole}` : null,
                                    player.ctSubrole ? `CT: ${player.ctSubrole}` : null,
                                  ]
                                    .filter(Boolean)
                                    .join(' · ')}
                                </div>
                              )}
                            </td>
                            <td className="py-2.5 px-2 font-mono-tabular text-xs text-slate-700 tabular-nums">
                              <div className="inline-flex items-center gap-1.5">
                                <span>{player.steamId64}</span>
                                {(player.additionalSteamId64s?.length ?? 0) > 0 && (
                                  <span
                                    data-testid={`player-alt-steamids-badge-${player.steamId64}`}
                                    title={player.additionalSteamId64s?.join(', ')}
                                    className="px-1.5 py-0.5 rounded bg-indigo-50 border border-indigo-200 text-[10px] font-bold text-indigo-700"
                                  >
                                    +{player.additionalSteamId64s?.length} alt
                                  </span>
                                )}
                                {/^\d{17}$/.test(player.steamId64.trim()) && (
                                  <button
                                    type="button"
                                    data-testid={`fetch-steam-avatar-row-${player.steamId64}`}
                                    title="Fetch Steam Avatar"
                                    aria-label={`Fetch Steam avatar for ${player.alias}`}
                                    disabled={Boolean(fetchingSteamId) || isSyncingAllSteamAvatars}
                                    onClick={() => void handleFetchSteamAvatar(player.steamId64, 'row')}
                                    className="inline-flex items-center justify-center p-1 rounded bg-slate-100 hover:bg-sky-100 text-slate-600 hover:text-sky-700 disabled:opacity-50 transition-colors"
                                  >
                                    {fetchingSteamId === player.steamId64 ? (
                                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                    ) : (
                                      <Download className="w-3.5 h-3.5" />
                                    )}
                                  </button>
                                )}
                              </div>
                            </td>
                            <td className="py-2.5 px-2 text-xs text-[#0F172A]">
                              {team ? `${team.shortName} (${team.name})` : tr('Unassigned', '未分配')}
                            </td>
                            <td className="py-2.5 px-2 text-xs">
                              {(() => {
                                const parsedVdo = parseVdoNinjaInput(player.vdoNinjaUrl);
                                if (!parsedVdo) {
                                  return <span className="text-[11px] text-slate-400">{tr('Not set', '未设置')}</span>;
                                }
                                const rowPushCopyKey = `row-push-${player.steamId64}`;
                                const rowViewCopyKey = `row-view-${player.steamId64}`;
                                const isPushCopied = copiedPushKey === rowPushCopyKey;
                                const isViewCopied = copiedPushKey === rowViewCopyKey;
                                return (
                                  <div className="flex flex-wrap items-center gap-1.5">
                                    <span
                                      data-testid={`player-vdo-stream-badge-${player.steamId64}`}
                                      title={player.vdoNinjaUrl}
                                      className="inline-flex items-center gap-1 max-w-[116px] truncate px-1.5 py-0.5 rounded bg-emerald-50 border border-emerald-200 font-mono-tabular text-[11px] font-medium text-emerald-800"
                                    >
                                      <Video className="w-3 h-3 shrink-0 text-emerald-600" />
                                      <span className="truncate">{parsedVdo.streamId}</span>
                                    </span>
                                    <button
                                      type="button"
                                      data-testid={`copy-vdo-push-link-${player.steamId64}`}
                                      title={tr('Copy Player Push Link', '复制选手推流链接')}
                                      onClick={() =>
                                        void handleCopyPlayerPushLink(
                                          player.vdoNinjaUrl,
                                          player.alias,
                                          rowPushCopyKey,
                                        )
                                      }
                                      className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-slate-100 hover:bg-sky-100 border border-slate-200 text-[11px] font-semibold text-slate-700 hover:text-sky-800 transition-colors shrink-0"
                                    >
                                      {isPushCopied ? (
                                        <Check className="w-3 h-3 text-emerald-600" />
                                      ) : (
                                        <Copy className="w-3 h-3" />
                                      )}
                                      <span>{isPushCopied ? tr('Copied', '已复制') : tr('Push Link', '推流链接')}</span>
                                    </button>
                                    <button
                                      type="button"
                                      data-testid={`copy-vdo-view-link-${player.steamId64}`}
                                      title={ui.players.vdoCopyViewLinkBtn}
                                      onClick={() =>
                                        void handleCopyPlayerViewLink(
                                          player.vdoNinjaUrl,
                                          player.alias,
                                          rowViewCopyKey,
                                        )
                                      }
                                      className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-slate-100 hover:bg-emerald-100 border border-slate-200 text-[11px] font-semibold text-slate-700 hover:text-emerald-800 transition-colors shrink-0"
                                    >
                                      {isViewCopied ? (
                                        <Check className="w-3 h-3 text-emerald-600" />
                                      ) : (
                                        <Copy className="w-3 h-3" />
                                      )}
                                      <span>{isViewCopied ? tr('Copied', '已复制') : ui.players.vdoViewLinkBtn}</span>
                                    </button>
                                  </div>
                                );
                              })()}
                            </td>
                            <td className="py-2.5 px-2 text-right">
                              <div className="inline-flex items-center gap-1.5">
                                <button
                                  type="button"
                                  aria-label={`Edit player ${player.alias}`}
                                  onClick={() => handleEditPlayer(player)}
                                  className="p-1.5 rounded bg-slate-100 hover:bg-slate-200 text-slate-700 hover:text-[#0F172A]"
                                >
                                  <Pencil className="w-3.5 h-3.5" />
                                </button>
                                <button
                                  type="button"
                                  aria-label={`Delete player ${player.alias}`}
                                  onClick={() => deletePlayer(player.steamId64)}
                                  className="p-1.5 rounded bg-slate-100 hover:bg-rose-100 text-slate-700 hover:text-rose-700"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              </div>
                            </td>
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          {/* Add / Edit Player Form */}
          <section
            ref={editFormRef}
            className="min-w-0 bg-white shadow-sm border border-slate-200 rounded-xl p-6"
          >
            <h2 className="text-lg font-semibold text-[#0F172A] mb-4">
              {editingSteamId ? `${ui.players.editPlayerTitle} (${editingSteamId})` : ui.players.addPlayerTitle}
            </h2>
            <form onSubmit={handleSavePlayer} autoComplete="off" className="space-y-3.5">
              {playerError && (
                <div className="text-xs text-rose-700 bg-rose-50 border border-rose-200 rounded-lg px-3 py-2">
                  {playerError}
                </div>
              )}

              <div>
                <label htmlFor="player-steamid" className="block text-xs font-medium text-[#475569] mb-1">
                  {ui.players.primarySteamIdLabel}
                </label>
                <div className="flex items-center gap-2">
                  <DraftInput
                    id="player-steamid"
                    type="text"
                    placeholder="76561198..."
                    value={steamId64}
                    onValueChange={setSteamId64}
                    className="min-w-0 flex-1 px-3 py-2 bg-white border border-slate-300 rounded-lg text-sm font-mono-tabular text-[#0F172A] focus:outline-none focus:border-[#0284C7]"
                  />
                  <button
                    type="button"
                    data-testid="fetch-steam-avatar-btn"
                    disabled={
                      !/^\d{17}$/.test(steamId64.trim()) ||
                      Boolean(fetchingSteamId) ||
                      isSyncingAllSteamAvatars
                    }
                    onClick={() => void handleFetchSteamAvatar(steamId64, 'form')}
                    className="inline-flex shrink-0 items-center gap-1.5 px-3 py-2 rounded-lg bg-[#0284C7] hover:bg-[#0369A1] disabled:opacity-50 text-xs font-semibold text-white transition-colors"
                  >
                    {fetchingSteamId === steamId64.trim() && steamId64.trim().length > 0 ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Download className="w-3.5 h-3.5" />
                    )}
                    <span>
                      {fetchingSteamId === steamId64.trim() && steamId64.trim().length > 0
                        ? ui.common.loading
                        : ui.players.fetchAvatarBtn}
                    </span>
                  </button>
                </div>
              </div>

              <div>
                <div className="flex items-center justify-between gap-2 mb-1">
                  <label htmlFor="player-alt-steamids" className="block text-xs font-medium text-[#475569]">
                    {ui.players.altSteamIdsLabel}
                  </label>
                  <span className="text-[10px] text-slate-500">
                    {ui.players.altSteamIdsHint}
                  </span>
                </div>
                <div className="flex items-center gap-2">
                  <DraftInput
                    id="player-alt-steamids"
                    data-testid="player-alt-steamids-input"
                    type="text"
                    placeholder="76561198..., 76561199..."
                    value={altSteamIdInput}
                    onValueChange={setAltSteamIdInput}
                    className="min-w-0 flex-1 px-3 py-1.5 bg-white border border-slate-300 rounded-lg text-xs font-mono-tabular text-[#0F172A] focus:outline-none focus:border-[#0284C7]"
                  />
                  <button
                    type="button"
                    data-testid="add-alt-steamid-btn"
                    onClick={handleAddAltSteamIds}
                    className="px-3 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 border border-slate-300 text-xs font-semibold text-[#0F172A] transition-colors shrink-0 cursor-pointer"
                  >
                    {ui.players.addAltIdBtn}
                  </button>
                </div>
                {additionalSteamId64s.length > 0 && (
                  <div
                    data-testid="player-alt-steamids-chips"
                    className="flex flex-wrap items-center gap-1.5 mt-2"
                  >
                    {additionalSteamId64s.map((altId) => (
                      <span
                        key={altId}
                        className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded bg-indigo-50 border border-indigo-200 font-mono-tabular text-[11px] text-indigo-800"
                      >
                        <span>{altId}</span>
                        <button
                          type="button"
                          aria-label={`Remove alternate SteamID ${altId}`}
                          onClick={() =>
                            setAdditionalSteamId64s((prev) => prev.filter((id) => id !== altId))
                          }
                          className="text-indigo-500 hover:text-rose-600 font-bold leading-none cursor-pointer"
                        >
                          ×
                        </button>
                      </span>
                    ))}
                  </div>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label htmlFor="player-alias" className="block text-xs font-medium text-[#475569] mb-1">
                    {tr('Broadcast Alias', '转播显示 ID')}
                  </label>
                  <DraftInput
                    id="player-alias"
                    type="text"
                    placeholder={tr('Enter broadcast alias', '输入选手比赛 ID')}
                    value={alias}
                    onValueChange={setAlias}
                    className="w-full px-3 py-2 bg-white border border-slate-300 rounded-lg text-sm text-[#0F172A] focus:outline-none focus:border-[#0284C7]"
                  />
                </div>

                <div>
                  <label htmlFor="player-realname" className="block text-xs font-medium text-[#475569] mb-1">
                    {tr('Real Name', '真实姓名')}
                  </label>
                  <DraftInput
                    id="player-realname"
                    type="text"
                    placeholder={tr('Enter real name', '输入真实姓名')}
                    value={realName}
                    onValueChange={setRealName}
                    className="w-full px-3 py-2 bg-white border border-slate-300 rounded-lg text-sm text-[#0F172A] focus:outline-none focus:border-[#0284C7]"
                  />
                </div>

                <div>
                  <label htmlFor="player-team" className="block text-xs font-medium text-[#475569] mb-1">
                    {tr('Assigned Team', '所属战队')}
                  </label>
                  <select
                    id="player-team"
                    value={playerTeamId}
                    onChange={(e) => setPlayerTeamId(e.target.value)}
                    className="w-full px-3 py-2 bg-white border border-slate-300 rounded-lg text-sm text-[#0F172A] focus:outline-none focus:border-[#0284C7]"
                  >
                    {teams.length === 0 ? (
                      <option value="">{tr('Unassigned (No Teams Registered)', '未分配（暂无已登记战队）')}</option>
                    ) : (
                      <>
                        <option value="">{tr('No Team', '无战队')}</option>
                        {teams.map((t) => (
                          <option key={t.id} value={t.id}>
                            {t.name} ({t.shortName})
                          </option>
                        ))}
                      </>
                    )}
                  </select>
                </div>

                <div>
                  <label htmlFor="player-role" className="block text-xs font-medium text-[#475569] mb-1">
                    {tr('Primary Role', '主位置')}
                  </label>
                  <select
                    id="player-role"
                    data-testid="player-role-select"
                    value={role}
                    onChange={(e) => setRole(e.target.value as PlayerMetadata['role'])}
                    className="w-full px-3 py-2 bg-white border border-slate-300 rounded-lg text-sm text-[#0F172A] focus:outline-none focus:border-[#0284C7]"
                  >
                    {PLAYER_ROLE_GROUPS.map((group) => (
                      <optgroup key={group.label} label={group.label}>
                        {group.roles.map((r) => (
                          <option key={r} value={r}>
                            {r}
                          </option>
                        ))}
                      </optgroup>
                    ))}
                    {role === 'Rifler' && (
                      <optgroup label="Legacy">
                        <option value="Rifler">Rifler</option>
                      </optgroup>
                    )}
                  </select>
                </div>

                <div>
                  <label htmlFor="player-t-subrole" className="block text-xs font-medium text-[#475569] mb-1">
                    {tr('T-Side Subrole', 'T 方分工')}
                  </label>
                  <select
                    id="player-t-subrole"
                    data-testid="player-t-subrole-select"
                    value={tSubrole}
                    onChange={(e) => setTSubrole(e.target.value as PlayerTSideSubrole | '')}
                    className="w-full px-3 py-2 bg-white border border-slate-300 rounded-lg text-sm text-[#0F172A] focus:outline-none focus:border-[#0284C7]"
                  >
                    <option value="">{tr('None', '无')}</option>
                    {PLAYER_T_SUBROLES.map((sub) => (
                      <option key={sub} value={sub}>
                        {sub}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label htmlFor="player-ct-subrole" className="block text-xs font-medium text-[#475569] mb-1">
                    {tr('CT-Side Subrole', 'CT 方分工')}
                  </label>
                  <select
                    id="player-ct-subrole"
                    data-testid="player-ct-subrole-select"
                    value={ctSubrole}
                    onChange={(e) => setCtSubrole(e.target.value as PlayerCtSideSubrole | '')}
                    className="w-full px-3 py-2 bg-white border border-slate-300 rounded-lg text-sm text-[#0F172A] focus:outline-none focus:border-[#0284C7]"
                  >
                    <option value="">{tr('None', '无')}</option>
                    {PLAYER_CT_SUBROLES.map((sub) => (
                      <option key={sub} value={sub}>
                        {sub}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label htmlFor="player-country" className="block text-xs font-medium text-[#475569] mb-1">
                    {tr('Country / Region', '国家/地区')}
                  </label>
                  <CountrySelectorDropdown
                    key={`country-${editingSteamId ?? 'new'}`}
                    id="player-country"
                    value={country}
                    onChange={setCountry}
                    testIdPrefix="player-country"
                  />
                </div>
              </div>

              {/* Unified Player Avatar Uploader, Ctrl+V Clipboard Paste & Poof Integration */}
              <div
                data-testid="player-avatar-panel"
                {...avatarPasteDropzoneProps}
                onDragOver={(e) => {
                  e.preventDefault();
                  if (!isAvatarDragOver) setIsAvatarDragOver(true);
                }}
                onDragLeave={(e) => {
                  if (e.currentTarget.contains(e.relatedTarget as Node | null)) return;
                  setIsAvatarDragOver(false);
                }}
                onDrop={(e) => {
                  e.preventDefault();
                  setIsAvatarDragOver(false);
                  const droppedFile = e.dataTransfer.files?.[0] ?? null;
                  if (droppedFile) {
                    void processAvatarFile(droppedFile, droppedFile.name || 'dropped image');
                  }
                }}
                className={`rounded-xl border p-3.5 space-y-3 transition-colors outline-none ${
                  isAvatarDragOver || isAvatarPasteReady
                    ? 'border-[#0284C7] bg-sky-50/70 ring-2 ring-sky-400/25'
                    : 'border-slate-200 bg-slate-50/70'
                }`}
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span className="text-xs font-semibold text-[#0F172A]">
                      {tr('Player Avatar', '选手头像 / 定妆照')}
                    </span>
                    {isAvatarPasteReady && (
                      <span
                        data-testid="player-avatar-paste-ready"
                        className="text-[10px] font-mono-tabular uppercase px-1.5 py-0.5 rounded bg-sky-100 text-[#0284C7] border border-sky-300"
                      >
                        {tr('Ready to Paste (Ctrl+V)', '可直接粘贴 (Ctrl+V)')}
                      </span>
                    )}
                  </div>
                  <span
                    data-testid="removebg-status-badge"
                    className={`inline-flex items-center px-2 py-0.5 rounded-md text-[11px] font-semibold border ${
                      removeBgReady
                        ? 'bg-emerald-50 border-emerald-200 text-emerald-700'
                        : 'bg-slate-100 border-slate-200 text-slate-600'
                    }`}
                  >
                    {removeBgReady
                      ? tr('Poof Connected', 'Poof 已连接')
                      : tr('Set Poof API Key in Settings', '请在设置中配置 Poof API 密钥')}
                  </span>
                </div>

                <div className="flex items-start gap-3">
                  <button
                    type="button"
                    disabled={isRemovingBg}
                    title={avatarUrl.trim() ? tr('Click to replace avatar', '点击替换头像') : tr('Click to upload avatar', '点击上传头像')}
                    onClick={() => avatarFileInputRef.current?.click()}
                    className="group relative shrink-0 rounded-lg cursor-pointer disabled:opacity-50"
                  >
                    <PlayerAvatar
                      testId="player-form-avatar-preview"
                      avatarUrl={resolvePreviewAvatarUrl(avatarUrl, steamId64.trim())}
                      alt={alias || tr('Player Avatar', '选手头像')}
                      className="h-[72px] w-[72px] shrink-0 rounded-lg border border-slate-300 group-hover:border-[#0284C7] bg-slate-900 transition-colors"
                      iconClassName="h-9 w-9 text-slate-500"
                    />
                    {avatarUrl.trim().length > 0 && !isRemovingBg && (
                      <span className="pointer-events-none absolute inset-0 rounded-lg bg-slate-950/60 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center text-[10px] font-bold uppercase tracking-wider text-white">
                        {tr('Replace', '替换')}
                      </span>
                    )}
                    {isRemovingBg && (
                      <div
                        data-testid="player-avatar-removing-spinner"
                        className="absolute inset-0 rounded-lg bg-slate-950/70 flex items-center justify-center"
                      >
                        <Loader2 className="w-5 h-5 text-[#FFE314] animate-spin" />
                      </div>
                    )}
                  </button>

                  <div className="min-w-0 flex-1 space-y-2">
                    <DraftInput
                      id="player-avatar-url"
                      data-testid="player-avatar-url-input"
                      type="text"
                      placeholder={tr('https://..., drop image, or press Ctrl+V', 'https://...、拖入图片或按 Ctrl+V 粘贴')}
                      value={avatarUrl}
                      onValueChange={(val) => {
                        setAvatarUrl(val);
                        setAvatarNotice(null);
                      }}
                      className="w-full px-3 py-1.5 bg-white border border-slate-300 rounded-lg text-xs text-[#0F172A] focus:outline-none focus:border-[#0284C7]"
                    />

                    <input
                      ref={avatarFileInputRef}
                      type="file"
                      accept="image/png,image/jpeg,image/webp,image/gif,image/svg+xml,.svg,image/*"
                      onChange={handleAvatarFileSelected}
                      className="hidden"
                    />

                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        data-testid="player-avatar-upload-btn"
                        disabled={isRemovingBg}
                        onClick={() => avatarFileInputRef.current?.click()}
                        className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-white hover:bg-slate-100 disabled:opacity-50 border border-slate-300 text-xs font-semibold text-[#0F172A] transition-colors cursor-pointer"
                      >
                        <Upload className="w-3.5 h-3.5" />
                        <span>{avatarUrl.trim().length > 0 ? tr('Replace Avatar', '替换头像') : tr('Upload Avatar', '上传头像')}</span>
                      </button>

                      <button
                        type="button"
                        data-testid="player-avatar-paste-btn"
                        disabled={isRemovingBg}
                        onClick={() => void handleAvatarClipboardButtonClick()}
                        className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-white hover:bg-slate-100 disabled:opacity-50 border border-slate-300 text-xs font-semibold text-[#0F172A] transition-colors cursor-pointer"
                      >
                        <ClipboardPaste className="w-3.5 h-3.5 text-[#0284C7]" />
                        <span>{tr('Paste (Ctrl+V)', '粘贴 (Ctrl+V)')}</span>
                      </button>

                      {avatarUrl.trim().length > 0 && (
                        <button
                          type="button"
                          data-testid="player-avatar-framing-btn"
                          disabled={isRemovingBg}
                          onClick={() => setIsFramingEditorOpen(true)}
                          className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-[#2A2330] hover:bg-[#3A2E42] disabled:opacity-50 border border-[#F4A6B8]/40 text-[#FCE8EE] text-xs font-semibold transition-colors cursor-pointer"
                        >
                          <Crop className="w-3.5 h-3.5 text-[#F4A6B8]" />
                          <span>
                            {avatarFraming
                              ? tr('Focus Framing (Custom)', '聚焦构图 (已自定义)')
                              : tr('Focus Framing', '聚焦卡片构图')}
                          </span>
                        </button>
                      )}

                      {avatarUrl.trim().length > 0 && (
                        <button
                          type="button"
                          data-testid="player-avatar-remove-bg-btn"
                          disabled={isRemovingBg}
                          onClick={handleRemoveBgClick}
                          className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-[#0284C7] hover:bg-[#0369A1] disabled:opacity-50 text-white text-xs font-semibold transition-colors cursor-pointer"
                        >
                          {isRemovingBg ? (
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          ) : (
                            <Sparkles className="w-3.5 h-3.5" />
                          )}
                          <span>{isRemovingBg ? tr('Removing BG...', '抠图中...') : tr('Remove BG', '一键抠图')}</span>
                        </button>
                      )}

                      {avatarUrl.trim().length > 0 && (
                        <button
                          type="button"
                          data-testid="player-avatar-clear-btn"
                          disabled={isRemovingBg}
                          onClick={() => {
                            setAvatarUrl('');
                            setAvatarFraming(undefined);
                            setAvatarNotice(null);
                          }}
                          className="inline-flex items-center gap-1 px-2 py-1.5 rounded-lg bg-slate-100 hover:bg-rose-50 disabled:opacity-50 text-xs font-medium text-slate-600 hover:text-rose-700 transition-colors cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          <span>{tr('Clear', '清除')}</span>
                        </button>
                      )}
                    </div>

                    {avatarUrl.trim().length > 0 && avatarFraming && (
                      <div
                        data-testid="player-avatar-framing-summary"
                        className="flex flex-wrap items-center gap-2 text-[11px] text-[#475569] font-mono-tabular"
                      >
                        <span className="rounded bg-rose-50 border border-rose-200 px-1.5 py-0.5 text-[10px] font-semibold text-rose-700">
                          {tr('Focus Card Only', '仅聚焦卡片')}
                        </span>
                        <span>
                          X: {avatarFraming.x} · Y: {avatarFraming.y} · {avatarFraming.width} × {avatarFraming.height}
                        </span>
                      </div>
                    )}

                    <label className="inline-flex items-center gap-2 text-xs text-[#475569] cursor-pointer select-none">
                      <input
                        type="checkbox"
                        data-testid="player-avatar-auto-removebg"
                        checked={autoRemoveBgOnUpload}
                        onChange={(e) => {
                          const next = e.target.checked;
                          setAutoRemoveBgOnUpload(next);
                          setAutoRemoveBgPreference(next);
                          updateSharedPreferences({ autoRemoveBgOnUpload: next });
                        }}
                        className="rounded border-slate-300 text-[#0284C7] focus:ring-[#0284C7]"
                      />
                      <span>{tr('Auto-Remove Background (Poof)', '上传时自动抠除背景 (Poof)')}</span>
                    </label>
                  </div>
                </div>

                {avatarNotice && (
                  <div
                    data-testid="player-avatar-notice"
                    className={`flex flex-wrap items-center justify-between gap-2 text-xs rounded-lg px-2.5 py-1.5 border ${
                      avatarNotice.type === 'error'
                        ? 'bg-rose-50 border-rose-200 text-rose-700'
                        : 'bg-emerald-50 border-emerald-200 text-emerald-700'
                    }`}
                  >
                    <span>{avatarNotice.text}</span>
                    {fetchedSteamPersona && (
                      <button
                        type="button"
                        data-testid="apply-steam-persona-alias-btn"
                        onClick={() => {
                          setAlias(fetchedSteamPersona);
                          setFetchedSteamPersona(null);
                        }}
                        className="px-2 py-0.5 rounded bg-white border border-emerald-300 text-[11px] font-semibold text-emerald-800 hover:bg-emerald-100 transition-colors"
                      >
                        {tr(`Use Steam alias "${fetchedSteamPersona}"`, `使用 Steam 昵称 “${fetchedSteamPersona}”`)}
                      </button>
                    )}
                  </div>
                )}
              </div>

              {/* Per-Player VDO.Ninja Webcam Link / Stream ID */}
              <div
                data-testid="player-vdo-ninja-panel"
                className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 space-y-2.5"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label
                    htmlFor="player-vdo-ninja-url"
                    className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#0F172A]"
                  >
                    <Video className="w-3.5 h-3.5 text-[#0284C7]" />
                    <span>{tr('VDO.Ninja Cam Link / Stream ID', 'VDO.Ninja 摄像头链接 / 流 ID')}</span>
                  </label>
                  <span className="text-[11px] text-[#475569]">
                    {tr('Paste full &view= URL or Stream ID (e.g. b1t_cam)', '粘贴完整 &view= 链接或流 ID（如 b1t_cam）')}
                  </span>
                </div>

                <DraftInput
                  id="player-vdo-ninja-url"
                  data-testid="player-vdo-ninja-input"
                  type="text"
                  placeholder="https://vdo.ninja/?view=b1t_cam&room=StageX or b1t_cam"
                  value={vdoNinjaUrl}
                  onValueChange={setVdoNinjaUrl}
                  className="w-full px-3 py-1.5 bg-white border border-slate-300 rounded-lg text-xs font-mono-tabular text-[#0F172A] focus:outline-none focus:border-[#0284C7]"
                />

                {(() => {
                  const normalizedPreview = vdoNinjaUrl.trim()
                    ? normalizeVdoNinjaEmbedUrl(vdoNinjaUrl, vdoRoomName)
                    : '';
                  const autoGeneratedPreview =
                    !editingSteamId && !vdoNinjaUrl.trim()
                      ? generatePlayerVdoNinjaLinks(
                          { alias: alias.trim() || 'player', steamId64: steamId64.trim() },
                          players,
                          { roomName: vdoRoomName },
                        )
                      : null;
                  const effectiveViewUrl = normalizedPreview || autoGeneratedPreview?.viewUrl || '';
                  const effectivePushUrl = effectiveViewUrl
                    ? buildVdoNinjaPushUrl(effectiveViewUrl, {
                        defaultRoom: vdoRoomName,
                        label: alias.trim() || 'Player',
                      })
                    : '';
                  const parsedPreview = effectiveViewUrl
                    ? parseVdoNinjaInput(effectiveViewUrl)
                    : null;
                  const formPushCopyKey = 'form-push';
                  const formViewCopyKey = 'form-view';
                  const isFormPushCopied = copiedPushKey === formPushCopyKey;
                  const isFormViewCopied = copiedPushKey === formViewCopyKey;

                  return (
                    <div className="space-y-2">
                      {!editingSteamId && !vdoNinjaUrl.trim() && (
                        <div className="text-[11px] text-sky-700 bg-sky-50 border border-sky-200 rounded-md px-2.5 py-1.5">
                          {ui.players.vdoAutoGenHint}
                        </div>
                      )}

                      {vdoNinjaUrl.trim().length > 0 && !normalizedPreview && (
                        <div className="text-[11px] text-rose-700 bg-rose-50 border border-rose-200 rounded-md px-2.5 py-1.5">
                          {tr(
                            'Invalid VDO.Ninja input. Use a Stream ID (letters, numbers, _, -) or an https://vdo.ninja/?view=... URL.',
                            '无效的 VDO.Ninja 输入。请输入流 ID（字母、数字、_、-）或完整的 https://vdo.ninja/?view=... 链接。',
                          )}
                        </div>
                      )}

                      {effectiveViewUrl && parsedPreview && (
                        <div className="rounded-md border border-emerald-200 bg-emerald-50/80 px-2.5 py-2 space-y-1.5">
                          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-semibold text-emerald-800">
                            <span>
                              {tr('Stream ID:', '流 ID：')} <code className="font-mono-tabular">{parsedPreview.streamId}</code>
                              {parsedPreview.room ? ` · ${tr('Room:', '房间：')} ${parsedPreview.room}` : ''}
                            </span>
                            <span className="text-[10px] uppercase tracking-wider text-emerald-700">
                              {autoGeneratedPreview
                                ? `${ui.players.vdoAutoGenPreviewBadge} · ${tr('Muted · 800kbps · 30fps', '静音 · 800kbps · 30fps')}`
                                : tr('Muted · 800kbps · 30fps', '静音 · 800kbps · 30fps')}
                            </span>
                          </div>
                          <div className="space-y-1">
                            <div
                              data-testid="player-vdo-push-preview"
                              className="flex items-center gap-1.5 text-[10px] text-emerald-800"
                              title={effectivePushUrl}
                            >
                              <span className="shrink-0 font-semibold uppercase tracking-wider text-sky-700">
                                {ui.players.vdoPushUrlLabel}:
                              </span>
                              <span className="truncate font-mono-tabular">{effectivePushUrl}</span>
                            </div>
                            <div
                              data-testid="player-vdo-normalized-preview"
                              className="flex items-center gap-1.5 text-[10px] text-emerald-700"
                              title={effectiveViewUrl}
                            >
                              <span className="shrink-0 font-semibold uppercase tracking-wider text-emerald-800">
                                {ui.players.vdoViewUrlLabel}:
                              </span>
                              <span className="truncate font-mono-tabular">{effectiveViewUrl}</span>
                            </div>
                          </div>
                        </div>
                      )}

                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          data-testid="player-form-copy-push-link-btn"
                          disabled={!effectiveViewUrl}
                          onClick={() =>
                            void handleCopyPlayerPushLink(
                              effectiveViewUrl || vdoNinjaUrl,
                              alias.trim() || 'Player',
                              formPushCopyKey,
                            )
                          }
                          className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-[#0284C7] hover:bg-[#0369A1] disabled:opacity-45 text-xs font-semibold text-white transition-colors"
                        >
                          {isFormPushCopied ? (
                            <Check className="w-3.5 h-3.5" />
                          ) : (
                            <Copy className="w-3.5 h-3.5" />
                          )}
                          <span>
                            {isFormPushCopied ? tr('Copied Push Link!', '已复制推流链接！') : tr('Copy Player Push Link', '复制选手推流链接')}
                          </span>
                        </button>

                        <button
                          type="button"
                          data-testid="player-form-copy-view-link-btn"
                          disabled={!effectiveViewUrl}
                          onClick={() =>
                            void handleCopyPlayerViewLink(
                              effectiveViewUrl || vdoNinjaUrl,
                              alias.trim() || 'Player',
                              formViewCopyKey,
                            )
                          }
                          className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 disabled:opacity-45 text-xs font-semibold text-white transition-colors"
                        >
                          {isFormViewCopied ? (
                            <Check className="w-3.5 h-3.5" />
                          ) : (
                            <Copy className="w-3.5 h-3.5" />
                          )}
                          <span>
                            {isFormViewCopied ? ui.players.vdoCopiedViewLink : ui.players.vdoCopyViewLinkBtn}
                          </span>
                        </button>

                        {vdoNinjaUrl.trim().length > 0 && (
                          <button
                            type="button"
                            data-testid="player-vdo-clear-btn"
                            onClick={() => setVdoNinjaUrl('')}
                            className="inline-flex items-center gap-1 px-2 py-1.5 rounded-lg bg-slate-100 hover:bg-rose-50 text-xs font-medium text-slate-600 hover:text-rose-700 transition-colors"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                            <span>{tr('Clear Cam', '清除摄像头')}</span>
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })()}
              </div>

              <div className="flex items-center gap-2 pt-2">
                <button
                  type="submit"
                  disabled={isSavingPlayer}
                  data-testid="save-player-btn"
                  className="flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#D97706] hover:bg-[#B45309] disabled:opacity-60 text-white text-xs font-bold transition-colors"
                >
                  <UserPlus className="w-3.5 h-3.5" />
                  <span>
                    {isSavingPlayer
                      ? ui.common.loading
                      : editingSteamId
                      ? ui.players.savePlayerBtn
                      : `+ ${ui.players.createPlayerBtn}`}
                  </span>
                </button>
                {editingSteamId && (
                  <button
                    type="button"
                    onClick={() => {
                      resetForm();
                    }}
                    className="px-4 py-2 rounded-lg bg-slate-100 hover:bg-slate-200 text-xs font-semibold text-[#0F172A] transition-colors"
                  >
                    {ui.common.cancel}
                  </button>
                )}
              </div>
            </form>
          </section>
        </div>
        </div>
        )}
      </div>

      <AvatarFramingEditor
        isOpen={isFramingEditorOpen && avatarUrl.trim().length > 0}
        onClose={() => setIsFramingEditorOpen(false)}
        avatarUrl={resolvePreviewAvatarUrl(avatarUrl, steamId64.trim())}
        playerAlias={alias}
        countryCode={country}
        currentSteamId64={editingSteamId ?? steamId64.trim()}
        currentTeamId={playerTeamId}
        initialFraming={avatarFraming}
        allPlayers={players}
        teams={teams}
        onSave={handleSaveAvatarFraming}
        onSyncToPlayers={handleSyncAvatarFramingToPlayers}
      />
    </section>
  );
}
