import assert from 'node:assert/strict';
import test from 'node:test';
import {
  analyzeGitHubReleases,
  generateReleaseNotes,
  resolveFailedVersions,
} from './generate-release-notes.mjs';

test('rolls forward patch notes from failed/draft builds into the next successful release without duplicates', () => {
  const gitTagMap = new Map([
    ['1.0.9', '1.0.9'],
    ['1.0.10', '1.0.10'],
    ['1.0.11', '1.0.11'],
    ['1.0.12', '1.0.12'],
  ]);

  const releasesData = [
    {
      tag_name: '1.0.12',
      draft: true,
      prerelease: false,
      body: [
        '> **Draft Release:** The automated Windows desktop build did not complete for this push.',
        '',
        '## 1.0.12 Patch Notes',
        '',
        '- New Features & Improvements',
        '  - *Players .dem Roster Importer*: Upload a CS2 demo file to extract player profiles.',
        '- Bug Fixes',
        '  - *Pitch Black HUD Surfaces*: Removed hidden blue fallback textures.',
        '',
        '**Full Changelog:** https://github.com/n4wpe/StageX/compare/1.0.11...1.0.12',
      ].join('\n'),
    },
    {
      tag_name: '1.0.11',
      draft: true,
      prerelease: false,
      body: [
        '> **Draft Release:** The automated Windows desktop build did not complete for this push.',
        '',
        '## 1.0.11 Patch Notes',
        '',
        '- New Features & Improvements',
        '  - *Maintenance*: General maintenance and stability improvements for StageX HUD 1.0.11.',
      ].join('\n'),
    },
    {
      tag_name: '1.0.9',
      draft: false,
      prerelease: false,
      body: '## 1.0.9 Patch Notes\n\n- New Features & Improvements\n  - Previous published release',
    },
  ];

  const commitsByRange = new Map([
    ['1.0.9..1.0.10', ['feat: Add smart in-place NSIS installer updater']],
    ['1.0.10..1.0.11', ['feat: Universal Calps Sans killfeed font with Source Han Sans fallback']],
    ['1.0.12..HEAD', ['fix: Declare NSIS installer variables before customWelcomePage']],
  ]);

  const md = generateReleaseNotes({
    version: '1.0.13',
    previousVersion: '1.0.12',
    releasesData,
    repoSlug: 'n4wpe/StageX',
    gitTagMap,
    readCommitsFn: (fromRef, toRef) => commitsByRange.get(`${fromRef}..${toRef}`) ?? [],
  });

  assert.match(md, /## 1\.0\.13 Patch Notes/);
  assert.match(md, /Includes patch notes carried forward from unpublished builds: 1\.0\.10, 1\.0\.11, 1\.0\.12/);
  assert.match(md, /Add smart in-place NSIS installer updater/);
  assert.match(md, /Universal Calps Sans killfeed font with Source Han Sans fallback/);
  assert.match(md, /\*Players \.dem Roster Importer\*: Upload a CS2 demo file to extract player profiles\./);
  assert.match(md, /\*Pitch Black HUD Surfaces\*: Removed hidden blue fallback textures\./);
  assert.match(md, /Declare NSIS installer variables before customWelcomePage/);
  assert.doesNotMatch(md, /Draft Release:/);
  assert.doesNotMatch(md, /General maintenance and stability improvements for StageX HUD 1\.0\.11/);
  assert.match(md, /\*\*Full Changelog:\*\* https:\/\/github\.com\/n4wpe\/StageX\/compare\/1\.0\.9\.\.\.1\.0\.13/);
});

test('stops rolling forward once a release is published normally', () => {
  const gitTagMap = new Map([
    ['1.0.9', '1.0.9'],
    ['1.0.10', '1.0.10'],
    ['1.0.13', '1.0.13'],
  ]);
  const releasesData = [
    { tag_name: '1.0.13', draft: false, prerelease: false, body: '## 1.0.13 Patch Notes' },
    { tag_name: '1.0.10', draft: true, prerelease: false, body: '## 1.0.10 Patch Notes' },
    { tag_name: '1.0.9', draft: false, prerelease: false, body: '## 1.0.9 Patch Notes' },
  ];

  const analysis = analyzeGitHubReleases(releasesData, '1.0.14');
  assert.equal(analysis.lastPublishedVersion, '1.0.13');

  const failed = resolveFailedVersions({
    currentVersion: '1.0.14',
    lastPublishedVersion: analysis.lastPublishedVersion,
    gitTagMap,
    draftBodies: analysis.draftBodies,
  });
  assert.deepEqual(failed, []);

  const md = generateReleaseNotes({
    version: '1.0.14',
    previousVersion: '1.0.13',
    releasesData,
    repoSlug: 'n4wpe/StageX',
    gitTagMap,
    readCommitsFn: (fromRef, toRef) =>
      fromRef === '1.0.13' && toRef === 'HEAD' ? ['feat: Clean follow-up release'] : [],
  });

  assert.doesNotMatch(md, /carried forward/);
  assert.match(md, /Clean follow-up release/);
  assert.match(md, /compare\/1\.0\.13\.\.\.1\.0\.14/);
});

test('merges curated PATCH_NOTES.md sections from failed versions together with new commits', () => {
  const gitTagMap = new Map([
    ['1.0.9', '1.0.9'],
    ['1.0.10', '1.0.10'],
  ]);
  const releasesData = [
    { tag_name: '1.0.9', draft: false, prerelease: false, body: 'published' },
  ];
  const patchNotesMarkdown = [
    '# StageX HUD Patch Notes',
    '',
    '## 1.0.10',
    '',
    '- New Features & Improvements',
    '  - *Smart Updater*: Auto-detects existing StageX installs on Windows.',
    '- Bug Fixes',
    '  - *Hotkey Boot Sync*: Applies saved desktop hotkeys immediately on startup.',
  ].join('\n');

  const md = generateReleaseNotes({
    version: '1.0.11',
    previousVersion: '1.0.10',
    releasesData,
    patchNotesMarkdown,
    repoSlug: 'n4wpe/StageX',
    gitTagMap,
    readCommitsFn: (fromRef, toRef) =>
      fromRef === '1.0.10' && toRef === 'HEAD'
        ? ['fix: Fixed NSIS variable scope warning']
        : [],
  });

  assert.match(md, /\*Smart Updater\*: Auto-detects existing StageX installs on Windows\./);
  assert.match(md, /\*Hotkey Boot Sync\*: Applies saved desktop hotkeys immediately on startup\./);
  assert.match(md, /Fixed NSIS variable scope warning/);
  assert.match(md, /compare\/1\.0\.9\.\.\.1\.0\.11/);
});

test('renders curated intro paragraphs at top and supports ## Unreleased fallback without duplicating on failed builds', () => {
  const gitTagMap = new Map([
    ['1.1.8', '1.1.8'],
  ]);
  const releasesData = [
    { tag_name: '1.1.8', draft: false, prerelease: false, body: 'published' },
  ];
  const patchNotesMarkdown = [
    '# StageX HUD Patch Notes',
    '',
    '## Unreleased',
    '',
    'This update makes OBS control and demo reviews smoother for first-time broadcasters.',
    '',
    '- New Features & Improvements',
    '  - *Overlay Cursor Mode*: Press Alt+I to click overlay controls without alt-tabbing.',
    '- Bug Fixes',
    '  - *OBS Reconnect*: Added clearer guidance when OBS WebSocket is turned off.',
  ].join('\n');

  const md = generateReleaseNotes({
    version: '1.1.9',
    previousVersion: '1.1.8',
    releasesData,
    patchNotesMarkdown,
    repoSlug: 'n4wpe/StageX',
    gitTagMap,
    readCommitsFn: () => [],
  });

  const introIdx = md.indexOf('This update makes OBS control');
  const featuresIdx = md.indexOf('- New Features & Improvements');
  const fixesIdx = md.indexOf('- Bug Fixes');
  assert.ok(introIdx > 0 && featuresIdx > introIdx && fixesIdx > featuresIdx);
  assert.match(md, /\*Overlay Cursor Mode\*: Press Alt\+I/);
  assert.match(md, /\*OBS Reconnect\*: Added clearer guidance/);
});

test('preserves multi-line commit body explanations when falling back to git commits', () => {
  const md = generateReleaseNotes({
    version: '1.1.10',
    previousVersion: '1.1.9',
    releasesData: [{ tag_name: '1.1.9', draft: false, prerelease: false, body: 'published' }],
    repoSlug: 'n4wpe/StageX',
    gitTagMap: new Map([['1.1.9', '1.1.9']]),
    readCommitsFn: () => [
      'feat: Add Team Workspace\nAdded cloud team workspace so remote crews can share rosters and HUD settings in real time.',
    ],
  });

  assert.match(
    md,
    /\*Add Team Workspace\*: Added cloud team workspace so remote crews can share rosters and HUD settings in real time\./,
  );
});

