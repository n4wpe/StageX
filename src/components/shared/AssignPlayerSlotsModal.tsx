import React, { useState, useEffect } from 'react';
import { Users, AlertCircle, CheckCircle2, Shield, X } from 'lucide-react';
import { useTranslation } from '../../context/LanguageContext';
import { useStageX } from '../../context/StageXContext';
import { TeamLogo } from '../shared/TeamLogo';

interface AssignPlayerSlotsModalProps {
  isOpen: boolean;
  onClose: () => void;
}

export function AssignPlayerSlotsModal({ isOpen, onClose }: AssignPlayerSlotsModalProps) {
  const { matchConfig, updateMatchConfig, hydratedTeamA, hydratedTeamB } = useStageX();
  const { t } = useTranslation();

  const teamAPlayers = hydratedTeamA.players;
  const teamBPlayers = hydratedTeamB.players;
  const allActivePlayers = [...teamAPlayers, ...teamBPlayers];
  const totalPlayers = Math.max(1, allActivePlayers.length);

  const [slotMap, setSlotMap] = useState<Record<string, number>>({});

  useEffect(() => {
    if (isOpen && allActivePlayers.length > 0) {
      const initial: Record<string, number> = { ...(matchConfig.manualSlotMap ?? {}) };
      
      // Check if any active player is missing a slot or has out-of-range slot
      let needsDefaultFill = false;
      for (const p of allActivePlayers) {
        const val = initial[p.steamId64];
        if (val === undefined || val < 1 || val > totalPlayers) {
          needsDefaultFill = true;
          break;
        }
      }

      if (needsDefaultFill || Object.keys(initial).length === 0) {
        // Pre-fill sequentially: Team A players 1..K, Team B players (K+1)..N
        let currentSlot = 1;
        teamAPlayers.forEach((p) => {
          if (initial[p.steamId64] === undefined) {
            initial[p.steamId64] = currentSlot <= totalPlayers ? currentSlot : 1;
          }
          currentSlot += 1;
        });
        teamBPlayers.forEach((p) => {
          if (initial[p.steamId64] === undefined) {
            initial[p.steamId64] = currentSlot <= totalPlayers ? currentSlot : totalPlayers;
          }
          currentSlot += 1;
        });
      }
      setSlotMap(initial);
    }
  }, [isOpen]);

  if (!isOpen) return null;

  const assignedValues = allActivePlayers.map((p) => slotMap[p.steamId64]);
  const hasUnassigned = allActivePlayers.some((p) => slotMap[p.steamId64] === undefined);
  const hasDuplicates = new Set(assignedValues).size !== assignedValues.length;
  const isValid = !hasUnassigned && !hasDuplicates && allActivePlayers.length > 0;

  const handleSlotChange = (steamId64: string, slot: number) => {
    setSlotMap((prev) => ({ ...prev, [steamId64]: slot }));
  };

  const handleSave = () => {
    if (!isValid) return;
    updateMatchConfig({ manualSlotMap: slotMap });
    onClose();
  };

  const formatHotkeyLabel = (slot: number) => (slot % 10 === 0 ? '0' : String(slot % 10));
  const availableSlots = Array.from({ length: totalPlayers }, (_, i) => i + 1);

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/55 flex items-center justify-center p-4">
      <div
        data-testid="assign-player-slots-modal"
        className="bg-white border border-slate-200 rounded-xl w-full max-w-4xl max-h-[92vh] overflow-hidden flex flex-col shadow-xl animate-broadcast-in"
      >
        {/* Header */}
        <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between bg-[#F1F5F9]">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-lg bg-amber-50 border border-amber-200 flex items-center justify-center text-[#D97706]">
              <Users className="w-5 h-5" />
            </div>
            <div>
              <h2 className="font-display text-base font-bold text-[#0F172A] uppercase tracking-wider">
                {t('slotsModalTitle', { total: totalPlayers })}
              </h2>
              <p className="text-xs text-[#475569]">
                {t('slotsModalDesc')}
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="w-8 h-8 rounded-lg bg-white hover:bg-slate-100 border border-slate-200 flex items-center justify-center text-slate-600 hover:text-[#0F172A] transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-6 space-y-6 bg-[#F8FAFC]">
          {/* Status banner */}
          <div
            className={`p-3.5 rounded-lg border flex items-center gap-3 text-xs ${
              isValid
                ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                : 'bg-amber-50 border-amber-200 text-amber-800'
            }`}
          >
            {isValid ? (
              <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-600" />
            ) : (
              <AlertCircle className="w-4 h-4 shrink-0 text-[#D97706]" />
            )}
            <div>
              <span className="font-bold uppercase tracking-wider">
                {isValid ? t('slotsModalReady') : t('slotsModalActionReq')}
              </span>
              <p className="opacity-90">
                {isValid
                  ? t('slotsModalReadyDesc')
                  : t('slotsModalErrorDesc', { total: totalPlayers })}
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            {/* Team A */}
            <div className="bg-white rounded-lg p-4 border border-slate-200 shadow-xs space-y-3">
              <div className="flex items-center justify-between border-b border-slate-200 pb-3">
                <div className="flex items-center gap-2.5">
                  <TeamLogo team={hydratedTeamA.meta} size={28} />
                  <div>
                    <span className="font-display text-sm font-bold text-[#0F172A] uppercase">
                      {hydratedTeamA.meta.name || 'Team A'}
                    </span>
                    <span
                      className={`block text-[10px] font-mono-tabular font-semibold uppercase ${
                        hydratedTeamA.side === 'CT' ? 'text-[#0284C7]' : 'text-[#D97706]'
                      }`}
                    >
                      Side {hydratedTeamA.side} ·{' '}
                      {hydratedTeamA.side === 'CT' ? 'Counter-Terrorists' : 'Terrorists'}
                    </span>
                  </div>
                </div>
              </div>

              <div className="space-y-2">
                {teamAPlayers.map((player) => {
                  const assignedSlot = slotMap[player.steamId64] ?? 1;
                  return (
                    <div
                      key={player.steamId64}
                      className="flex items-center justify-between bg-[#F8FAFC] rounded-lg p-2.5 border border-slate-200"
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <div className="w-7 h-7 rounded bg-amber-50 border border-amber-200 flex items-center justify-center text-xs font-bold text-[#B45309] font-mono-tabular shrink-0">
                          #{formatHotkeyLabel(assignedSlot)}
                        </div>
                        <span className="text-xs font-semibold text-[#0F172A] truncate">
                          {player.alias || player.name}
                        </span>
                      </div>
                      <div className="flex items-center gap-1 flex-wrap justify-end max-w-[210px] shrink-0">
                        {availableSlots.map((slotNum) => {
                          const isSelected = assignedSlot === slotNum;
                          const label = formatHotkeyLabel(slotNum);
                          return (
                            <button
                              key={slotNum}
                              type="button"
                              onClick={() => handleSlotChange(player.steamId64, slotNum)}
                              className={`w-7 h-7 rounded text-[11px] font-bold font-mono-tabular transition-all cursor-pointer ${
                                isSelected
                                  ? 'bg-[#D97706] text-white shadow-xs ring-2 ring-amber-300'
                                  : 'bg-white hover:bg-slate-100 text-slate-700 border border-slate-300'
                              }`}
                            >
                              {label}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Team B */}
            <div className="bg-white rounded-lg p-4 border border-slate-200 shadow-xs space-y-3">
              <div className="flex items-center justify-between border-b border-slate-200 pb-3">
                <div className="flex items-center gap-2.5">
                  <TeamLogo team={hydratedTeamB.meta} size={28} />
                  <div>
                    <span className="font-display text-sm font-bold text-[#0F172A] uppercase">
                      {hydratedTeamB.meta.name || 'Team B'}
                    </span>
                    <span
                      className={`block text-[10px] font-mono-tabular font-semibold uppercase ${
                        hydratedTeamB.side === 'CT' ? 'text-[#0284C7]' : 'text-[#D97706]'
                      }`}
                    >
                      Side {hydratedTeamB.side} ·{' '}
                      {hydratedTeamB.side === 'CT' ? 'Counter-Terrorists' : 'Terrorists'}
                    </span>
                  </div>
                </div>
              </div>

              <div className="space-y-2">
                {teamBPlayers.map((player) => {
                  const assignedSlot = slotMap[player.steamId64] ?? 6;
                  return (
                    <div
                      key={player.steamId64}
                      className="flex items-center justify-between bg-[#F8FAFC] rounded-lg p-2.5 border border-slate-200"
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <div className="w-7 h-7 rounded bg-amber-50 border border-amber-200 flex items-center justify-center text-xs font-bold text-[#B45309] font-mono-tabular shrink-0">
                          #{formatHotkeyLabel(assignedSlot)}
                        </div>
                        <span className="text-xs font-semibold text-[#0F172A] truncate">
                          {player.alias || player.name}
                        </span>
                      </div>
                      <div className="flex items-center gap-1 flex-wrap justify-end max-w-[210px] shrink-0">
                        {availableSlots.map((slotNum) => {
                          const isSelected = assignedSlot === slotNum;
                          const label = formatHotkeyLabel(slotNum);
                          return (
                            <button
                              key={slotNum}
                              type="button"
                              onClick={() => handleSlotChange(player.steamId64, slotNum)}
                              className={`w-7 h-7 rounded text-[11px] font-bold font-mono-tabular transition-all cursor-pointer ${
                                isSelected
                                  ? 'bg-[#D97706] text-white shadow-xs ring-2 ring-amber-300'
                                  : 'bg-white hover:bg-slate-100 text-slate-700 border border-slate-300'
                              }`}
                            >
                              {label}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        </div>

        {/* Footer */}
        <div className="px-6 py-4 border-t border-slate-200 bg-[#F1F5F9] flex items-center justify-end gap-3">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 rounded-lg bg-white hover:bg-slate-100 border border-slate-300 text-xs font-bold text-slate-700 transition-colors cursor-pointer"
          >
            {t('btnCancel')}
          </button>
          <button
            type="button"
            onClick={handleSave}
            disabled={!isValid}
            className={`px-5 py-2 rounded-lg text-xs font-bold uppercase tracking-wider transition-all shadow-xs flex items-center gap-2 ${
              isValid
                ? 'bg-[#D97706] hover:bg-[#B45309] text-white cursor-pointer'
                : 'bg-slate-200 text-slate-500 cursor-not-allowed'
            }`}
          >
            <Shield className="w-4 h-4" />
            <span>{t('slotsModalSaveBtn')}</span>
          </button>
        </div>
      </div>
    </div>
  );
}
