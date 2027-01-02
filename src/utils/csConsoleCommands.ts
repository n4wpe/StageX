/**
 * Categorized CS:GO & CS2 Console Command Reference for StageX NetCon & Command Console.
 *
 * Built from the CS:GO/CS2 compatibility matrix:
 *  - `BOTH`      — Shared across CS:GO (Source 1) and CS2 (Source 2)
 *  - `CS2_ONLY`  — Added in CS2 / Source 2
 *  - `CSGO_ONLY` — CS:GO Legacy / Source 1 only (removed or replaced in CS2)
 *
 * Security boundary:
 *  - Only safe observer, demo playback/recording, HUD, radar, crosshair, viewmodel,
 *    audio, video, display, telemetry, diagnostic, and HLAE `mirv_*` commands have
 *    `allowedInNetcon: true`.
 *  - Process control (`quit`, `exit`), arbitrary scripts/binds (`exec`, `bind`, `alias`),
 *    server/admin/cheat commands (`sv_cheats`, `rcon*`, `kick`, `ban*`, `mp_*`, `bot_*`,
 *    `ent_*`, `give`, `god`, `noclip`), and network session changes (`connect`, `disconnect`)
 *    stay blocked (`allowedInNetcon: false`) with clear explanations in the console UI.
 */

export type CsCommandCompat = 'BOTH' | 'CS2_ONLY' | 'CSGO_ONLY';

export interface CsConsoleCommandEntry {
  name: string;
  compat: CsCommandCompat;
  category: string;
  syntax?: string;
  allowedInNetcon: boolean;
  note?: string;
}

type RawCmdDef = readonly [
  name: string,
  syntax?: string,
  note?: string,
];

function expandGroup(
  compat: CsCommandCompat,
  category: string,
  allowedInNetcon: boolean,
  entries: readonly (string | RawCmdDef)[],
  defaultNote?: string,
): CsConsoleCommandEntry[] {
  return entries.map((entry) => {
    if (typeof entry === 'string') {
      return {
        name: entry,
        compat,
        category,
        allowedInNetcon,
        ...(defaultNote ? { note: defaultNote } : {}),
      };
    }
    return {
      name: entry[0],
      compat,
      category,
      ...(entry[1] ? { syntax: entry[1] } : {}),
      allowedInNetcon,
      ...(entry[2] ? { note: entry[2] } : defaultNote ? { note: defaultNote } : {}),
    };
  });
}

export const CS_CONSOLE_COMMANDS: readonly CsConsoleCommandEntry[] = [
  // ===========================================================================
  // ALLOWED — BOTH (CS:GO & CS2)
  // ===========================================================================
  ...expandGroup('BOTH', 'Demos & GOTV', true, [
    ['playdemo', '<path/to/demo.dem>', 'Plays a local .dem file (Windows backslashes auto-normalized)'],
    ['record', '<filename>', 'Records a local POV/GOTV demo'],
    'stop',
    'demoui',
    'demo_pause',
    'demo_resume',
    'demo_togglepause',
    ['demo_timescale', '<0.05-8>'],
    ['host_timescale', '<multiplier>'],
    ['spec_autodirector', '<0/1>'],
    ['spec_usenumberkeys_nobinds', '<0/1>'],
    ['tv_nochat', '<0/1>'],
    ['tv_listen_voice_indices', '<bitmask>'],
    ['tv_listen_voice_indices_h', '<bitmask>'],
    'tv_status',
    'tv_clients',
  ]),
  ...expandGroup('BOTH', 'Spectator & Camera', true, [
    ['spec_player', '<1-64 | "name">'],
    ['spec_player_by_accountid', '<accountId>'],
    ['spec_player_by_name', '"<name>"'],
    ['spec_mode', '<0-7>'],
    'spec_next',
    'spec_prev',
    ['spec_goto', '<x y z [pitch yaw]>'],
    ['spec_xray', '<0/1>'],
    ['spec_show_xray', '<0/1>'],
    ['spec_replay_autostart', '<0/1>'],
    'spec_camera',
    'spec_freeze_time',
    'spec_lerpto',
    ['spec_hide_players', '<0/1>'],
    'spec_pos',
    ['cl_spec_follow_grenade_key', '<0/1/2>'],
    ['cl_spec_mode', '<2/3/4 | 4/5/6>'],
    'sv_spec_hear',
  ]),
  ...expandGroup('BOTH', 'HUD & Radar', true, [
    ['cl_drawhud', '<0/1>'],
    ['cl_draw_only_deathnotices', '<0/1>'],
    ['cl_hud_color', '<0-12>'],
    ['cl_hud_radar_scale', '<0.8-1.3>'],
    ['cl_radar_always_centered', '<0/1>'],
    ['cl_radar_icon_scale_min', '<0.4-1.25>'],
    ['cl_radar_rotate', '<0/1>'],
    ['cl_radar_scale', '<0.25-1.0>'],
    ['cl_radar_square_with_scoreboard', '<0/1>'],
    ['cl_showfps', '<0/1/2/3>'],
    ['cl_showpos', '<0/1>'],
    ['hud_scaling', '<0.5-0.95>'],
    ['safezonex', '<0.85-1.0>'],
    ['safezoney', '<0.85-1.0>'],
  ]),
  ...expandGroup('BOTH', 'Crosshair & Viewmodel', true, [
    ['cl_crosshairstyle', '<0-5>'],
    ['cl_crosshairsize', '<value>'],
    ['cl_crosshairthickness', '<value>'],
    ['cl_crosshair_thickness', '<value>'],
    ['cl_crosshair_length', '<value>'],
    ['cl_crosshair_gap', '<value>'],
    ['cl_crosshairgap', '<value>'],
    ['cl_crosshairgap_useweaponvalue', '<0/1>'],
    ['cl_crosshairdot', '<0/1>'],
    ['cl_crosshair_drawoutline', '<0/1>'],
    ['cl_crosshair_outlinethickness', '<value>'],
    ['cl_crosshaircolor', '<0-5>'],
    ['cl_crosshaircolor_a', '<0-255>'],
    ['cl_crosshaircolor_r', '<0-255>'],
    ['cl_crosshaircolor_g', '<0-255>'],
    ['cl_crosshaircolor_b', '<0-255>'],
    ['cl_crosshairusealpha', '<0/1>'],
    ['cl_crosshairalpha', '<0-255>'],
    ['cl_crosshair_t', '<0/1>'],
    ['cl_crosshair_screen_height', '<value>'],
    ['cl_crosshair_dynamic_maxdist_splitratio', '<value>'],
    ['cl_crosshair_dynamic_splitalpha_innermod', '<value>'],
    ['cl_crosshair_dynamic_splitalpha_outermod', '<value>'],
    ['cl_crosshair_dynamic_splitdist', '<value>'],
    ['cl_crosshair_dynamic_spread_limit', '<value>'],
    ['cl_crosshair_sniper_width', '<value>'],
    ['cl_crosshair_sniper_show_normal_inaccuracy', '<0/1>'],
    ['cl_fixedcrosshairgap', '<value>'],
    ['apply_crosshair_code', '<code>'],
    ['viewmodel_fov', '<54-68>'],
    ['viewmodel_offset_x', '<-2.5 to 2.5>'],
    ['viewmodel_offset_y', '<-2 to 2>'],
    ['viewmodel_offset_z', '<-2 to 2>'],
    ['viewmodel_presetpos', '<1/2/3>'],
    ['viewmodel_recoil', '<0/1>'],
    ['fov_cs_debug', '<value>'],
    ['r_drawviewmodel', '<0/1>'],
  ]),
  ...expandGroup('BOTH', 'Audio & Voice', true, [
    ['volume', '<0.0-1.0>'],
    ['snd_musicvolume', '<0.0-1.0>'],
    ['snd_menumusic_volume', '<0.0-1.0>'],
    ['snd_roundstart_volume', '<0.0-1.0>'],
    ['snd_roundaction_volume', '<0.0-1.0>'],
    ['snd_roundend_volume', '<0.0-1.0>'],
    ['snd_mvp_volume', '<0.0-1.0>'],
    ['snd_bombplanted_volume', '<0.0-1.0>'],
    ['snd_tensecondwarning_volume', '<0.0-1.0>'],
    ['snd_deathcamera_volume', '<0.0-1.0>'],
    ['snd_mapobjective_volume', '<0.0-1.0>'],
    ['snd_mute_losefocus', '<0/1>'],
    ['voice_loopback', '<0/1>'],
    ['voice_system_enable', '<0/1>'],
    ['voice_caster_enable', '<0/1>'],
    ['voice_caster_scale', '<0.0-1.0>'],
    'cl_clutch_mode',
  ]),
  ...expandGroup('BOTH', 'Video & Diagnostics', true, [
    ['fps_max', '<value>'],
    ['mat_setvideomode', '<width> <height> <windowed>'],
    ['r_drawtracers_firstperson', '<0/1>'],
    ['rate', '<bytes>'],
    ['mm_dedicated_search_maxping', '<ms>'],
    ['cl_ragdoll_gravity', '<value>'],
    ['sensitivity', '<value>'],
    ['m_yaw', '<value>'],
    ['m_pitch', '<value>'],
    ['cl_use_opens_buy_menu', '<0/1>'],
    ['cl_dm_buyrandomweapons', '<0/1>'],
    ['option_duck_method', '<0/1>'],
    ['option_speed_method', '<0/1>'],
    'clear',
    ['con_enable', '<0/1>'],
    ['con_filter_enable', '<0/1/2>'],
    ['con_filter_text', '"<string>"'],
    ['con_filter_text_out', '"<string>"'],
    ['developer', '<0/1/2>'],
    ['echo', '"<text>"'],
    ['find', '<substring>'],
    ['findflags', '<flag>'],
    ['help', '<command>'],
    ['cvarlist', '[prefix]'],
    'differences',
    'status',
    'ping',
    'users',
    'version',
    'stats',
    'key_listboundkeys',
    ['key_findbinding', '<command>'],
    'getpos',
    'getpos_exact',
    ['sv_showimpacts_time', '<seconds>'],
    ['cl_weapon_debug_show_accuracy_duration', '<seconds>'],
  ]),
  ...expandGroup('BOTH', 'HLAE / Movie (mirv_*)', true, [
    'mirv_pgl',
    'mirv_script_load',
    'mirv_colors',
    'mirv_glow',
    'mirv_fix',
    'mirv_replace_name',
    'mirv_campath',
    'mirv_cam',
    'mirv_fov',
    'mirv_input',
    'mirv_streams',
    'mirv_time',
    'mirv_callevents',
    'mirv_deathmsg',
    'mirv_cvar_hack',
    'mirv_snd_timescale',
  ]),

  // ===========================================================================
  // ALLOWED — CS2-SPECIFIC (Source 2)
  // ===========================================================================
  ...expandGroup('CS2_ONLY', 'Demos & CSTV', true, [
    ['demo_goto', '<tick> [relative] [pause]'],
    ['demo_index', '<0/1>'],
    ['demo_index_max_other', '<count>'],
    ['cl_demo_predict', '<0/1/2>'],
    ['spec_lock_to_accountid', '<steamid64>'],
    ['spec_cameraman_disable_with_user_control', '<0/1>'],
    ['spec_cameraman_set_xray', '<0/1>'],
    ['spec_cameraman_set_lookat', '<x y z>'],
    ['spec_cameraman_set_mode', '<mode>'],
    'cl_trueview_show_status',
  ]),
  ...expandGroup('CS2_ONLY', 'Handedness & Crosshair', true, [
    'switchhands',
    'switchhandsleft',
    'switchhandsright',
    ['cl_prefer_lefthanded', '<0/1>'],
    ['cl_crosshair_recoil', '<0/1>'],
    ['cl_crosshair_friendly_warning', '<0/1/2>'],
    ['cl_show_observer_crosshair', '<0/1/2>'],
    ['cl_sniper_delay_unscope', '<0/1>'],
    ['cl_sniper_auto_rezoom', '<0/1>'],
    ['cl_silencer_mode', '<0/1>'],
    ['cl_debounce_zoom', '<0/1>'],
    ['cl_quickinventory_lastinv', '<0/1>'],
    ['zoom_sensitivity_ratio', '<value>'],
  ]),
  ...expandGroup('CS2_ONLY', 'HUD Telemetry & UI', true, [
    ['cl_hud_telemetry_frametime_show', '<0/1/2>'],
    ['cl_hud_telemetry_frametime_poor', '<value>'],
    ['cl_hud_telemetry_ping_show', '<0/1/2>'],
    ['cl_hud_telemetry_ping_poor', '<value>'],
    ['cl_hud_telemetry_net_misdelivery_show', '<0/1/2>'],
    ['cl_hud_telemetry_net_misdelivery_poor', '<value>'],
    ['cl_hud_telemetry_serverrecvmargin_graph_show', '<0/1/2>'],
    ['cl_drawhud_force_deathnotices', '<-1/0/1>'],
    ['cl_drawhud_force_radar', '<-1/0/1>'],
    ['cl_drawhud_force_teamid_overhead', '<-1/0/1>'],
    ['cl_teamid_overhead_mode', '<0/1/2/3>'],
    ['cl_teamid_overhead_colors_show', '<0/1>'],
    ['cl_allow_animated_avatars', '<0/1>'],
    ['cl_hide_avatar_images', '<0/1/2>'],
    ['cl_sanitize_player_names', '<0/1>'],
    ['cl_sanitize_muted_players', '<0/1>'],
    ['cl_mute_all_but_friends_and_party', '<0/1>'],
    ['cq_netgraph', '<0/1>'],
    ['cq_netgraph_problem_show_auto', '<0/1>'],
  ]),
  ...expandGroup('CS2_ONLY', 'Video, Audio & Sub-tick', true, [
    ['r_fullscreen_gamma', '<value>'],
    ['fps_max_ui', '<value>'],
    ['fps_max_tools', '<value>'],
    ['engine_low_latency_sleep_after_client_tick', '<0/1>'],
    ['engine_no_focus_sleep', '<ms>'],
    ['cl_net_buffer_ticks', '<0/1/2>'],
    ['cl_ragdoll_workaround_threshold', '<value>'],
    ['snd_voipvolume', '<0.0-1.0>'],
    ['voice_modenable', '<0/1>'],
    ['snd_steamaudio_reverb_level_db', '<db>'],
    ['snd_steamaudio_enable_perspective_correction', '<0/1>'],
    ['snd_spatialize_lerp', '<0.0-1.0>'],
    ['snd_mute_mvp_music_live_players', '<0/1>'],
    'clutch_mode_toggle',
    ['sv_grenade_trajectory_prac_trailtime', '<seconds>'],
  ]),

  // ===========================================================================
  // ALLOWED — CS:GO-SPECIFIC (Source 1 / Legacy)
  // ===========================================================================
  ...expandGroup('CSGO_ONLY', 'Demos & GOTV', true, [
    'demoui2',
    ['demo_gototick', '<tick> [relative] [pause]'],
    'demo_listhighlights',
    'demo_listimportantticks',
    ['demo_auxcams', '<0/1>'],
    ['spec_glow_silent_factor', '<value>'],
    ['spec_glow_spike_factor', '<value>'],
    ['spec_glow_spike_time', '<seconds>'],
    ['cl_obs_interp_enable', '<0/1>'],
    ['cl_obs_interp_pos_rate', '<value>'],
  ]),
  ...expandGroup('CSGO_ONLY', 'Viewmodel & Bob', true, [
    ['cl_righthand', '<0/1>', 'Removed in CS2 — use switchhands'],
    ['cl_bob_lower_amt', '<value>'],
    ['cl_bobamt_lat', '<value>'],
    ['cl_bobamt_vert', '<value>'],
    ['cl_bobcycle', '<value>'],
    ['cl_viewmodel_shift_left_amt', '<value>'],
    ['cl_viewmodel_shift_right_amt', '<value>'],
    ['cl_autowepswitch', '<0/1>'],
    ['cl_observercrosshair', '<0/1>', 'Replaced by cl_show_observer_crosshair in CS2'],
  ]),
  ...expandGroup('CSGO_ONLY', 'Network & Net Graph', true, [
    ['net_graph', '<0/1/2/3>', 'Removed in CS2 — use cl_hud_telemetry_* or cq_netgraph'],
    ['net_graphproportionalfont', '<0/1>'],
    ['net_graphpos', '<1/2/3>'],
    ['net_graphheight', '<value>'],
    ['cl_interp', '<value>'],
    ['cl_interp_ratio', '<1/2>'],
    ['cl_updaterate', '<tick>'],
    ['cl_cmdrate', '<tick>'],
    ['cl_forcepreload', '<0/1>'],
  ]),
  ...expandGroup('CSGO_ONLY', 'HUD, Audio & Video', true, [
    ['cl_hud_background_alpha', '<0-1>'],
    ['cl_hud_bomb_under_radar', '<0/1>'],
    ['cl_hud_healthammo_style', '<0/1>'],
    ['cl_hud_playercount_pos', '<0/1>'],
    ['cl_hud_playercount_showcount', '<0/1>'],
    ['cl_showloadout', '<0/1>'],
    ['cl_showclan', '<0/1>'],
    ['hud_showtargetid', '<0/1>'],
    ['cl_teammate_colors_show', '<0/1/2>'],
    ['cl_teamid_overhead_always', '<0/1/2>'],
    ['cl_loadout_colorweaponnames', '<0/1>'],
    ['muzzleflash_light', '<0/1>'],
    'r_cleardecals',
    ['r_dynamic', '<0/1>'],
    ['r_eyegloss', '<0/1>'],
    ['r_eyemove', '<0/1>'],
    ['mat_monitorgamma', '<1.6-2.6>', 'Replaced by r_fullscreen_gamma in CS2'],
    ['mat_monitorgamma_tv_enabled', '<0/1>'],
    ['mat_queue_mode', '<-1/0/1/2>'],
    ['mat_powersavingsmode', '<0/1>'],
    ['mat_disable_bloom', '<0/1>'],
    ['func_break_max_pieces', '<count>'],
    ['cl_disablefreezecam', '<0/1>'],
    ['cl_freezecameffects_showholiday', '<0/1>'],
    ['cl_detail_avoid_force', '<value>'],
    ['cl_detail_avoid_radius', '<value>'],
    ['cl_detail_avoid_recover_speed', '<value>'],
    ['cl_detail_max_sway', '<value>'],
    ['snd_mixahead', '<seconds>'],
    ['snd_hwcompat', '<0/1>'],
    ['snd_hrtf_distance_behind', '<value>'],
    ['snd_use_hrtf', '<0/1>'],
    ['snd_headphone_pan_exponent', '<value>'],
    ['snd_headphone_pan_radial_weight', '<value>'],
    ['snd_front_headphone_position', '<degrees>'],
    ['snd_rear_headphone_position', '<degrees>'],
    ['voice_enable', '<0/1>', 'Replaced by voice_modenable in CS2'],
    ['voice_scale', '<0.0-1.0>', 'Replaced by snd_voipvolume in CS2'],
    ['cl_mute_enemy_team', '<0/1>'],
    ['m_rawinput', '<0/1>'],
    ['m_customaccel', '<0/1/2/3>'],
    ['m_customaccel_exponent', '<value>'],
    ['m_customaccel_max', '<value>'],
    ['m_customaccel_scale', '<value>'],
    ['m_mousespeed', '<0/1/2>'],
    ['m_mouseaccel1', '<0/1>'],
    ['m_mouseaccel2', '<0/1>'],
    ['zoom_sensitivity_ratio_mouse', '<value>', 'Replaced by zoom_sensitivity_ratio in CS2'],
    ['sv_grenade_trajectory_time', '<seconds>'],
    ['sv_grenade_trajectory_thickness', '<value>'],
    ['sv_grenade_trajectory_dash', '<0/1>'],
  ]),

  // ===========================================================================
  // REFERENCE-ONLY (BLOCKED IN NETCON FOR SAFETY — SHOWN IN CATALOG WITH NOTES)
  // ===========================================================================
  ...expandGroup(
    'BOTH',
    'Restricted / Admin',
    false,
    [
      'quit',
      'exit',
      'disconnect',
      'retry',
      ['connect', '<ip:port>'],
      ['password', '"<password>"'],
      ['alias', '<name> "<commands>"'],
      ['bind', '<key> "<command>"'],
      ['unbind', '<key>'],
      'unbindall',
      'unbindalljoystick',
      'unbindallmousekeyboard',
      ['exec', '<filename>'],
      ['host_writeconfig', '[filename]'],
      ['sv_cheats', '<0/1>'],
      ['rcon', '<command>'],
      ['rcon_address', '<ip:port>'],
      ['rcon_password', '"<password>"'],
      ['sv_password', '"<password>"'],
      ['map', '<mapname>'],
      ['changelevel', '<mapname>'],
      ['kick', '<name>'],
      ['kickid', '<userid/steamid> [reason]'],
      ['banid', '<minutes> <userid/steamid> [kick]'],
      ['banip', '<minutes> <ip>'],
      ['removeid', '<steamid>'],
      ['removeip', '<ip>'],
      'writeid',
      'writeip',
      'noclip',
      'god',
      'gods',
      ['buddha', '<0/1>'],
      ['give', '<item_name>'],
      ['sv_infinite_ammo', '<0/1/2>'],
      ['sv_showimpacts', '<0/1/2/3>'],
      ['setpos', '<x> <y> <z>'],
      ['setang', '<pitch> <yaw> <roll>'],
      ['mp_restartgame', '<seconds>'],
      'mp_pause_match',
      'mp_unpause_match',
      'mp_swapteams',
      'mp_scrambleteams',
      'mp_switchteams',
      ['mp_teamname_1', '"<name>"'],
      ['mp_teamname_2', '"<name>"'],
      ['mp_teamflag_1', '"<code>"'],
      ['mp_teamflag_2', '"<code>"'],
      ['tv_enable', '<0/1>'],
      ['tv_record', '<filename>'],
      'tv_stoprecord',
      'tv_stop',
      ['bot_add', '[t|ct]'],
      ['bot_kick', '[all|t|ct]'],
      ['bot_kill', '[all|t|ct]'],
    ],
    'Blocked in StageX NetCon console for safety',
  ),
  ...expandGroup(
    'CS2_ONLY',
    'Restricted / Admin',
    false,
    [
      ['execifexists', '<filename>'],
      ['sv_grenade_trajectory_prac_pipreview', '<0/1>'],
      'sv_rethrow_last_grenade',
      ['mp_drop_knife_enable', '<0/1>'],
      ['mp_drop_grenade_enable', '<0/1>'],
      ['subclass_change', '<id>'],
      ['subclass_create', '<id>'],
      ['sv_regeneration_force_on', '<0/1>'],
      ['enable_skeleton_draw', '<0/1>'],
      ['r_drawclipbrushes', '<0/1/2>'],
    ],
    'Blocked in StageX NetCon console for safety',
  ),
  ...expandGroup(
    'CSGO_ONLY',
    'Restricted / Admin',
    false,
    [
      ['bind_osx', '<key> "<command>"'],
      ['cl_lagcompensation', '<0/1>'],
      ['cl_predict', '<0/1>'],
      ['cl_predictweapons', '<0/1>'],
      ['sv_grenade_trajectory', '<0/1>'],
      ['cl_sim_grenade_trajectory', '<seconds>'],
      ['weapon_recoil_view_punch_extra', '<value>'],
      ['r_drawothermodels', '<1/2>'],
    ],
    'Blocked in StageX NetCon console for safety',
  ),
];

export const CS_CONSOLE_COMMAND_MAP: ReadonlyMap<string, CsConsoleCommandEntry> = new Map(
  CS_CONSOLE_COMMANDS.map((entry) => [entry.name.toLowerCase(), entry]),
);

export const ALLOWED_NETCON_COMMANDS: ReadonlySet<string> = new Set(
  CS_CONSOLE_COMMANDS.filter((entry) => entry.allowedInNetcon).map((entry) =>
    entry.name.toLowerCase(),
  ),
);

export const CS_CONSOLE_CATALOG_COUNTS = {
  total: CS_CONSOLE_COMMANDS.length,
  allowed: ALLOWED_NETCON_COMMANDS.size,
  both: CS_CONSOLE_COMMANDS.filter((c) => c.allowedInNetcon && c.compat === 'BOTH').length,
  cs2Only: CS_CONSOLE_COMMANDS.filter((c) => c.allowedInNetcon && c.compat === 'CS2_ONLY').length,
  csgoOnly: CS_CONSOLE_COMMANDS.filter((c) => c.allowedInNetcon && c.compat === 'CSGO_ONLY').length,
} as const;

export function getCommandCompatBadgeLabel(compat: CsCommandCompat): string {
  switch (compat) {
    case 'CS2_ONLY':
      return 'CS2';
    case 'CSGO_ONLY':
      return 'CS:GO';
    case 'BOTH':
    default:
      return 'BOTH';
  }
}

export function getCommandCompatWarning(
  commandName: string,
  targetGame?: string | null,
  detectedGameSource?: string | null,
): string | null {
  const entry = CS_CONSOLE_COMMAND_MAP.get(commandName.trim().toLowerCase());
  if (!entry || entry.compat === 'BOTH') return null;

  const activeGame =
    targetGame === 'CS2' || targetGame === 'CSGO_LEGACY'
      ? targetGame
      : detectedGameSource === 'CS2' || detectedGameSource === 'CSGO_LEGACY'
      ? detectedGameSource
      : null;

  if (entry.compat === 'CSGO_ONLY' && activeGame === 'CS2') {
    return entry.note
      ? `"${entry.name}" is CS:GO-specific (${entry.note}).`
      : `"${entry.name}" is CS:GO-specific and may be ignored or removed in CS2.`;
  }
  if (entry.compat === 'CS2_ONLY' && activeGame === 'CSGO_LEGACY') {
    return entry.note
      ? `"${entry.name}" is CS2-specific (${entry.note}).`
      : `"${entry.name}" is CS2-specific and unavailable in CS:GO Legacy.`;
  }
  return null;
}

export function searchConsoleCommands(
  query: string,
  filter: 'ALL' | CsCommandCompat = 'ALL',
  options?: { includeRestricted?: boolean; limit?: number },
): CsConsoleCommandEntry[] {
  const q = query.trim().toLowerCase().split(/\s+/)[0] ?? '';
  const includeRestricted = Boolean(options?.includeRestricted);
  const limit = options?.limit ?? 10;

  const pool = CS_CONSOLE_COMMANDS.filter((entry) => {
    if (!includeRestricted && !entry.allowedInNetcon) return false;
    if (filter !== 'ALL' && entry.compat !== filter) return false;
    if (!q) return true;
    return (
      entry.name.toLowerCase().includes(q) ||
      entry.category.toLowerCase().includes(q)
    );
  });

  if (q) {
    pool.sort((a, b) => {
      const aStarts = a.name.toLowerCase().startsWith(q) ? 0 : 1;
      const bStarts = b.name.toLowerCase().startsWith(q) ? 0 : 1;
      if (aStarts !== bStarts) return aStarts - bStarts;
      return a.name.localeCompare(b.name);
    });
  }

  return pool.slice(0, limit);
}
