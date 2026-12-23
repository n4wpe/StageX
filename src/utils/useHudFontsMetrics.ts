import { useEffect, useState } from 'react';
import type { HudFontsConfig } from '../types/stagex';
import {
  clampFontJustificationScale,
  getLatestHudFontsMetrics,
  HUD_FONT_SLOT_IDS,
  normalizeHudFontsConfig,
  resolveEffectiveSlotScale,
  resolveGlobalHudFontScalePct,
  subscribeHudFontsMetrics,
  type HudFontsMetricsSnapshot,
} from './hudFonts';

export function useHudFontsMetrics(config?: HudFontsConfig | null): HudFontsMetricsSnapshot {
  const [snapshot, setSnapshot] = useState<HudFontsMetricsSnapshot>(() =>
    getLatestHudFontsMetrics(),
  );

  useEffect(() => {
    const sync = () => setSnapshot(getLatestHudFontsMetrics());
    const unsubscribe = subscribeHudFontsMetrics(sync);
    sync();
    return unsubscribe;
  }, []);

  const normalized = normalizeHudFontsConfig(config);
  const globalScalePct = resolveGlobalHudFontScalePct(normalized);
  const merged = {} as HudFontsMetricsSnapshot;
  for (const slotId of HUD_FONT_SLOT_IDS) {
    const slot = normalized[slotId];
    const cached = snapshot[slotId];
    const widthMatchScale =
      slot.source === 'default'
        ? 1
        : cached.resolved && cached.widthMatchScale > 0
        ? cached.widthMatchScale
        : typeof slot.justifiedScale === 'number'
        ? clampFontJustificationScale(slot.justifiedScale)
        : 1;
    merged[slotId] = {
      ...cached,
      widthMatchScale,
      effectiveScale: resolveEffectiveSlotScale(slot, widthMatchScale, globalScalePct),
    };
  }
  return merged;
}
