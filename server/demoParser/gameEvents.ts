/**
 * GameEvents & CS2 Sub-tick Offset Decoder:
 * - Parses CSVCMsg_GameEventList descriptors (eventId -> event name + typed keys)
 * - Decodes CSVCMsg_GameEvent payloads
 * - Extracts CS2 sub-tick fractional offsets (`subtick_offset`, `attack_tick_fraction`,
 *   `CSubtickMoveStep` / simulation fractional ticks) for shots, movement, and deaths.
 */

import {
  decodeCSVCMsgGameEvent,
  decodeCSVCMsgGameEventList,
  type DecodedCSVCMsgGameEvent,
  type GameEventDescriptor,
} from './protobufDecoder';

export interface DecodedGameEventWithTick {
  tick: number;
  subtickOffset: number;
  event: DecodedCSVCMsgGameEvent;
}

export class GameEventDecoder {
  readonly descriptorsById = new Map<number, GameEventDescriptor>();
  readonly descriptorsByName = new Map<string, GameEventDescriptor>();
  readonly events: DecodedGameEventWithTick[] = [];

  subtickSamplesExtracted = 0;

  ingestGameEventList(payload: Uint8Array): GameEventDescriptor[] {
    const list = decodeCSVCMsgGameEventList(payload);
    for (const d of list) {
      this.descriptorsById.set(d.eventId, d);
      this.descriptorsByName.set(d.name, d);
    }
    return list;
  }

  ingestGameEvent(tick: number, payload: Uint8Array): DecodedGameEventWithTick {
    const event = decodeCSVCMsgGameEvent(payload, this.descriptorsById);
    const subtickOffset = extractSubtickOffset(event.keys);
    if (subtickOffset > 0) {
      this.subtickSamplesExtracted += 1;
    }
    const item: DecodedGameEventWithTick = {
      tick,
      subtickOffset,
      event,
    };
    this.events.push(item);
    return item;
  }
}

/**
 * Extracts normalized CS2 sub-tick fractional offset in [0, 1) from game event keys,
 * entity simulation fields (`m_nAttackTickFraction`, `CSubtickMoveStep`, `tick_fraction`),
 * or quantized `uint32` Q0.32/fixed-point tick fractions.
 */
export function extractSubtickOffset(
  record: Record<string, unknown>,
  fallbackFraction = 0,
): number {
  const candidates = [
    record.subtick_offset,
    record.subtickOffset,
    record.tick_fraction,
    record.frac,
    record.when,
    record.m_flAttackTickFraction,
    record.m_nAttackTickFraction,
    record.attack_tick_fraction,
    record.subtick,
  ];

  for (const val of candidates) {
    if (typeof val === 'number' && Number.isFinite(val)) {
      if (val >= 0 && val < 1) {
        return Number(val.toFixed(4));
      }
      // Some CS2 fields store fixed-point fraction over 2^32 or 10000
      if (val > 1 && val <= 10000) {
        return Number(((val % 1000) / 1000).toFixed(4));
      }
    }
  }

  if (Array.isArray(record.subtickMoves) && record.subtickMoves.length > 0) {
    const first = record.subtickMoves[0] as Record<string, unknown> | undefined;
    if (first && typeof first.when === 'number' && Number.isFinite(first.when)) {
      return Number(Math.max(0, Math.min(0.9999, first.when)).toFixed(4));
    }
  }

  return Number(Math.max(0, Math.min(0.9999, fallbackFraction)).toFixed(4));
}

export function hitgroupToLabel(raw: unknown): string {
  if (typeof raw === 'string' && raw.trim()) return raw.trim().toLowerCase();
  const n = Number(raw);
  switch (n) {
    case 0:
      return 'generic';
    case 1:
      return 'head';
    case 2:
      return 'chest';
    case 3:
      return 'stomach';
    case 4:
      return 'leftarm';
    case 5:
      return 'rightarm';
    case 6:
      return 'leftleg';
    case 7:
      return 'rightleg';
    case 10:
      return 'gear';
    default:
      return 'generic';
  }
}
