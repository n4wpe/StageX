import React, { useState } from 'react';
import { normalizeMapKey, resolveOfficialMapIconUrl } from '../../utils/stagexLogic';

export interface MapCrestEmblemProps {
  mapName: string;
  className?: string;
}

function resolveCompactFallbackCode(mapName: string): string {
  const key = normalizeMapKey(mapName)
    .replace(/^de_/, '')
    .replace(/[^a-z0-9]/gi, '')
    .toUpperCase();
  if (!key) return 'MAP';
  return key.slice(0, 3);
}

/**
 * Official 40x35 CS2 competitive map crest emblem loader (`/mapicons/de_*.png`)
 * with sharp 0px typographic badge fallback for custom maps or failed assets.
 */
export const MapCrestEmblem: React.FC<MapCrestEmblemProps> = ({ mapName, className = '' }) => {
  const [failedUrl, setFailedUrl] = useState<string | null>(null);
  const iconUrl = resolveOfficialMapIconUrl(mapName);
  const showImage = Boolean(iconUrl && failedUrl !== iconUrl);

  if (showImage && iconUrl) {
    return (
      <img
        src={iconUrl}
        alt={mapName}
        width={40}
        height={35}
        draggable={false}
        onError={() => setFailedUrl(iconUrl)}
        className={`h-[35px] w-[40px] shrink-0 object-contain select-none ${className}`}
      />
    );
  }

  return (
    <div
      aria-hidden="true"
      className={`flex h-[35px] w-[40px] shrink-0 items-center justify-center rounded-none border-0 bg-[#131A2E] font-legend text-[12px] font-bold uppercase tracking-[0.04em] text-[#FFFFFF] shadow-none select-none ${className}`}
    >
      <span className="optical-legend">{resolveCompactFallbackCode(mapName)}</span>
    </div>
  );
};
