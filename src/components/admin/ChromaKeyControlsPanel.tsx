import React, { useEffect, useRef } from 'react';
import { Sparkles } from 'lucide-react';
import { useTranslation } from '../../context/LanguageContext';
import type { ChromaKeyConfig } from '../../types/stagex';
import {
  CHROMA_KEY_PRESETS,
  evaluateChromaKeyPixel,
  normalizeChromaHex,
  normalizeChromaKeyConfig,
} from '../../utils/chromaKey';
import { ChromaKeyVideoCanvas } from '../shared/ChromaKeyVideoCanvas';

interface ChromaKeyControlsPanelProps {
  label: string;
  videoUrl: string;
  config?: ChromaKeyConfig;
  onChange: (next: ChromaKeyConfig) => void;
  testIdPrefix: string;
}

/**
 * Renders a synthetic green/blue-screen broadcast test card through the exact same
 * chroma-key pixel pipeline when no video is uploaded yet, so the Director can preview
 * live similarity, edge feathering, and spill suppression over transparency checkerboard.
 */
const SyntheticChromaPreviewSwatch: React.FC<{ config: ChromaKeyConfig }> = ({ config }) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) return;

    const w = canvas.width;
    const h = canvas.height;
    const cfg = normalizeChromaKeyConfig(config);

    // 1. Paint synthetic studio backdrop matching the selected key color with realistic lighting gradient
    const bgGrad = ctx.createLinearGradient(0, 0, w, h);
    bgGrad.addColorStop(0, cfg.keyColor);
    bgGrad.addColorStop(1, cfg.keyColor);
    ctx.fillStyle = bgGrad;
    ctx.fillRect(0, 0, w, h);

    // Subtle uneven studio vignette to demonstrate tolerance / similarity control
    const vig = ctx.createRadialGradient(w * 0.5, h * 0.5, h * 0.1, w * 0.5, h * 0.5, w * 0.7);
    vig.addColorStop(0, 'rgba(255,255,255,0.12)');
    vig.addColorStop(1, 'rgba(0,0,0,0.22)');
    ctx.fillStyle = vig;
    ctx.fillRect(0, 0, w, h);

    // 2. Paint StageX foreground broadcast graphic (Cyan & Amber chevrons + crisp white emblem)
    ctx.save();
    ctx.fillStyle = '#0B0E14';
    ctx.beginPath();
    ctx.roundRect(w * 0.14, h * 0.22, w * 0.72, h * 0.56, 7);
    ctx.fill();

    ctx.fillStyle = '#00D2FF';
    ctx.fillRect(w * 0.14, h * 0.22, w * 0.14, h * 0.56);

    ctx.fillStyle = '#FFB800';
    ctx.fillRect(w * 0.72, h * 0.22, w * 0.14, h * 0.56);

    ctx.fillStyle = '#F4F6FA';
    ctx.font = '700 18px "Legend", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('STAGEX', w * 0.5, h * 0.5);
    ctx.restore();

    if (!cfg.enabled) return;

    // 3. Run real-time chroma key pass pixel-for-pixel
    const img = ctx.getImageData(0, 0, w, h);
    const data = img.data;

    for (let i = 0; i < data.length; i += 4) {
      const out = evaluateChromaKeyPixel(
        data[i] / 255,
        data[i + 1] / 255,
        data[i + 2] / 255,
        cfg,
      );
      data[i] = Math.round(out.r * 255);
      data[i + 1] = Math.round(out.g * 255);
      data[i + 2] = Math.round(out.b * 255);
      data[i + 3] = Math.round(out.a * 255);
    }
    ctx.putImageData(img, 0, 0);
  }, [config]);

  return (
    <canvas
      ref={canvasRef}
      width={224}
      height={126}
      className="h-full w-full object-contain"
    />
  );
};

export const ChromaKeyControlsPanel: React.FC<ChromaKeyControlsPanelProps> = ({
  label,
  videoUrl,
  config,
  onChange,
  testIdPrefix,
}) => {
  const { t } = useTranslation();
  const cfg = normalizeChromaKeyConfig(config);

  const patch = (partial: Partial<ChromaKeyConfig>) => {
    onChange(normalizeChromaKeyConfig({ ...cfg, ...partial }));
  };

  return (
    <div
      data-testid={`${testIdPrefix}-chroma-panel`}
      className="rounded-lg border border-emerald-200 bg-emerald-50/50 p-2.5"
    >
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider text-emerald-800">
          <Sparkles className="h-3.5 w-3.5 text-emerald-600" />
          <span>{t('chromaPanelTitle', { label })}</span>
        </div>
        <button
          type="button"
          data-testid={`${testIdPrefix}-chroma-toggle`}
          onClick={() => patch({ enabled: !cfg.enabled })}
          className={`rounded-md border px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider transition ${
            cfg.enabled
              ? 'border-emerald-600 bg-emerald-600 text-white'
              : 'border-slate-300 bg-white text-slate-600 hover:border-slate-400'
          }`}
        >
          {cfg.enabled ? t('chromaKeyOn') : t('chromaKeyOff')}
        </button>
      </div>

      <div className="mt-2 grid grid-cols-1 gap-2.5 sm:grid-cols-[1fr_144px]">
        {/* Controls Column */}
        <div className={`space-y-2 ${cfg.enabled ? '' : 'opacity-50'}`}>
          {/* Key Color Presets + Custom Picker */}
          <div className="flex flex-wrap items-center gap-1.5">
            {CHROMA_KEY_PRESETS.map((preset) => {
              const active = cfg.keyColor.toUpperCase() === preset.hex;
              return (
                <button
                  key={preset.id}
                  type="button"
                  data-testid={`${testIdPrefix}-chroma-preset-${preset.id}`}
                  onClick={() => patch({ keyColor: preset.hex })}
                  title={`${preset.label} (${preset.hex})`}
                  className={`flex items-center gap-1 rounded border px-1.5 py-0.5 text-[9.5px] font-semibold transition ${
                    active
                      ? 'border-[#0284C7] bg-sky-50 text-[#0284C7]'
                      : 'border-slate-300 bg-white text-slate-700 hover:border-slate-400'
                  }`}
                >
                  <span
                    className="inline-block h-2.5 w-2.5 rounded-sm border border-slate-300"
                    style={{ backgroundColor: preset.hex }}
                  />
                  <span>{preset.label}</span>
                </button>
              );
            })}
            <label className="ml-auto flex items-center gap-1 rounded border border-slate-300 bg-white px-1.5 py-0.5">
              <input
                type="color"
                aria-label={`${label} Chroma Key Color`}
                data-testid={`${testIdPrefix}-chroma-color-picker`}
                value={cfg.keyColor}
                onChange={(e) => patch({ keyColor: normalizeChromaHex(e.target.value) })}
                className="h-3.5 w-4 cursor-pointer border-0 bg-transparent p-0"
              />
              <input
                type="text"
                aria-label={`${label} Chroma Key Hex`}
                data-testid={`${testIdPrefix}-chroma-hex-input`}
                value={cfg.keyColor}
                onChange={(e) => {
                  const raw = e.target.value.trim();
                  if (/^#?[0-9a-fA-F]{6}$/.test(raw)) {
                    patch({ keyColor: normalizeChromaHex(raw) });
                  }
                }}
                maxLength={7}
                className="w-[54px] bg-transparent font-mono text-[10px] uppercase text-[#0F172A] focus:outline-none"
              />
            </label>
          </div>

          {/* Threshold / Similarity Slider */}
          <div>
            <div className="flex items-center justify-between text-[10px] font-medium text-slate-700">
              <span>{t('chromaSimilarityLabel')}</span>
              <span className="font-mono font-semibold text-[#0284C7] tabular-nums">{cfg.similarity}%</span>
            </div>
            <input
              type="range"
              min={0}
              max={100}
              step={1}
              data-testid={`${testIdPrefix}-chroma-similarity`}
              value={cfg.similarity}
              onChange={(e) => patch({ similarity: Number(e.target.value) })}
              className="mt-0.5 h-1.5 w-full cursor-pointer accent-emerald-600"
            />
          </div>

          {/* Edge Smoothness / Feathering Slider */}
          <div>
            <div className="flex items-center justify-between text-[10px] font-medium text-slate-700">
              <span>{t('chromaSmoothnessLabel')}</span>
              <span className="font-mono font-semibold text-[#D97706] tabular-nums">{cfg.smoothness}%</span>
            </div>
            <input
              type="range"
              min={0}
              max={100}
              step={1}
              data-testid={`${testIdPrefix}-chroma-smoothness`}
              value={cfg.smoothness}
              onChange={(e) => patch({ smoothness: Number(e.target.value) })}
              className="mt-0.5 h-1.5 w-full cursor-pointer accent-amber-600"
            />
          </div>
        </div>

        {/* Live Mini Alpha Preview Swatch over Transparency Checkerboard */}
        <div className="flex flex-col gap-1">
          <div
            data-testid={`${testIdPrefix}-chroma-preview`}
            className="obs-cutout-preview relative aspect-video w-full overflow-hidden rounded-md border border-slate-300 bg-[#0d1118]"
          >
            {videoUrl ? (
              <ChromaKeyVideoCanvas
                src={videoUrl}
                chromaKey={cfg}
                muted
                autoPlay
                loop
                playsInline
                width={320}
                height={180}
                className="h-full w-full object-contain"
                testId={`${testIdPrefix}-chroma-preview-video`}
              />
            ) : (
              <SyntheticChromaPreviewSwatch config={cfg} />
            )}
          </div>
          <div className="text-center text-[9px] font-medium text-slate-500">
            {videoUrl ? 'Live Video Alpha' : 'Alpha Test Swatch'}
          </div>
        </div>
      </div>
    </div>
  );
};
