import { execSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const SEMVER_RE = /^v?(\d+)\.(\d+)\.(\d+)$/;

function parseSemver(raw) {
  const match = String(raw || '').trim().match(SEMVER_RE);
  if (!match) return null;
  return {
    major: Number(match[1]),
    minor: Number(match[2]),
    patch: Number(match[3]),
  };
}

function compareSemver(a, b) {
  if (a.major !== b.major) return a.major - b.major;
  if (a.minor !== b.minor) return a.minor - b.minor;
  return a.patch - b.patch;
}

function formatSemver(v) {
  return `${v.major}.${v.minor}.${v.patch}`;
}

function getHighestGitTagVersion(cwd) {
  try {
    const out = execSync('git tag --list "v*"', {
      cwd,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    });
    let highest = null;
    for (const line of out.split(/\r?\n/)) {
      const parsed = parseSemver(line);
      if (parsed && (!highest || compareSemver(parsed, highest) > 0)) {
        highest = parsed;
      }
    }
    return highest;
  } catch {
    return null;
  }
}

const args = new Set(process.argv.slice(2));
const dryRun = args.has('--dry-run');
const bumpType = args.has('--major') ? 'major' : args.has('--minor') ? 'minor' : 'patch';

const repoRoot = process.cwd();
const pkgPath = path.join(repoRoot, 'package.json');
const pkgRaw = fs.readFileSync(pkgPath, 'utf8');
const pkg = JSON.parse(pkgRaw);

const pkgVersion = parseSemver(pkg.version) ?? { major: 1, minor: 0, patch: 0 };
const tagVersion = getHighestGitTagVersion(repoRoot);
const baseVersion =
  tagVersion && compareSemver(tagVersion, pkgVersion) > 0 ? tagVersion : pkgVersion;

const nextVersionObj =
  bumpType === 'major'
    ? { major: baseVersion.major + 1, minor: 0, patch: 0 }
    : bumpType === 'minor'
      ? { major: baseVersion.major, minor: baseVersion.minor + 1, patch: 0 }
      : { major: baseVersion.major, minor: baseVersion.minor, patch: baseVersion.patch + 1 };

const previousVersion = formatSemver(baseVersion);
const nextVersion = formatSemver(nextVersionObj);
const nextTag = `v${nextVersion}`;

if (!dryRun) {
  pkg.version = nextVersion;
  fs.writeFileSync(pkgPath, `${JSON.stringify(pkg, null, 2)}\n`, 'utf8');
}

const githubOutput = process.env.GITHUB_OUTPUT;
if (githubOutput) {
  fs.appendFileSync(
    githubOutput,
    `previous_version=${previousVersion}\nversion=${nextVersion}\ntag=${nextTag}\n`,
    'utf8',
  );
}

console.log(`${previousVersion} -> ${nextVersion} (${nextTag})`);
