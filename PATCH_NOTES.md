# StageX HUD Patch Notes

## 1.0.4

### New Features & Improvements
- **Recording-Friendly GPU Mode (Hardware Acceleration Off by Default in Desktop):** Turned off Chromium GPU hardware acceleration by default in StageX Desktop (and allowed the background Director window to throttle naturally while unfocused behind CS2) so StageX uses zero GPU and leaves full GPU/encoder headroom for CS2 and OBS Studio recording with no game lag or audio/video desync. Users on dedicated two-PC setups can still toggle `Hardware Acceleration (GPU)` on anytime from the `StageX` menu.

### Bug Fixes
- **Eliminated First-Launch "Not Found" Screen:** Hardened StageX Desktop server startup to verify exclusive port availability (avoiding port `3001` companion collisions), require HTTP `200` + matching server PID from `/health` plus verified `200` HTML on `/director` before opening the window, and automatically retry if a transient startup load error occurs—so users never land on a blank `Not Found` screen or need to manually reload.

---

## 1.0.3

### New Features & Improvements
- **Automated GitHub Versioning & Windows Release Pipeline:** Added automated version bumping, tag creation, Windows desktop builds (`StageX-HUD-Setup.exe` & `StageX-HUD-Portable.exe`), and formatted patch notes generation on every push.

---

## 1.0.2

### New Features & Improvements
- **Production Release & Uniform Desktop Filenames:** Graduated out of Open Beta to `1.0.2` and standardized Windows release executables to `StageX-HUD-Setup.exe` and `StageX-HUD-Portable.exe` (with the bundled Chinese setup guide PDF updated to match).
- **Full 10-Language Localization Audit:** Completed a full translation pass across every screen, modal, tooltip, and control in all 10 supported languages (English, Simplified Chinese, Traditional Chinese, Vietnamese, Russian, Portuguese, Spanish, German, French, and Polish).
- **Automated GitHub Versioning & Release Pipeline:** Added a GitHub Actions workflow that automatically bumps to a new version on every push, builds `StageX-HUD-Setup.exe` and `StageX-HUD-Portable.exe`, writes formatted patch notes into the release description, and publishes the release (or creates a Draft Release automatically if the Windows build ever fails).

### Bug Fixes
- **Observer Slot Allocation & Spectator Hotkey Alignment (`1–0`):** Fixed 0-indexed CS2 observer slot normalization (`0–4` / `5–9` → canonical `1–10`) across server and client, auto-aligned unassigned demo Left/Right sides to match live observer slots, fixed `spec_player` slot targeting, and preserved exact `1–0` keyboard hotkey bindings even in uneven 4v5 rosters.
- **HUD Stutter & Lag When OBS Is Not On Top:** Eliminated HUD stuttering and timer clamping when OBS Studio or StageX Desktop is running behind CS2 by disabling Chromium window occlusion (`CalculateNativeWinOcclusion`) and background throttling in Electron, preventing Windows Efficiency Mode (EcoQoS) from starving the local GSI relay server, cutting redundant GSI HUD re-renders by 3x via single-batch 60 FPS frame coalescing, and upgrading all remaining HUD animations, chroma-key video playback, minimap effects, killfeed exits, and C4/timeout progress bars to high-framerate Web Worker timers.

---

## 1.0.1

### New Features & Improvements
- **One-Click In-Game HUD Overlay (Desktop):** Added an Open / Close HUD Overlay toggle button in the sidebar (and `Ctrl+Shift+O` in Electron) to launch a transparent, always-on-top, click-through overlay directly over CS2 as an alternative to manually adding `/hud?obs=true` in OBS. Integrated cleanly with both `StageX-HUD-Portable-1.0.1-Open-Beta.exe` and `StageX-HUD-Setup-1.0.1-Open-Beta.exe`.
- **Player Card Zeus x27 & Round Kills Layout:** Placed the Zeus x27 icon cleanly in the corner of each player's avatar frame when carried (dimmed when holstered, full brightness when active) and moved the round-kills crosshair badge to the bottom economy row so long player IDs on the health bar have full unobstructed room on both alive and dead cards.
- **1v1 Auto-Switch Mode Toggle:** Added an ON / OFF toggle under HUD Display Options (in both Match setup and Settings) to enable or disable automatic transition into the dedicated 1v1 clutch layout.
- **Team Swap Hotkey (`Alt+S`):** Added a keyboard shortcut to swap CT/T sides in the Match Manager and Director views (ignoring text inputs and open modals), with an `Alt+S` keybind badge shown directly on the swap button.
- **Offline Source Han Sans SC Killfeed & CJK Scaling:** Bundled local Source Sans 3 (Latin, Latin-Extended, Cyrillic) and Source Han Sans SC / Noto Sans SC (weights 400, 500, 700) WOFF2 fonts for reliable offline use, scaled CJK glyphs to 92% via `unicode-range` so Chinese and English names share balanced cap height, weight, and centered vertical alignment in the killfeed (and added the CJK fallback to player nameplates).

### Bug Fixes
- **Single-Wing Round Win & Bomb Callout Exclusivity:** Fixed the issue where both teams' "WINS THE ROUND" wings could slide out simultaneously after a bomb defuse, and hardened state cleanup across defuse, explosion, side-swap, freezetime, warmup, map changes, and round resets so only the rightful wing animates.
