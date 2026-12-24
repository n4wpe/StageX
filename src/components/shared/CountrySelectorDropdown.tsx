import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ChevronDown, Globe, Search, X } from 'lucide-react';
import { useUiTranslation } from '../../context/LanguageContext';
import {
  CHINA_REGION_OVERRIDES,
  filterFlagsApiCountries,
  findFlagsApiCountry,
  getFlagCdnUrl,
  getLoadedFlagCdnCountries,
  loadFlagCdnCountryCodes,
  normalizeCountryCode,
  type FlagsApiCountryOption,
} from '../../utils/flagsApiCountries';
import { PlayerFlag } from './PlayerFlag';

export interface CountrySelectorDropdownProps {
  id?: string;
  value: string;
  onChange: (countryCode: string) => void;
  testIdPrefix?: string;
  placeholder?: string;
}

export const CountrySelectorDropdown: React.FC<CountrySelectorDropdownProps> = ({
  id = 'player-country',
  value,
  onChange,
  testIdPrefix = 'country-selector',
  placeholder,
}) => {
  const { tr, format } = useUiTranslation();
  const resolvedPlaceholder =
    placeholder ?? tr('None / No Country/Region', '无 / 未选择国家或地区');
  const [isOpen, setIsOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [countries, setCountries] = useState<ReadonlyArray<FlagsApiCountryOption>>(() =>
    getLoadedFlagCdnCountries(),
  );
  const containerRef = useRef<HTMLDivElement | null>(null);
  const searchInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    let active = true;
    void loadFlagCdnCountryCodes().then((loaded) => {
      if (active) {
        setCountries(loaded);
      }
    });
    return () => {
      active = false;
    };
  }, []);

  const getOptionDisplayName = (option: FlagsApiCountryOption) => {
    const regionMeta = CHINA_REGION_OVERRIDES[option.code];
    if (regionMeta) {
      return tr(option.name, regionMeta.zhName);
    }
    return option.name;
  };

  const normalizedValue = normalizeCountryCode(value);
  const selectedCountry = useMemo(
    () => findFlagsApiCountry(normalizedValue, countries),
    [normalizedValue, countries],
  );

  const filteredCountries = useMemo(
    () => filterFlagsApiCountries(query, countries),
    [query, countries],
  );

  const { mainList, chinaRegions } = useMemo(() => {
    const regions: FlagsApiCountryOption[] = [];
    const main: FlagsApiCountryOption[] = [];
    for (const entry of filteredCountries) {
      if (entry.category === 'region' && entry.parentCode === 'cn') {
        regions.push(entry);
      } else {
        main.push(entry);
      }
    }
    return { mainList: main, chinaRegions: regions };
  }, [filteredCountries]);

  const hasChinaInMain = mainList.some((c) => c.code === 'cn');

  useEffect(() => {
    if (!isOpen) return undefined;

    const rafId = window.requestAnimationFrame(() => {
      searchInputRef.current?.focus();
    });

    const handlePointerDown = (event: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        setIsOpen(false);
      }
    };

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setIsOpen(false);
      }
    };

    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      window.cancelAnimationFrame(rafId);
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [isOpen]);

  const handleSelect = (code: string) => {
    onChange(normalizeCountryCode(code));
    setIsOpen(false);
    setQuery('');
  };

  const renderOption = (country: FlagsApiCountryOption, isSubRegion = false) => {
    const isSelected = normalizedValue === country.code;
    const flagUrl = getFlagCdnUrl(country.code);
    const displayName = getOptionDisplayName(country);
    return (
      <button
        key={country.code}
        type="button"
        role="option"
        aria-selected={isSelected}
        data-testid={`${testIdPrefix}-option-${country.code}`}
        onClick={() => handleSelect(country.code)}
        className={`flex w-full items-center justify-between gap-2 ${
          isSubRegion ? 'pl-6 pr-3 py-1.5' : 'px-3 py-2'
        } text-left text-xs transition-colors cursor-pointer ${
          isSelected
            ? 'bg-sky-50 text-[#0284C7]'
            : 'text-[#0F172A] hover:bg-slate-50'
        }`}
      >
        <span className="flex min-w-0 items-center gap-2.5">
          {flagUrl && (
            <img
              src={flagUrl}
              alt={`${displayName} (${country.code})`}
              loading="lazy"
              referrerPolicy="no-referrer"
              onError={(e) => {
                e.currentTarget.style.display = 'none';
              }}
              className="h-4 w-6 shrink-0 object-contain"
            />
          )}
          <span className="truncate font-medium">
            {displayName} ({country.code})
          </span>
          {isSubRegion && (
            <span className="shrink-0 rounded bg-amber-50 border border-amber-200/80 px-1 py-0.5 text-[9px] font-semibold text-[#B45309]">
              {tr('Region', '地区')}
            </span>
          )}
        </span>
        <span
          className={`shrink-0 rounded px-1.5 py-0.5 font-mono-tabular text-[10px] font-bold ${
            isSelected
              ? 'bg-[#0284C7] text-white'
              : 'bg-slate-100 text-slate-600'
          }`}
        >
          {country.code}
        </span>
      </button>
    );
  };

  const renderChinaRegionsGroup = () => {
    if (chinaRegions.length === 0) return null;
    return (
      <div
        key="china-regions-group"
        role="group"
        aria-label={tr('China — Regions & SARs', '中国 — 地区 / 特别行政区')}
        data-testid={`${testIdPrefix}-group-cn-regions`}
        className="bg-slate-50/70 divide-y divide-slate-100/80"
      >
        <div className="pl-6 pr-3 py-1 text-[10px] font-semibold uppercase tracking-wide text-slate-500">
          {tr('China — Regions & SARs', '中国 — 地区 / 特别行政区')}
        </div>
        {chinaRegions.map((region) => renderOption(region, true))}
      </div>
    );
  };

  return (
    <div ref={containerRef} className="relative">
      <div className="flex items-stretch gap-1.5">
        <button
          id={id}
          type="button"
          data-testid={`${testIdPrefix}-trigger`}
          aria-haspopup="listbox"
          aria-expanded={isOpen}
          onClick={() => setIsOpen((prev) => !prev)}
          className="flex min-w-0 flex-1 items-center justify-between gap-2 px-3 py-2 bg-white border border-slate-300 rounded-lg text-sm text-[#0F172A] hover:border-slate-400 focus:outline-none focus:border-[#0284C7] focus:ring-2 focus:ring-[#0284C7]/20 transition-colors cursor-pointer"
        >
          <span className="flex min-w-0 items-center gap-2">
            {normalizedValue ? (
              <>
                <PlayerFlag
                  countryCode={normalizedValue}
                  className="h-5 w-6 object-contain"
                  testId={`${testIdPrefix}-selected-flag`}
                />
                <span className="truncate text-[#0F172A] font-medium">
                  {selectedCountry ? getOptionDisplayName(selectedCountry) : normalizedValue}
                </span>
                <span className="shrink-0 rounded bg-amber-50 border border-amber-200 px-1.5 py-0.5 font-mono-tabular text-[10px] font-bold text-[#B45309]">
                  {normalizedValue}
                </span>
              </>
            ) : (
              <>
                <Globe className="h-4 w-4 shrink-0 text-slate-400" />
                <span className="truncate text-slate-400">{resolvedPlaceholder}</span>
              </>
            )}
          </span>
          <ChevronDown
            className={`h-4 w-4 shrink-0 text-slate-400 transition-transform duration-150 ${
              isOpen ? 'rotate-180' : ''
            }`}
          />
        </button>

        {normalizedValue && (
          <button
            type="button"
            data-testid={`${testIdPrefix}-clear-btn`}
            aria-label={tr('Clear country/region selection', '清除国家/地区选择')}
            title={tr('Clear country/region', '清除国家/地区')}
            onClick={() => handleSelect('')}
            className="flex items-center justify-center px-2.5 bg-white border border-slate-300 hover:border-rose-300 hover:bg-rose-50 rounded-lg text-slate-500 hover:text-rose-600 transition-colors cursor-pointer"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        )}
      </div>

      {isOpen && (
        <div
          data-testid={`${testIdPrefix}-menu`}
          className="absolute left-0 right-0 z-50 mt-1.5 overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xl"
        >
          {/* Live Search Bar */}
          <div className="border-b border-slate-200 p-2 bg-[#F8FAFC]">
            <div className="relative">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
              <input
                ref={searchInputRef}
                type="text"
                data-testid={`${testIdPrefix}-search`}
                aria-label={tr(
                  'Search country/region by name or FlagCDN code',
                  '按名称或 FlagCDN 代码搜索国家/地区',
                )}
                placeholder={tr(
                  'Search country/region or code (e.g. cn, vn, dk, gb-eng)...',
                  '搜索国家/地区或代码（如 cn、hk、vn、dk、gb-eng）...',
                )}
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                className="w-full rounded-lg border border-slate-300 bg-white py-1.5 pl-8 pr-7 text-xs text-[#0F172A] placeholder:text-slate-400 focus:border-[#0284C7] focus:outline-none"
              />
              {query && (
                <button
                  type="button"
                  aria-label={tr('Clear search query', '清除搜索内容')}
                  onClick={() => setQuery('')}
                  className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-[#0F172A]"
                >
                  <X className="h-3 w-3" />
                </button>
              )}
            </div>
          </div>

          <div
            role="listbox"
            aria-label={tr('Countries / Regions', '国家/地区列表')}
            className="max-h-60 overflow-y-auto divide-y divide-slate-100 py-1"
          >
            {/* None / Clear Option */}
            <button
              type="button"
              role="option"
              aria-selected={!normalizedValue}
              data-testid={`${testIdPrefix}-option-none`}
              onClick={() => handleSelect('')}
              className={`flex w-full items-center justify-between gap-2 px-3 py-2 text-left text-xs transition-colors cursor-pointer ${
                !normalizedValue
                  ? 'bg-sky-50 text-[#0284C7] font-semibold'
                  : 'text-slate-700 hover:bg-slate-50'
              }`}
            >
              <span className="flex items-center gap-2.5">
                <Globe className="h-4 w-4 shrink-0 text-slate-400" />
                <span className="font-medium">{tr('None / Clear', '无 / 清除')}</span>
              </span>
              <span className="rounded bg-slate-100 px-1.5 py-0.5 font-mono-tabular text-[10px] text-slate-500">
                {tr('NONE', '无')}
              </span>
            </button>

            {mainList.length === 0 && chinaRegions.length === 0 ? (
              <div className="px-3 py-5 text-center text-xs text-slate-500">
                {format(tr('No countries/regions match "{query}".', '没有匹配“{query}”的国家/地区。'), {
                  query,
                })}
              </div>
            ) : (
              <>
                {mainList.map((country) => (
                  <React.Fragment key={country.code}>
                    {renderOption(country, false)}
                    {country.code === 'cn' && renderChinaRegionsGroup()}
                  </React.Fragment>
                ))}
                {!hasChinaInMain && renderChinaRegionsGroup()}
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
