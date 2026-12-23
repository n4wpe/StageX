import { execSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

function parseArg(flag) {
  const idx = process.argv.indexOf(flag);
  if (idx !== -1 && idx + 1 < process.argv.length) {
    return process.argv[idx + 1];
  }
  return '';
}

function escapeRegExp(str) {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function extractCuratedPatchNotes(markdown, version) {
  const cleanVer = version.replace(/^v/i, '');
  const headingRe = new RegExp(`^##\\s+v?${escapeRegExp(cleanVer)}\\b[^\\n]*$`, 'm');
  const match = headingRe.exec(markdown);
  if (!match) return null;

  const startIdx = match.index + match[0].length;
  const rest = markdown.slice(startIdx);
  const nextHeadingMatch = /^##\s+v?\d+\.\d+\.\d+\b/m.exec(rest);
  const section = (nextHeadingMatch ? rest.slice(0, nextHeadingMatch.index) : rest)
    .replace(/\n---\s*$/, '')
    .trim();

  return section || null;
}

function readGitCommitSubjects(previousTag) {
  try {
    const range = previousTag ? `${previousTag}..HEAD` : '-n 25';
    const cmd = previousTag
      ? `git log ${range} --pretty=format:%s`
      : `git log -n 25 --pretty=format:%s`;
    const output = execSync(cmd, {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    });
    return output
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter(
        (line) =>
          Boolean(line) &&
          !line.includes('[skip ci]') &&
          !line.toLowerCase().startsWith('chore(release):') &&
          !line.toLowerCase().startsWith('merge '),
      );
  } catch {
    return [];
  }
}

function buildAutoPatchNotes({ version, previousVersion, repoSlug, draftFallback }) {
  const prevTag = previousVersion ? `v${previousVersion.replace(/^v/i, '')}` : '';
  const tag = `v${version.replace(/^v/i, '')}`;
  const commits = readGitCommitSubjects(prevTag);

  const features = [];
  const fixes = [];
  const other = [];

  for (const raw of commits) {
    const cleaned = raw.replace(/^(feat|fix|perf|refactor|chore|docs|style|ci)(\([^)]*\))?:\s*/i, '');
    const formatted = cleaned.charAt(0).toUpperCase() + cleaned.slice(1);
    if (/^(fix|bug|hotfix)/i.test(raw) || /\b(fix|fixed|bug|stutter|lag|crash|overlap|collision)\b/i.test(raw)) {
      fixes.push(formatted);
    } else if (/^(feat|perf|ui|hud)/i.test(raw) || /\b(add|added|enable|enabled|upgrade|support|toggle|hotkey|overlay|accel)\b/i.test(raw)) {
      features.push(formatted);
    } else {
      other.push(formatted);
    }
  }

  const lines = [];
  if (draftFallback) {
    lines.push(
      '> **Draft Release:** The automated Windows desktop build did not complete for this push. Build `StageX-HUD-Setup.exe` and `StageX-HUD-Portable.exe` locally (`npm run electron:build:win` and `npm run electron:build:portable`), attach both files below, and click **Publish release**.',
      '',
    );
  }

  lines.push(`# StageX HUD ${tag}`, '');

  if (features.length > 0) {
    lines.push('### New Features & Improvements');
    for (const item of features) lines.push(`- ${item}`);
    lines.push('');
  }

  if (fixes.length > 0) {
    lines.push('### Bug Fixes & Performance');
    for (const item of fixes) lines.push(`- ${item}`);
    lines.push('');
  }

  if (other.length > 0) {
    lines.push('### Other Changes');
    for (const item of other) lines.push(`- ${item}`);
    lines.push('');
  }

  if (features.length === 0 && fixes.length === 0 && other.length === 0) {
    lines.push('### Changes', `- Maintenance and stability updates for StageX HUD ${tag}.`, '');
  }

  lines.push(
    '### Downloads & Quick Install',
    '| Package | Description |',
    '| :--- | :--- |',
    '| **`StageX-HUD-Setup.exe`** | Standard Windows Installer (recommended — creates Desktop & Start Menu shortcuts) |',
    '| **`StageX-HUD-Portable.exe`** | Standalone Portable Executable (no installation required) |',
    '',
    '> **OBS Browser Source URL:** `http://127.0.0.1:3000/hud?obs=true` (`1920×1080`, `60 FPS`, leave Custom CSS empty)',
  );

  if (repoSlug && prevTag && prevTag !== tag) {
    lines.push('', `**Full Changelog:** https://github.com/${repoSlug}/compare/${prevTag}...${tag}`);
  }

  return `${lines.join('\n')}\n`;
}

const version = parseArg('--version').replace(/^v/i, '');
const previousVersion = parseArg('--previous').replace(/^v/i, '');
const outPath = parseArg('--out') || 'release-notes.md';
const repoSlug = parseArg('--repo') || process.env.GITHUB_REPOSITORY || '';
const draftFallback = process.argv.includes('--draft-fallback');

if (!version) {
  console.error('Usage: node scripts/generate-release-notes.mjs --version <X.Y.Z> [--previous <X.Y.Z>] [--out release-notes.md]');
  process.exit(1);
}

const tag = `v${version}`;
const prevTag = previousVersion ? `v${previousVersion}` : '';
const patchNotesPath = path.join(process.cwd(), 'PATCH_NOTES.md');

let finalMarkdown = '';
if (fs.existsSync(patchNotesPath)) {
  const curated = extractCuratedPatchNotes(fs.readFileSync(patchNotesPath, 'utf8'), version);
  if (curated) {
    const headerLines = [];
    if (draftFallback) {
      headerLines.push(
        '> **Draft Release:** The automated Windows desktop build did not complete for this push. Build `StageX-HUD-Setup.exe` and `StageX-HUD-Portable.exe` locally (`npm run electron:build:win` and `npm run electron:build:portable`), attach both files below, and click **Publish release**.',
        '',
      );
    }
    headerLines.push(`# StageX HUD ${tag}`, '', curated);
    if (repoSlug && prevTag && prevTag !== tag) {
      headerLines.push('', `**Full Changelog:** https://github.com/${repoSlug}/compare/${prevTag}...${tag}`);
    }
    finalMarkdown = `${headerLines.join('\n')}\n`;
  }
}

if (!finalMarkdown) {
  finalMarkdown = buildAutoPatchNotes({
    version,
    previousVersion,
    repoSlug,
    draftFallback,
  });
}

fs.writeFileSync(path.resolve(process.cwd(), outPath), finalMarkdown, 'utf8');
console.log(`Generated release notes for ${tag} -> ${outPath}`);
