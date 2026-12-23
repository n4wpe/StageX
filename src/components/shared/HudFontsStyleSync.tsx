import { useEffect, useMemo, useState } from 'react';
import { useStageX } from '../../context/StageXContext';
import type { HudFontSlotId } from '../../types/stagex';
import {
  buildHudFontScaleCss,
  buildUploadedFontFaceCss,
  hasCustomHudFonts,
  measureHudFontsWidthJustification,
  normalizeHudFontsConfig,
  publishHudFontsMetrics,
} from '../../utils/hudFonts';

const STYLE_ELEMENT_ID = 'stagex-custom-hud-fonts';

/**
 * Keeps document.head synchronized with dynamic @font-face rules AND
 * per-category width-justified font-size scales ("TEAM A" default width matching)
 * across both OBS (/hud?obs=true, /minimap) and Admin preview pages.
 */
export function HudFontsStyleSync() {
  const { branding } = useStageX();
  const hudFonts = useMemo(
    () => normalizeHudFontsConfig(branding?.hudFonts),
    [branding?.hudFonts],
  );
  const customFontsActive = useMemo(() => hasCustomHudFonts(hudFonts), [hudFonts]);
  const fontFaceCss = useMemo(() => buildUploadedFontFaceCss(hudFonts), [hudFonts]);

  const [measuredWidthScales, setMeasuredWidthScales] = useState<
    Partial<Record<HudFontSlotId, number>>
  >({});

  // Synchronize @font-face rules first so document.fonts.load can resolve uploaded fonts immediately
  const combinedCss = useMemo(() => {
    const scaleCss = buildHudFontScaleCss(hudFonts, measuredWidthScales);
    return [fontFaceCss, scaleCss].filter(Boolean).join('\n');
  }, [fontFaceCss, hudFonts, measuredWidthScales]);

  useEffect(() => {
    if (typeof document === 'undefined') return;
    let styleEl = document.getElementById(STYLE_ELEMENT_ID) as HTMLStyleElement | null;
    if (!combinedCss) {
      if (styleEl && styleEl.parentNode) {
        styleEl.parentNode.removeChild(styleEl);
      }
      return;
    }
    if (!styleEl) {
      styleEl = document.createElement('style');
      styleEl.id = STYLE_ELEMENT_ID;
      styleEl.setAttribute('data-stagex-hud-fonts', 'true');
      document.head.appendChild(styleEl);
    }
    if (styleEl.textContent !== combinedCss) {
      styleEl.textContent = combinedCss;
    }
    window.dispatchEvent(new CustomEvent('stagex-hud-fonts-measured'));
  }, [combinedCss]);

  useEffect(() => {
    if (typeof document === 'undefined') return;
    let cancelled = false;

    const runMeasurement = async () => {
      const snapshot = await measureHudFontsWidthJustification(hudFonts);
      if (cancelled) return;
      setMeasuredWidthScales({
        legend: snapshot.legend.widthMatchScale,
        calps: snapshot.calps.widthMatchScale,
        stratum: snapshot.stratum.widthMatchScale,
        intel: snapshot.intel.widthMatchScale,
      });
      publishHudFontsMetrics(snapshot);
    };

    void runMeasurement();

    if (!customFontsActive) {
      return () => {
        cancelled = true;
      };
    }

    const fontSet = document.fonts;
    const onLoadingDone = () => {
      if (!cancelled) {
        void runMeasurement();
      }
    };
    fontSet?.addEventListener?.('loadingdone', onLoadingDone);

    return () => {
      cancelled = true;
      fontSet?.removeEventListener?.('loadingdone', onLoadingDone);
    };
  }, [hudFonts, customFontsActive]);

  return null;
}
