import React, { useEffect, useState } from 'react';
import { Flag, RotateCcw, ShieldAlert } from 'lucide-react';
import { useTranslation } from '../../context/LanguageContext';
import { useStageX } from '../../context/StageXContext';
import type { ForfeitWinnerSlot } from '../../types/stagex';
import {
  DEFAULT_FORFEIT_LABEL,
  FORFEIT_LABEL_PRESETS,
  normalizeForfeitLabel,
  normalizeForfeitWinner,
} from '../../utils/defaultData';
import { resolveTeamLogoBgColor } from '../../utils/logoColorMode';
import { resolveForfeitSeriesScores } from '../../utils/stagexLogic';
import { TeamLogo } from '../shared/TeamLogo';

export function ForfeitControlCard({ testId = 'forfeit-control-card' }: { testId?: string }) {
  const { matchConfig, hydratedTeamA, hydratedTeamB, setMatchForfeit } = useStageX();
  const { t } = useTranslation();

  const activeWinner = normalizeForfeitWinner(matchConfig.forfeitWinner);
  const activeLabel = normalizeForfeitLabel(matchConfig.forfeitLabel);
  const isForfeitActive = activeWinner !== null;

  const [labelDraft, setLabelDraft] = useState<string>(activeLabel);

  useEffect(() => {
    setLabelDraft(normalizeForfeitLabel(matchConfig.forfeitLabel));
  }, [matchConfig.forfeitLabel]);

  const previewScoresA = resolveForfeitSeriesScores(matchConfig.seriesFormat, 'teamA') ?? {
    teamASeriesScore: 1,
    teamBSeriesScore: 0,
  };
  const previewScoresB = resolveForfeitSeriesScores(matchConfig.seriesFormat, 'teamB') ?? {
    teamASeriesScore: 0,
    teamBSeriesScore: 1,
  };

  const teamALogoBg = resolveTeamLogoBgColor(hydratedTeamA.meta, '#0086F8');
  const teamBLogoBg = resolveTeamLogoBgColor(hydratedTeamB.meta, '#BF8008');

  const handleToggleForfeit = () => {
    if (isForfeitActive) {
      setMatchForfeit(null, labelDraft);
    } else {
      setMatchForfeit('teamA', labelDraft || DEFAULT_FORFEIT_LABEL);
    }
  };

  const handleSelectWinner = (winner: ForfeitWinnerSlot) => {
    setMatchForfeit(winner, labelDraft || DEFAULT_FORFEIT_LABEL);
  };

  const handleApplyLabelPreset = (preset: string) => {
    setLabelDraft(preset);
    if (isForfeitActive) {
      setMatchForfeit(activeWinner, preset);
    }
  };

  return (
    <section
      data-testid={testId}
      data-forfeit-active={String(isForfeitActive)}
      className={`rounded-[12px] border p-5 space-y-4 transition-colors ${
        isForfeitActive
          ? 'bg-[#030918] border-[#FFE314] text-white'
          : 'bg-white shadow-sm border-slate-200 text-[#0F172A]'
      }`}
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5 min-w-0">
          <div
            className={`w-8 h-8 rounded-[8px] flex items-center justify-center shrink-0 ${
              isForfeitActive
                ? 'bg-[#FFE314] text-[#0B0E14]'
                : 'bg-amber-50 text-[#D97706] border border-amber-200'
            }`}
          >
            <Flag className="w-4 h-4" />
          </div>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h3
                className={`text-sm font-bold uppercase tracking-wider ${
                  isForfeitActive ? 'text-white' : 'text-[#0F172A]'
                }`}
              >
                {t('forfeitTitle')}
              </h3>
              {isForfeitActive && (
                <span
                  data-testid="forfeit-active-badge"
                  className="px-2 py-0.5 bg-[#FFE314] text-[#0B0E14] text-[11px] font-mono-tabular font-bold uppercase"
                >
                  {activeLabel} · {matchConfig.teamASeriesScore}–{matchConfig.teamBSeriesScore}
                </span>
              )}
            </div>
            <p className={`text-xs ${isForfeitActive ? 'text-[#9FB0D1]' : 'text-[#475569]'}`}>
              {t('forfeitDesc', {
                scoreA: previewScoresA.teamASeriesScore,
                format: matchConfig.seriesFormat,
              })}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {isForfeitActive && (
            <button
              type="button"
              data-testid="forfeit-clear-btn"
              onClick={() => setMatchForfeit(null, DEFAULT_FORFEIT_LABEL)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[8px] border border-[#2B4373] bg-[#0A1734] hover:bg-[#132652] text-xs font-bold uppercase text-white transition-colors cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>{t('forfeitClearBtn')}</span>
            </button>
          )}
          <button
            type="button"
            role="switch"
            aria-checked={isForfeitActive}
            data-testid="forfeit-master-toggle"
            onClick={handleToggleForfeit}
            className={`px-3.5 py-1.5 rounded-[8px] text-xs font-bold uppercase tracking-wider transition-colors cursor-pointer ${
              isForfeitActive
                ? 'bg-[#FFE314] text-[#0B0E14] hover:bg-[#F5D800]'
                : 'bg-slate-100 hover:bg-slate-200 text-slate-700 border border-slate-300'
            }`}
          >
            {isForfeitActive ? t('forfeitActiveBtn') : t('forfeitEnableBtn')}
          </button>
        </div>
      </div>

      {/* Winner Selector Cards */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
        <button
          type="button"
          data-testid="forfeit-winner-team-a"
          aria-pressed={activeWinner === 'teamA'}
          onClick={() => handleSelectWinner('teamA')}
          className={`flex items-center justify-between gap-3 p-3 rounded-[10px] border text-left transition-colors cursor-pointer ${
            activeWinner === 'teamA'
              ? 'bg-[#0A1734] border-[#FFE314] text-white'
              : isForfeitActive
              ? 'bg-[#060F26] border-[#162340] text-[#9FB0D1] hover:border-[#2B4373]'
              : 'bg-[#F8FAFC] border-slate-200 text-[#0F172A] hover:border-[#0284C7]'
          }`}
        >
          <div className="flex items-center gap-3 min-w-0">
            <div
              style={{ backgroundColor: teamALogoBg }}
              className="w-10 h-10 shrink-0 flex items-center justify-center p-1.5"
            >
              <TeamLogo
                team={hydratedTeamA.meta}
                size={28}
                colorModeOverride={hydratedTeamA.meta.logoColorMode ?? 'ORIGINAL'}
              />
            </div>
            <div className="min-w-0">
              <div className="text-xs font-bold uppercase truncate">
                {t('forfeitWinsByDefault', { team: hydratedTeamA.meta.name })}
              </div>
              <div
                className={`text-[11px] font-mono-tabular tabular-nums ${
                  activeWinner === 'teamA'
                    ? 'text-[#FFE314] font-bold'
                    : isForfeitActive
                    ? 'text-[#64748B]'
                    : 'text-[#475569]'
                }`}
              >
                {t('forfeitSetsScore', {
                  format: matchConfig.seriesFormat,
                  a: previewScoresA.teamASeriesScore,
                  b: previewScoresA.teamBSeriesScore,
                })}
              </div>
            </div>
          </div>
          {activeWinner === 'teamA' && (
            <span className="px-2 py-0.5 bg-[#FFE314] text-[#0B0E14] text-[10px] font-bold uppercase shrink-0">
              {t('forfeitWinnerBadge')}
            </span>
          )}
        </button>

        <button
          type="button"
          data-testid="forfeit-winner-team-b"
          aria-pressed={activeWinner === 'teamB'}
          onClick={() => handleSelectWinner('teamB')}
          className={`flex items-center justify-between gap-3 p-3 rounded-[10px] border text-left transition-colors cursor-pointer ${
            activeWinner === 'teamB'
              ? 'bg-[#0A1734] border-[#FFE314] text-white'
              : isForfeitActive
              ? 'bg-[#060F26] border-[#162340] text-[#9FB0D1] hover:border-[#2B4373]'
              : 'bg-[#F8FAFC] border-slate-200 text-[#0F172A] hover:border-[#D97706]'
          }`}
        >
          <div className="flex items-center gap-3 min-w-0">
            <div
              style={{ backgroundColor: teamBLogoBg }}
              className="w-10 h-10 shrink-0 flex items-center justify-center p-1.5"
            >
              <TeamLogo
                team={hydratedTeamB.meta}
                size={28}
                colorModeOverride={hydratedTeamB.meta.logoColorMode ?? 'ORIGINAL'}
              />
            </div>
            <div className="min-w-0">
              <div className="text-xs font-bold uppercase truncate">
                {t('forfeitWinsByDefault', { team: hydratedTeamB.meta.name })}
              </div>
              <div
                className={`text-[11px] font-mono-tabular tabular-nums ${
                  activeWinner === 'teamB'
                    ? 'text-[#FFE314] font-bold'
                    : isForfeitActive
                    ? 'text-[#64748B]'
                    : 'text-[#475569]'
                }`}
              >
                {t('forfeitSetsScore', {
                  format: matchConfig.seriesFormat,
                  a: previewScoresB.teamASeriesScore,
                  b: previewScoresB.teamBSeriesScore,
                })}
              </div>
            </div>
          </div>
          {activeWinner === 'teamB' && (
            <span className="px-2 py-0.5 bg-[#FFE314] text-[#0B0E14] text-[10px] font-bold uppercase shrink-0">
              {t('forfeitWinnerBadge')}
            </span>
          )}
        </button>
      </div>

      {/* Forfeit Reason / Label + Quick Presets */}
      <div className="flex flex-col sm:flex-row sm:items-end gap-3 pt-1">
        <div className="flex-1 min-w-0">
          <label
            htmlFor={`${testId}-label-input`}
            className={`block text-[11px] font-semibold uppercase tracking-wider mb-1 ${
              isForfeitActive ? 'text-[#9FB0D1]' : 'text-[#475569]'
            }`}
          >
            {t('forfeitLabelInput')}
          </label>
          <div className="flex gap-2">
            <input
              id={`${testId}-label-input`}
              data-testid="forfeit-label-input"
              type="text"
              maxLength={48}
              value={labelDraft}
              onChange={(e) => setLabelDraft(e.target.value)}
              onBlur={() => {
                if (isForfeitActive) {
                  setMatchForfeit(activeWinner, labelDraft || DEFAULT_FORFEIT_LABEL);
                }
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && isForfeitActive) {
                  setMatchForfeit(activeWinner, labelDraft || DEFAULT_FORFEIT_LABEL);
                }
              }}
              placeholder="WIN BY DEFAULT"
              className={`flex-1 px-3 py-1.5 rounded-[8px] border text-xs font-bold uppercase focus:outline-none ${
                isForfeitActive
                  ? 'bg-[#060F26] border-[#2B4373] text-white focus:border-[#FFE314]'
                  : 'bg-white border-slate-300 text-[#0F172A] focus:border-[#0284C7]'
              }`}
            />
            {isForfeitActive && labelDraft.trim().toUpperCase() !== activeLabel && (
              <button
                type="button"
                onClick={() => setMatchForfeit(activeWinner, labelDraft || DEFAULT_FORFEIT_LABEL)}
                className="px-3 py-1.5 rounded-[8px] bg-[#FFE314] text-[#0B0E14] text-xs font-bold uppercase cursor-pointer"
              >
                Apply
              </button>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-1.5 shrink-0">
          {FORFEIT_LABEL_PRESETS.map((preset) => {
            const isSelected = labelDraft.trim().toUpperCase() === preset;
            return (
              <button
                key={preset}
                type="button"
                data-testid={`forfeit-preset-${preset.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`}
                onClick={() => handleApplyLabelPreset(preset)}
                className={`px-2.5 py-1.5 rounded-[6px] text-[11px] font-bold uppercase transition-colors cursor-pointer ${
                  isSelected
                    ? 'bg-[#FFE314] text-[#0B0E14]'
                    : isForfeitActive
                    ? 'bg-[#060F26] border border-[#1E2E52] text-[#D8E2F7] hover:border-[#FFE314]'
                    : 'bg-[#F8FAFC] border border-slate-200 text-slate-700 hover:border-slate-400'
                }`}
              >
                {preset}
              </button>
            );
          })}
        </div>
      </div>

      {isForfeitActive && (
        <div className="flex items-center gap-2 pt-2 border-t border-[#162340] text-[11px] text-[#9FB0D1]">
          <ShieldAlert className="w-3.5 h-3.5 text-[#FFE314] shrink-0" />
          <span>
            Active forfeit synced to Map Veto scene, Web <code className="text-[#FFE314]">/veto</code> portal, Final Map Score scene, and <code className="text-white">match_history.json</code>.
          </span>
        </div>
      )}
    </section>
  );
}
