# StageX HUD Patch Notes

## v1.0.3

### Highlights & Performance
- **Zero-Stutter Background & OBS Broadcast Mode:** Fixed HUD stuttering and timer lag when OBS Studio or StageX Desktop is running behind Counter-Strike 2.
  - Disabled Chromium window occlusion (`CalculateNativeWinOcclusion`) and background timer throttling across all StageX Electron windows.
  - Added system suspension protection and elevated priority for the embedded local GSI relay server so Windows Efficiency Mode (EcoQoS) cannot starve live match updates.
  - Reduced redundant HUD re-renders by up to 3x via single-batch GSI state commits, 60 FPS frame-paced coalescing, and player stats deduplication.
  - Upgraded all remaining HUD animations, minimap gunshots/grenades, chroma-key video playback, killfeed exits, and C4/timeout progress bars to unthrottled Web Worker timers.
- **GPU Hardware Acceleration On by Default:** Enabled full Chromium GPU rasterization, accelerated 2D canvas, and hardware video decode by default in StageX Desktop (with an optional toggle under the `StageX` menu).
- **Observer Slot Allocation & Hotkey Accuracy:** Fixed 0-indexed CS2 observer slot normalization (`1–10` canonical mapping), automatic Left/Right side alignment for unassigned demos, and exact `1–0` spectator hotkey parity even in 4v5 / uneven rosters.
- **Automated Version & Release Pipeline:** Every push to GitHub now automatically increments the version, tags the release, builds the Windows desktop packages, and publishes release notes.

### Downloads & Quick Install
| Package | Description |
| :--- | :--- |
| **`StageX-HUD-Setup.exe`** | Standard Windows Installer (recommended for most users — creates Desktop & Start Menu shortcuts) |
| **`StageX-HUD-Portable.exe`** | Standalone Portable Executable (no installation required — run directly from any folder) |

> **OBS Browser Source URL:** `http://127.0.0.1:3000/hud?obs=true` (`1920×1080`, `60 FPS`, leave Custom CSS empty)

---

## v1.0.2

### Highlights & Improvements
- **Production Release Naming:** Removed the `Open Beta` suffix and standardized Windows release filenames to **`StageX-HUD-Setup.exe`** and **`StageX-HUD-Portable.exe`**.
- **Full Multi-Language Audit:** Completed a full localization pass across all 10 supported languages (English, Simplified Chinese, Traditional Chinese, Vietnamese, Russian, Portuguese, Spanish, German, French, and Polish).
- **Updated Beginner Setup Guide (ZH):** Regenerated the bundled Chinese PDF setup manual (`StageX-Setup-Guide-ZH.pdf`) for the desktop installer and portable workflows.

### Downloads & Quick Install
| Package | Description |
| :--- | :--- |
| **`StageX-HUD-Setup.exe`** | Standard Windows Installer |
| **`StageX-HUD-Portable.exe`** | Standalone Portable Executable |

---

## v1.0.1

### New Features
- **One-Click In-Game HUD Overlay Toggle:** Added an **Open HUD Overlay** toggle in the control panel (and `Ctrl+Shift+O` desktop shortcut) to launch a transparent, always-on-top, click-through HUD window directly over CS2 as an instant alternative to OBS Browser Source.
- **1v1 Auto-Switch Mode Toggle:** Added a toggle in Settings to enable or disable automatic transition of the left/right player sidebars into the dedicated 1v1 clutch layout.
- **Swap Teams Hotkey:** Added a keyboard shortcut for **Swap Teams** in the Match Manager with its keybind displayed cleanly in the UI.

### Visual & Layout Improvements
- **Player Card Refinements:** Moved the **Zeus x27** taser icon into the corner of each player card and relocated the **round kills counter** to the bottom row so long player IDs never collide with kills on the health bar.
- **Killfeed Chinese Typography (Source Han Sans SC):** Bundled **Source Han Sans SC** (weights 400, 500, 700) locally for reliable offline rendering in mainland China, paired with Source Sans and CJK `size-adjust` scaling so Chinese and English names align cleanly in cap height and vertical centering.

### Bug Fixes
- **Single-Wing Round Win Exclusivity:** Fixed an issue where **WINS THE ROUND** wings could slide out on both teams simultaneously when a bomb was defused or round-end / side-swap transitions overlapped.
