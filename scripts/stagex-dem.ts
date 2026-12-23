#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { parseDemoFileToReport } from '../server/demoParser/dualDemoParser';

function printUsage(): void {
  console.log(
    [
      'StageX Dual Demo Parser CLI (CS:GO HL2DEMO & CS2 PBDEMS2)',
      '',
      'Usage:',
      '  npm run parse-demo -- <input.dem> [options]',
      '',
      'Options:',
      '  -o, --out <file.json>     Output JSON file path (default: <input>.parsed.json, or "-" for stdout)',
      '  --telemetry-step <n>      Sample player telemetry every N ticks (default: 1)',
      '  --no-telemetry            Omit per-tick player telemetry array for smaller JSON output',
      '  --pretty                  Pretty-print JSON with 2-space indentation',
      '  -h, --help                Show help',
    ].join('\n'),
  );
}

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  if (args.length === 0 || args.includes('-h') || args.includes('--help')) {
    printUsage();
    process.exit(args.length === 0 ? 1 : 0);
  }

  let inputPath = '';
  let outPath = '';
  let telemetryStep = 1;
  let includeTelemetry = true;
  let pretty = false;

  for (let i = 0; i < args.length; i += 1) {
    const arg = args[i];
    if (arg === '-o' || arg === '--out') {
      outPath = args[++i] ?? '';
    } else if (arg === '--telemetry-step') {
      const parsed = Number.parseInt(args[++i] ?? '1', 10);
      if (Number.isFinite(parsed) && parsed >= 1) telemetryStep = parsed;
    } else if (arg === '--no-telemetry') {
      includeTelemetry = false;
    } else if (arg === '--pretty') {
      pretty = true;
    } else if (!arg.startsWith('-') && !inputPath) {
      inputPath = arg;
    }
  }

  if (!inputPath) {
    console.error('Error: missing input .dem file path.');
    printUsage();
    process.exit(1);
  }

  const resolvedInput = path.resolve(inputPath);
  if (!fs.existsSync(resolvedInput)) {
    console.error(`Error: file not found: ${resolvedInput}`);
    process.exit(1);
  }

  const targetOut =
    outPath === '-'
      ? '-'
      : outPath
      ? path.resolve(outPath)
      : `${resolvedInput.replace(/\.dem$/i, '')}.parsed.json`;

  const startedAt = Date.now();
  const report = await parseDemoFileToReport({
    demoPath: resolvedInput,
    originalFileName: path.basename(resolvedInput),
    telemetryStep,
    includeTelemetry,
    maxTelemetryFrames: 2_000_000,
    onProgress: (pct, stage) => {
      if (targetOut !== '-') {
        process.stderr.write(`[${String(pct).padStart(3, ' ')}%] ${stage}\n`);
      }
    },
  });

  const json = pretty ? JSON.stringify(report, null, 2) : JSON.stringify(report);
  if (targetOut === '-') {
    process.stdout.write(`${json}\n`);
    return;
  }

  fs.mkdirSync(path.dirname(targetOut), { recursive: true });
  fs.writeFileSync(targetOut, json, 'utf8');
  const elapsedMs = Date.now() - startedAt;

  console.log(
    [
      `Parsed ${report.matchMetadata.fileName} (${report.matchMetadata.engine} / ${report.matchMetadata.magic}) in ${elapsedMs}ms`,
      `Map: ${report.matchMetadata.mapName} | Tickrate: ${report.matchMetadata.serverTickrate}Hz | Score: CT ${report.matchMetadata.ctScore} - ${report.matchMetadata.tScore} T`,
      `Rounds: ${report.rounds.length} | Players: ${report.players.length} | Combat Events: ${report.combatEvents.length} | Telemetry Frames: ${report.playerTelemetry.length}`,
      `Output JSON written to: ${targetOut}`,
    ].join('\n'),
  );
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : String(err));
  process.exit(1);
});
