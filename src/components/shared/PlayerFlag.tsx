import React, { useState } from 'react';
import {
  findFlagsApiCountry,
  getFlagCdnUrl,
  normalizeCountryCode,
} from '../../utils/flagsApiCountries';

export interface PlayerFlagProps {
  countryCode?: string | null;
  alt?: string;
  className?: string;
  testId?: string;
  cdnWidth?: 80 | 160 | 320;
  onImageError?: () => void;
}

export const PlayerFlag: React.FC<PlayerFlagProps> = ({
  countryCode,
  alt,
  className = 'h-4 w-6 object-contain',
  testId,
  cdnWidth = 80,
  onImageError,
}) => {
  const normalizedCode = normalizeCountryCode(countryCode);
  const url = getFlagCdnUrl(normalizedCode, cdnWidth);
  const [failedUrl, setFailedUrl] = useState<string | null>(null);

  if (!url || failedUrl === url) {
    return null;
  }

  const country = findFlagsApiCountry(normalizedCode);

  return (
    <img
      src={url}
      alt={alt || (country ? `${country.name} (${normalizedCode})` : normalizedCode)}
      title={country ? `${country.name} (${normalizedCode})` : normalizedCode}
      data-testid={testId}
      data-country-code={normalizedCode}
      referrerPolicy="no-referrer"
      onError={() => {
        setFailedUrl(url);
        onImageError?.();
      }}
      className={`${className} shrink-0 object-contain select-none`}
    />
  );
};
