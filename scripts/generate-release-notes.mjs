import { execSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const SEMVER_RE = /^v?(\d+)\.(\d+)\.(\d+)$/;

export function parseSemver(raw) {
  const match = String(raw || '').trim().match(SEMVER_RE);
  if (!match) return null;
  return {
    major: Number(match[1]),
    minor: Number(match[2]),
    patch: Number(match[3]),
  };
}

export function compareSemver(a, b) {
  const pa = typeof a === 'string' ? parseSemver(a) : a;
  const pb = typeof b === 'string' ? parseSemver(b) : b;
  if (!pa && !pb) return 0;
  if (!pa) return -1;
  if (!pb) return 1;
  if (pa.major !== pb.major) return pa.major - pb.major;
  if (pa.minor !== pb.minor) return pa.minor - pb.minor;
  return pa.patch - pb.patch;
}

export function normalizeVersion(raw) {
  return String(raw || '').trim().replace(/^v/i, '');
}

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

export function extractCuratedPatchNotes(markdown, version) {
  const cleanVer = normalizeVersion(version);
  if (!cleanVer || !markdown) return null;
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

export function extractUnreleasedPatchNotes(markdown) {
  if (!markdown) return null;
  const headingRe = /^##\s+(?:unreleased|next)\b[^\n]*$/im;
  const match = headingRe.exec(markdown);
  if (!match) return null;

  const startIdx = match.index + match[0].length;
  const rest = markdown.slice(startIdx);
  const nextHeadingMatch = /^##\s+(?:v?\d+\.\d+\.\d+|unreleased|next)\b/im.exec(rest);
  const section = (nextHeadingMatch ? rest.slice(0, nextHeadingMatch.index) : rest)
    .replace(/\n---\s*$/, '')
    .trim();

  return section || null;
}

export function parseStructuredPatchSection(sectionMarkdown) {
  const introLines = [];
  const features = [];
  const fixes = [];
  const extraLines = [];
  if (!sectionMarkdown) return { introLines, features, fixes, extraLines };

  // Strip draft warning banners, rolled-forward notices, version headings, and changelog links
  const cleanedLines = sectionMarkdown
    .split(/\r?\n/)
    .filter((line) => {
      const trimmed = line.trim();
      if (/^>\s*\*\*Draft Release:\*\*/i.test(trimmed)) return false;
      if (/^>\s*\*Includes patch notes carried forward/i.test(trimmed)) return false;
      if (/^##\s+v?\d+\.\d+\.\d+\b/i.test(trimmed)) return false;
      if (/^\*\*Full Changelog:\*\*/i.test(trimmed)) return false;
      return true;
    });

  let activeSection = null;
  for (const line of cleanedLines) {
    const trimmed = line.trim();
    if (!trimmed) continue;

    if (/^[-*]\s*New Features\s*&\s*Improvements\s*$/i.test(trimmed) || /^###\s*New Features/i.test(trimmed)) {
      activeSection = 'features';
      continue;
    }
    if (/^[-*]\s*Bug Fixes\s*$/i.test(trimmed) || /^###\s*Bug Fixes/i.test(trimmed)) {
      activeSection = 'fixes';
      continue;
    }

    const bulletMatch = /^\s*[-*]\s+(.+)$/.exec(line);
    if (bulletMatch) {
      const bulletBody = bulletMatch[1].trim();
      // Ignore auto-generated fallback maintenance placeholder when rolling forward
      if (/^\*Maintenance\*:\s*General maintenance and stability improvements for StageX HUD/i.test(bulletBody)) {
        continue;
      }
      const formatted = `  - ${bulletBody}`;
      if (activeSection === 'fixes') {
        fixes.push(formatted);
      } else {
        features.push(formatted);
      }
    } else if (activeSection === null && features.length === 0 && fixes.length === 0) {
      introLines.push(trimmed);
    } else {
      extraLines.push(line);
    }
  }

  return { introLines, features, fixes, extraLines };
}

function readGitTagMap(cwd = process.cwd()) {
  const tagMap = new Map();
  try {
    const output = execSync('git tag --list', {
      cwd,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    });
    for (const rawLine of output.split(/\r?\n/)) {
      const tag = rawLine.trim();
      if (!tag || !parseSemver(tag)) continue;
      const clean = normalizeVersion(tag);
      // Prefer exact tag matching clean version if both 1.0.0 and v1.0.0 somehow exist
      if (!tagMap.has(clean) || tag === clean) {
        tagMap.set(clean, tag);
      }
    }
  } catch {
    // Non-git or empty repo fallback
  }
  return tagMap;
}

function readGitCommitSubjects(fromRef, toRef = 'HEAD', cwd = process.cwd()) {
  try {
    const range = fromRef ? `${fromRef}..${toRef}` : toRef;
    const cmd = fromRef
      ? `git log ${range} --pretty=format:%x1e%s%x1f%b`
      : `git log -n 25 ${toRef} --pretty=format:%x1e%s%x1f%b`;
    const output = execSync(cmd, {
      cwd,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    });
    const entries = [];
    for (const rawRecord of output.split('\x1e')) {
      const record = rawRecord.trim();
      if (!record) continue;
      const [rawSubject = '', rawBody = ''] = record.split('\x1f');
      const subject = rawSubject.trim();
      if (
        !subject ||
        subject.includes('[skip ci]') ||
        subject.toLowerCase().startsWith('chore(release):') ||
        subject.toLowerCase().startsWith('merge ')
      ) {
        continue;
      }
      const bodyLines = rawBody
        .split(/\r?\n/)
        .map((line) => line.trim())
        .filter(
          (line) =>
            Boolean(line) &&
            !/^(co-authored-by|signed-off-by|reviewed-by|change-id):/i.test(line),
        );
      if (bodyLines.length > 0) {
        // Keep the first explanatory paragraph/sentence from the commit body so fallback notes explain the "why"
        const summaryBody = bodyLines.join(' ').replace(/\s+/g, ' ').trim();
        entries.push(`${subject}\n${summaryBody}`);
      } else {
        entries.push(subject);
      }
    }
    return entries;
  } catch {
    return [];
  }
}

export function formatPatchNoteBullet(text) {
  const trimmed = String(text || '').trim().replace(/^-\s+/, '');
  const colonIdx = trimmed.indexOf(':');
  if (colonIdx > 0 && colonIdx <= 64) {
    const title = trimmed.slice(0, colonIdx).replace(/^[*_`]+|[*_`]+$/g, '').trim();
    const body = trimmed.slice(colonIdx + 1).trim();
    if (title && body) {
      return `  - *${title}*: ${body}`;
    }
  }
  return `  - ${trimmed}`;
}

export function classifyCommitsToBullets(commits) {
  const features = [];
  const fixes = [];

  for (const raw of commits) {
    const [rawSubject = '', ...restLines] = String(raw || '').split(/\r?\n/);
    const subjectTrimmed = rawSubject.trim();
    if (!subjectTrimmed) continue;
    const bodyDetail = restLines.join(' ').replace(/\s+/g, ' ').trim();
    const cleaned = subjectTrimmed.replace(
      /^(feat|fix|perf|refactor|chore|docs|style|ci)(\([^)]*\))?:\s*/i,
      '',
    );
    const formattedSubject = cleaned.charAt(0).toUpperCase() + cleaned.slice(1);
    const combined = bodyDetail
      ? `${formattedSubject.replace(/[.:]+$/, '')}: ${bodyDetail}`
      : formattedSubject;
    const bullet = formatPatchNoteBullet(combined);
    if (
      /^(fix|bug|hotfix)/i.test(subjectTrimmed) ||
      /\b(fix|fixed|bug|stutter|lag|crash|overlap|collision)\b/i.test(subjectTrimmed)
    ) {
      fixes.push(bullet);
    } else {
      features.push(bullet);
    }
  }

  return { features, fixes };
}

function dedupeBullets(items) {
  const seen = new Set();
  const out = [];
  for (const item of items) {
    const key = item
      .toLowerCase()
      .replace(/[*_`]/g, '')
      .replace(/\s+/g, ' ')
      .trim();
    if (!key || seen.has(key)) continue;
    seen.add(key);
    out.push(item);
  }
  return out;
}

export function analyzeGitHubReleases(releasesData, currentVersion) {
  const flatReleases = Array.isArray(releasesData)
    ? releasesData.flat(Infinity).filter((r) => r && typeof r === 'object')
    : [];

  let lastPublishedVersion = '';
  let lastPublishedTag = '';
  const draftBodies = new Map();

  for (const rel of flatReleases) {
    const rawTag = String(rel.tag_name || rel.tagName || '').trim();
    if (!parseSemver(rawTag)) continue;
    const clean = normalizeVersion(rawTag);
    if (compareSemver(clean, currentVersion) >= 0) continue;

    const isDraft = Boolean(rel.draft ?? rel.isDraft);
    const isPrerelease = Boolean(rel.prerelease ?? rel.isPrerelease);

    if (isDraft) {
      const body = String(rel.body || '').trim();
      if (body) {
        draftBodies.set(clean, body);
      }
      continue;
    }

    if (!isPrerelease) {
      if (!lastPublishedVersion || compareSemver(clean, lastPublishedVersion) > 0) {
        lastPublishedVersion = clean;
        lastPublishedTag = rawTag;
      }
    }
  }

  return {
    lastPublishedVersion,
    lastPublishedTag,
    draftBodies,
  };
}

export function resolveFailedVersions({
  currentVersion,
  lastPublishedVersion,
  gitTagMap,
  draftBodies,
}) {
  if (!lastPublishedVersion || compareSemver(lastPublishedVersion, currentVersion) >= 0) {
    return [];
  }

  const candidateSet = new Set();
  for (const cleanVer of gitTagMap.keys()) {
    if (
      compareSemver(cleanVer, lastPublishedVersion) > 0 &&
      compareSemver(cleanVer, currentVersion) < 0
    ) {
      candidateSet.add(cleanVer);
    }
  }
  for (const cleanVer of draftBodies.keys()) {
    if (
      compareSemver(cleanVer, lastPublishedVersion) > 0 &&
      compareSemver(cleanVer, currentVersion) < 0
    ) {
      candidateSet.add(cleanVer);
    }
  }

  return Array.from(candidateSet).sort(compareSemver);
}

export function generateReleaseNotes({
  version,
  previousVersion = '',
  lastPublishedVersion = '',
  releasesData = [],
  patchNotesMarkdown = '',
  repoSlug = '',
  draftFallback = false,
  gitTagMap = null,
  readCommitsFn = null,
  cwd = process.cwd(),
}) {
  const cleanVer = normalizeVersion(version);
  const prevClean = normalizeVersion(previousVersion);
  const tagMap = gitTagMap ?? readGitTagMap(cwd);
  const getCommits = readCommitsFn ?? ((fromRef, toRef) => readGitCommitSubjects(fromRef, toRef, cwd));

  const ghAnalysis = analyzeGitHubReleases(releasesData, cleanVer);
  const effectiveLastPublished = normalizeVersion(lastPublishedVersion) || ghAnalysis.lastPublishedVersion;

  const failedVersions = resolveFailedVersions({
    currentVersion: cleanVer,
    lastPublishedVersion: effectiveLastPublished,
    gitTagMap: tagMap,
    draftBodies: ghAnalysis.draftBodies,
  });

  // Base tag for the Full Changelog link: prefer the last published release if known
  const compareBaseClean = effectiveLastPublished || prevClean;
  const compareBaseTag =
    (compareBaseClean && tagMap.get(compareBaseClean)) ||
    (effectiveLastPublished && ghAnalysis.lastPublishedTag) ||
    compareBaseClean;

  const targetVersions = [...failedVersions, cleanVer];
  const allIntroLines = [];
  const allFeatures = [];
  const allFixes = [];
  const allExtraLines = [];

  let sliceStartRef = compareBaseTag || '';

  for (const sliceVer of targetVersions) {
    const isCurrent = sliceVer === cleanVer;
    const sliceEndRef = isCurrent ? 'HEAD' : (tagMap.get(sliceVer) || '');

    // 1. Prefer curated PATCH_NOTES.md entry if available for this version
    //    (and allow an ## Unreleased fallback section for the active release)
    const curated =
      extractCuratedPatchNotes(patchNotesMarkdown, sliceVer) ||
      (isCurrent ? extractUnreleasedPatchNotes(patchNotesMarkdown) : null);
    if (curated) {
      const parsed = parseStructuredPatchSection(curated);
      allIntroLines.push(...parsed.introLines);
      allFeatures.push(...parsed.features);
      allFixes.push(...parsed.fixes);
      allExtraLines.push(...parsed.extraLines);
      if (sliceEndRef && !isCurrent) sliceStartRef = sliceEndRef;
      continue;
    }

    // 2. For failed versions, honor any non-empty draft release patch notes (including manual edits)
    if (!isCurrent && ghAnalysis.draftBodies.has(sliceVer)) {
      const parsedDraft = parseStructuredPatchSection(ghAnalysis.draftBodies.get(sliceVer));
      if (
        parsedDraft.introLines.length > 0 ||
        parsedDraft.features.length > 0 ||
        parsedDraft.fixes.length > 0 ||
        parsedDraft.extraLines.length > 0
      ) {
        allIntroLines.push(...parsedDraft.introLines);
        allFeatures.push(...parsedDraft.features);
        allFixes.push(...parsedDraft.fixes);
        allExtraLines.push(...parsedDraft.extraLines);
        if (sliceEndRef) sliceStartRef = sliceEndRef;
        continue;
      }
    }

    // 3. Fall back to git commits for this version slice
    if (isCurrent || sliceEndRef) {
      const commits = getCommits(sliceStartRef, sliceEndRef || 'HEAD');
      const classified = classifyCommitsToBullets(commits);
      allFeatures.push(...classified.features);
      allFixes.push(...classified.fixes);
      if (sliceEndRef && !isCurrent) sliceStartRef = sliceEndRef;
    }
  }

  const introLines = dedupeBullets(allIntroLines);
  const features = dedupeBullets(allFeatures);
  const fixes = dedupeBullets(allFixes);

  const lines = [];
  if (draftFallback) {
    lines.push(
      '> **Draft Release:** The automated Windows desktop build did not complete for this push. Build `StageX-HUD-Setup.exe` and `StageX-HUD-Portable.exe` locally (`npm run electron:build:win` and `npm run electron:build:portable`), attach both files below, and click **Publish release**.',
      '',
    );
  }

  lines.push(`## ${cleanVer} Patch Notes`, '');

  if (failedVersions.length > 0) {
    lines.push(
      `> *Includes patch notes carried forward from unpublished builds: ${failedVersions.join(', ')}*`,
      '',
    );
  }

  if (introLines.length > 0) {
    for (const intro of introLines) lines.push(intro);
    lines.push('');
  }

  if (features.length > 0) {
    lines.push('- New Features & Improvements');
    for (const item of features) lines.push(item);
  }

  if (fixes.length > 0) {
    lines.push('- Bug Fixes');
    for (const item of fixes) lines.push(item);
  }

  if (allExtraLines.length > 0) {
    if (features.length > 0 || fixes.length > 0) lines.push('');
    lines.push(...allExtraLines);
  }

  if (introLines.length === 0 && features.length === 0 && fixes.length === 0 && allExtraLines.length === 0) {
    lines.push(
      '- New Features & Improvements',
      `  - *Maintenance*: General maintenance and stability improvements for StageX HUD ${cleanVer}.`,
    );
  }

  if (repoSlug && compareBaseTag && compareBaseTag !== cleanVer) {
    lines.push('', `**Full Changelog:** https://github.com/${repoSlug}/compare/${compareBaseTag}...${cleanVer}`);
  }

  return `${lines.join('\n')}\n`;
}

function runCli() {
  const version = normalizeVersion(parseArg('--version'));
  const previousVersion = normalizeVersion(parseArg('--previous'));
  const lastPublishedVersion = normalizeVersion(parseArg('--last-published'));
  const releasesJsonPath = parseArg('--releases-json');
  const outPath = parseArg('--out') || 'release-notes.md';
  const repoSlug = parseArg('--repo') || process.env.GITHUB_REPOSITORY || '';
  const draftFallback = process.argv.includes('--draft-fallback');

  if (!version) {
    console.error(
      'Usage: node scripts/generate-release-notes.mjs --version <X.Y.Z> [--previous <X.Y.Z>] [--last-published <X.Y.Z>] [--releases-json github-releases.json] [--out release-notes.md]',
    );
    process.exit(1);
  }

  let releasesData = [];
  if (releasesJsonPath) {
    const resolvedReleasesPath = path.resolve(process.cwd(), releasesJsonPath);
    if (fs.existsSync(resolvedReleasesPath)) {
      try {
        releasesData = JSON.parse(fs.readFileSync(resolvedReleasesPath, 'utf8'));
      } catch (err) {
        console.warn(`Warning: Failed to parse ${releasesJsonPath}:`, err instanceof Error ? err.message : String(err));
      }
    }
  }

  const patchNotesPath = path.join(process.cwd(), 'PATCH_NOTES.md');
  const patchNotesMarkdown = fs.existsSync(patchNotesPath)
    ? fs.readFileSync(patchNotesPath, 'utf8')
    : '';

  const finalMarkdown = generateReleaseNotes({
    version,
    previousVersion,
    lastPublishedVersion,
    releasesData,
    patchNotesMarkdown,
    repoSlug,
    draftFallback,
  });

  fs.writeFileSync(path.resolve(process.cwd(), outPath), finalMarkdown, 'utf8');
  console.log(`Generated release notes for ${version} -> ${outPath}`);
}

const isDirectExecution =
  process.argv[1] && pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url;

if (isDirectExecution) {
  runCli();
}
