# StageX HUD Patch Notes

## 1.1.9

This update focuses on making live observing, demo reviews, and remote team collaboration feel effortless — especially if you're running StageX on a single PC or setting up your first CS2 / CS:GO broadcast.

- New Features & Improvements
  - *OBS Companion Controls (Start / Stop Record & Stream)*: Added live **Start Record / Stop Record** and **Start Stream / Stop Stream** toggle buttons with running timecodes and pulsing `REC` / `LIVE` badges across the desktop OBS panel, Mobile Copilot, and the in-game Open Overlay. Built so you can control OBS Studio directly from StageX like a real broadcast companion instead of constantly alt-tabbing back to OBS mid-round.
  - *Clickable Open Overlay Panels & Cleaner In-Game Layout*: Added a clickable OBS Companion bar (right next to the clickable Demo Speed bar, both styled in Calps Sans) inside the desktop Open Overlay (`Ctrl+Shift+O`). For the Open Overlay only, player avatars and the Players Alive box are hidden, side player cards are slightly scaled down, and the radar is enlarged — giving observers a cleaner, easier-to-read tactical view over the game while keeping your OBS Browser Source (`/hud?obs=true`) 100% untouched for viewers.
  - *Overlay Cursor / Interact Mode (`Alt+I`)*: When CS:GO or CS2 is focused, the game normally locks your mouse cursor so you can't click overlay buttons without alt-tabbing. Pressing **`Alt+I`** (rebindable in Settings → Hotkeys) now unlocks your cursor right on top of borderless CS:GO / CS2 so you can click Demo Speed or OBS controls in seconds, then snap straight back into the game by pressing **`Esc`**, pressing **`Alt+I`** again, or clicking any empty space outside the panels.
  - *Full CS:GO & CS2 NetCon Console with Windows Demo Paths*: Upgraded the Direct NetCon Command Console with a browsable, categorized catalog of safe commands tagged by **Both**, **CS2**, and **CS:GO**, complete with instant warnings if you type a CS:GO-only command while targeting CS2 (or vice versa). It also now accepts standard Windows file paths for `playdemo` and `record` (like `playdemo D:\demos\match.dem`) and automatically converts backslashes so demos launch smoothly while still blocking unsafe admin or cheat commands.
  - *Cloud Team Workspace & Account Upgrade*: Built our Cloud Sync configuration directly into desktop builds and expanded Team Workspace (`/workspace`) with Email & Password sign-in alongside Google login, real-time email verification detection, password reset, profile/password settings, Pending Invites, and room ownership transfer. This helps producers, observers, and casters collaborate remotely on the same match setup, rosters, and HUD settings right out of the box with zero manual config keys.
- Bug Fixes
  - *OBS WebSocket Connection Errors & Auto-Reconnect*: Replaced raw `connect ECONNREFUSED 127.0.0.1:4455` messages with clear step-by-step instructions to enable OBS WebSocket Server, added automatic `127.0.0.1` / `::1` loopback fallback and background retry when Auto-connect is enabled, and added a dismiss button on the error banner so temporary disconnects never get stuck on screen.
  - *Desktop Sign-In Popup & Email Verification Flow*: Fixed cases where Google sign-in popups could be blocked or stall inside the desktop app, and fixed permission errors right after verifying an email address by polling verification status in real time and refreshing session tokens automatically — so new users land smoothly in their workspace without clicking extra refresh buttons.
  - *Windows Backslash Rejection in NetCon Console*: Fixed the `"Command contains unsupported characters"` error when pasting Windows demo paths into `playdemo` or `record`, and raised the command length limit so long tournament folder and demo filenames work reliably.

---

## 1.1.0

- New Features & Improvements
  - *Team Workspace & Cloud Sync (`/workspace`)*: Added an optional Google sign-in Team Workspace backed by Firebase Firestore so production crews can create or join shared spaces via rotatable invite codes, manage Owner/Editor/Viewer roles, push/pull tournament setup, rosters, fixtures, branding, and HUD settings, and toggle Live Auto-Sync while keeping local production fully independent without login.
  - *Vietnamese Font Fallback*: Added Noto Sans fallback support for crisp Vietnamese diacritics across the HUD and interface.
  - *Automatic CS2 / CS:GO Format Detection*: Removed the manual MR12/MR15 chooser so halftime rules derive automatically from the active game source (`CS2` → MR12, `CS:GO` → MR15).
  - *Sequential Map Score & Overtime Animations*: Refined map score odometer transitions to fully exit before sliding in the new score, and sequenced the Overtime badge with the Freezetime Impact Player and Economy panels so they never overlap.
- Bug Fixes
  - *OBS Browser Source Parity & Persistent Shell Audio*: Batched high-frequency HUD/minimap/bar updates for smoother background OBS performance and kept non-HUD shell audio active across StageX admin pages when no OBS browser source is connected.

---

## 1.0.5

- New Features & Improvements
  - *Match Tab HUD Team Order Control*: Added a dedicated HUD Team Order selector inside Match → Match Setup (`CT Left · T Right`, `T Left · CT Right`, or `Team A Left`) to lock team placement across the top scoreboard, player sidebars, and 1v1 clutch view.
  - *Expanded Simplified Chinese (`简体中文`) Localization*: Completed Simplified Chinese translations across Director, Match & Veto, Teams, Players, Fixtures, Tournament, Theme, Live, HLAE, Demo Parser, Hotkeys, Announcement, Champions, Tournament MVP, and Dynamic Scene Composer panels.
- Bug Fixes
  - *Match-Start HUD Flicker (Up to 10s Warmup/Round 1 Glitch)*: Hardened both server and client round-progression guards to reject out-of-order CS2 GSI packets by timestamp, preserve the active round phase across partial startup packets and warmup countdown flickers, stop Round 1 (`0–0`) ticks from wiping planted bomb or round stats, filter GOTV observers/unassigned spectators out of player slots, skip the 5-second scoreboard wing delay on warmup-to-Round-1 start, and remove duplicate legacy `'gsi'` telemetry on StageX clients.
  - *HUD Overlay Buffering & CPU Overhead*: Updated default CS2 GSI config values to a 50ms buffer/throttle, added server-side priority-aware WebSocket coalescing (instant flush on kills, HP, bomb, focus, and phase changes; ~30 FPS coalescing for routine movement ticks), batched secondary client state updates inside the `?overlay=true` throttle window, skipped idle minimap re-renders, disabled software `backdrop-filter` and `will-change` layer bloat inside the Electron overlay, and reduced CPU chroma-key fallback canvas overhead.
  - *Team Swap Snap-Back & Avatar Hotkey Numbers After Swapping*: Locked manual side swaps across both client and server half-trackers with immediate server sync so swapped team sides no longer snap back when a round ends, and preserved each player's real CS2 observer hotkey number (`1–5` / `6–0`) next to their avatar when teams swap sides.
  - *Manually Added SteamID64 Players Disappearing After Round Settle*: Fixed a remote-sync state-flag race condition where background audio/telemetry events could swallow local edits and let round-end server syncs overwrite newly added players; player additions, edits, and deletions now persist immediately to the backend database.
  - *Workaround for Persistent Match-Start Delay*: If you upgraded from an older build and still see the ~10-second match-start delay/stutter, press `Win + R`, type `appdata`, open the `Roaming` folder, and delete the StageX folder (`StageX HUD` / `stagex-hud`). **Warning:** This deletes all saved players, teams, avatars, and local settings — back up that folder (especially `db` and `uploads`) before deleting it.

---

## 1.0.4

- New Features & Improvements
  - *Configurable Hotkeys & Settings Tab (Team Swap Moved to `Alt+Y`)*: Replaced the default Team Swap shortcut `Alt+S` (which conflicted with CS2's chicken nickname toggle) with `Alt+Y`, and added a dedicated Hotkeys tab under Settings where you can customize, clear, or reset 11 shortcuts across Match (`Swap CT / T Sides`), Broadcast & Desktop (`Toggle In-Game HUD Overlay`, `Cut Preview Scene to Air`, `Force Sync OBS / HUD`, `Replay HUD Entrance Animations`), and HUD Visibility (`Alt+1`–`Alt+5` module toggles and `Alt+C` 1v1 auto-switch), including optional global desktop shortcuts inside StageX Desktop.
  - *Recording-Friendly GPU Mode (Hardware Acceleration Off by Default in Desktop)*: Turned off Chromium GPU hardware acceleration by default in StageX Desktop (and allowed the background Director window to throttle naturally while unfocused behind CS2) so StageX uses zero GPU and leaves full GPU/encoder headroom for CS2 and OBS Studio recording with no game lag or audio/video desync. Users on dedicated two-PC setups can still toggle `Hardware Acceleration (GPU)` on anytime from the `StageX` menu.
- Bug Fixes
  - *Freezetime Round/Phase Ping-Pong & Solid-Red HP Bar Flash*: Added a server and client round-progression regression guard to drop transient out-of-order GSI/replay packets that caused the HUD to flicker back and forth between the previous round's `over` state and the new round's `freezetime`, included player roster/HP/money digests in payload deduplication so freezetime spawn/buy updates never get dropped, and suppressed the trailing red HP ghost bar during respawn, healing, and freezetime transitions.
  - *First-Launch "Not Found" Screen*: Hardened StageX Desktop server startup to verify exclusive port availability (avoiding port `3001` companion collisions), require HTTP `200` + matching server PID from `/health` plus verified `200` HTML on `/director` before opening the window, and automatically retry if a transient startup load error occurs—so users never land on a blank `Not Found` screen or need to manually reload.

---

## 1.0.3

- New Features & Improvements
  - *Automated GitHub Versioning & Windows Release Pipeline*: Added automated version bumping, tag creation, Windows desktop builds (`StageX-HUD-Setup.exe` & `StageX-HUD-Portable.exe`), and formatted patch notes generation on every push.

---

## 1.0.2

- New Features & Improvements
  - *Production Release & Uniform Desktop Filenames*: Graduated out of Open Beta to `1.0.2` and standardized Windows release executables to `StageX-HUD-Setup.exe` and `StageX-HUD-Portable.exe` (with the bundled Chinese setup guide PDF updated to match).
  - *Full 10-Language Localization Audit*: Completed a full translation pass across every screen, modal, tooltip, and control in all 10 supported languages (English, Simplified Chinese, Traditional Chinese, Vietnamese, Russian, Portuguese, Spanish, German, French, and Polish).
  - *Automated GitHub Versioning & Release Pipeline*: Added a GitHub Actions workflow that automatically bumps to a new version on every push, builds `StageX-HUD-Setup.exe` and `StageX-HUD-Portable.exe`, writes formatted patch notes into the release description, and publishes the release (or creates a Draft Release automatically if the Windows build ever fails).
- Bug Fixes
  - *Observer Slot Allocation & Spectator Hotkey Alignment (`1–0`)*: Fixed 0-indexed CS2 observer slot normalization (`0–4` / `5–9` → canonical `1–10`) across server and client, auto-aligned unassigned demo Left/Right sides to match live observer slots, fixed `spec_player` slot targeting, and preserved exact `1–0` keyboard hotkey bindings even in uneven 4v5 rosters.
  - *HUD Stutter & Lag When OBS Is Not On Top*: Eliminated HUD stuttering and timer clamping when OBS Studio or StageX Desktop is running behind CS2 by disabling Chromium window occlusion (`CalculateNativeWinOcclusion`) and background throttling in Electron, preventing Windows Efficiency Mode (EcoQoS) from starving the local GSI relay server, cutting redundant GSI HUD re-renders by 3x via single-batch 60 FPS frame coalescing, and upgrading all remaining HUD animations, chroma-key video playback, minimap effects, killfeed exits, and C4/timeout progress bars to high-framerate Web Worker timers.

---

## 1.0.1

- New Features & Improvements
  - *One-Click In-Game HUD Overlay (Desktop)*: Added an Open / Close HUD Overlay toggle button in the sidebar (and `Ctrl+Shift+O` in Electron) to launch a transparent, always-on-top, click-through overlay directly over CS2 as an alternative to manually adding `/hud?obs=true` in OBS. Integrated cleanly with both `StageX-HUD-Portable-1.0.1-Open-Beta.exe` and `StageX-HUD-Setup-1.0.1-Open-Beta.exe`.
  - *Player Card Zeus x27 & Round Kills Layout*: Placed the Zeus x27 icon cleanly in the corner of each player's avatar frame when carried (dimmed when holstered, full brightness when active) and moved the round-kills crosshair badge to the bottom economy row so long player IDs on the health bar have full unobstructed room on both alive and dead cards.
  - *1v1 Auto-Switch Mode Toggle*: Added an ON / OFF toggle under HUD Display Options (in both Match setup and Settings) to enable or disable automatic transition into the dedicated 1v1 clutch layout.
  - *Team Swap Hotkey (`Alt+S`)*: Added a keyboard shortcut to swap CT/T sides in the Match Manager and Director views (ignoring text inputs and open modals), with an `Alt+S` keybind badge shown directly on the swap button.
  - *Offline Source Han Sans SC Killfeed & CJK Scaling*: Bundled local Source Sans 3 (Latin, Latin-Extended, Cyrillic) and Source Han Sans SC / Noto Sans SC (weights 400, 500, 700) WOFF2 fonts for reliable offline use, scaled CJK glyphs to 92% via `unicode-range` so Chinese and English names share balanced cap height, weight, and centered vertical alignment in the killfeed (and added the CJK fallback to player nameplates).
- Bug Fixes
  - *Single-Wing Round Win & Bomb Callout Exclusivity*: Fixed the issue where both teams' "WINS THE ROUND" wings could slide out simultaneously after a bomb defuse, and hardened state cleanup across defuse, explosion, side-swap, freezetime, warmup, map changes, and round resets so only the rightful wing animates.
