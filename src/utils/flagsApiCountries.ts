export interface FlagsApiCountryOption {
  code: string;
  name: string;
  category?: 'country' | 'region';
  parentCode?: string;
}

export const CHINA_REGION_OVERRIDES: Readonly<
  Record<string, { name: string; zhName: string; keywords: ReadonlyArray<string> }>
> = {
  hk: {
    name: 'Hong Kong, China',
    zhName: '中国香港',
    keywords: ['hong kong', 'hk', 'china', 'sar', 'hong kong, china', '香港', '中国香港', '特别行政区'],
  },
  mo: {
    name: 'Macau, China',
    zhName: '中国澳门',
    keywords: ['macau', 'macao', 'mo', 'china', 'sar', 'macau, china', '澳门', '中国澳门', '特别行政区'],
  },
  tw: {
    name: 'Taiwan, China',
    zhName: '中国台湾',
    keywords: ['taiwan', 'tw', 'china', 'taipei', 'chinese taipei', 'taiwan, china', '台湾', '中国台湾', '地区'],
  },
};

export const FLAGCDN_CODES_URL = 'https://flagcdn.com/en/codes.json';
export const FLAGCDN_BASE_URL = 'https://flagcdn.com/w80';
const FLAGCDN_CACHE_STORAGE_KEY = 'stagex:flagcdn:codes:v1';

/**
 * Built-in static FlagCDN country & region fallback dictionary.
 * Codes are strictly lowercase to match FlagCDN's https://flagcdn.com/w80/[code].png URLs
 * and https://flagcdn.com/en/codes.json dictionary keys.
 * Hong Kong, Macau, and Taiwan are categorized as regions under China and display China's flag (cn).
 */
export const FLAGS_API_COUNTRIES: ReadonlyArray<FlagsApiCountryOption> = [
  { code: 'af', name: 'Afghanistan' },
  { code: 'ax', name: 'Aland Islands' },
  { code: 'al', name: 'Albania' },
  { code: 'dz', name: 'Algeria' },
  { code: 'as', name: 'American Samoa' },
  { code: 'ad', name: 'Andorra' },
  { code: 'ao', name: 'Angola' },
  { code: 'ai', name: 'Anguilla' },
  { code: 'aq', name: 'Antarctica' },
  { code: 'ag', name: 'Antigua and Barbuda' },
  { code: 'ar', name: 'Argentina' },
  { code: 'am', name: 'Armenia' },
  { code: 'aw', name: 'Aruba' },
  { code: 'au', name: 'Australia' },
  { code: 'at', name: 'Austria' },
  { code: 'az', name: 'Azerbaijan' },
  { code: 'bs', name: 'Bahamas' },
  { code: 'bh', name: 'Bahrain' },
  { code: 'bd', name: 'Bangladesh' },
  { code: 'bb', name: 'Barbados' },
  { code: 'by', name: 'Belarus' },
  { code: 'be', name: 'Belgium' },
  { code: 'bz', name: 'Belize' },
  { code: 'bj', name: 'Benin' },
  { code: 'bm', name: 'Bermuda' },
  { code: 'bt', name: 'Bhutan' },
  { code: 'bo', name: 'Bolivia' },
  { code: 'bq', name: 'Bonaire, Sint Eustatius and Saba' },
  { code: 'ba', name: 'Bosnia and Herzegovina' },
  { code: 'bw', name: 'Botswana' },
  { code: 'bv', name: 'Bouvet Island' },
  { code: 'br', name: 'Brazil' },
  { code: 'io', name: 'British Indian Ocean Territory' },
  { code: 'bn', name: 'Brunei Darussalam' },
  { code: 'bg', name: 'Bulgaria' },
  { code: 'bf', name: 'Burkina Faso' },
  { code: 'bi', name: 'Burundi' },
  { code: 'cv', name: 'Cabo Verde' },
  { code: 'kh', name: 'Cambodia' },
  { code: 'cm', name: 'Cameroon' },
  { code: 'ca', name: 'Canada' },
  { code: 'ky', name: 'Cayman Islands' },
  { code: 'cf', name: 'Central African Republic' },
  { code: 'td', name: 'Chad' },
  { code: 'cl', name: 'Chile' },
  { code: 'cn', name: 'China' },
  { code: 'cx', name: 'Christmas Island' },
  { code: 'cc', name: 'Cocos (Keeling) Islands' },
  { code: 'co', name: 'Colombia' },
  { code: 'km', name: 'Comoros' },
  { code: 'cg', name: 'Congo' },
  { code: 'cd', name: 'Congo, Democratic Republic of the' },
  { code: 'ck', name: 'Cook Islands' },
  { code: 'cr', name: 'Costa Rica' },
  { code: 'ci', name: "Cote d'Ivoire" },
  { code: 'hr', name: 'Croatia' },
  { code: 'cu', name: 'Cuba' },
  { code: 'cw', name: 'Curacao' },
  { code: 'cy', name: 'Cyprus' },
  { code: 'cz', name: 'Czechia' },
  { code: 'dk', name: 'Denmark' },
  { code: 'dj', name: 'Djibouti' },
  { code: 'dm', name: 'Dominica' },
  { code: 'do', name: 'Dominican Republic' },
  { code: 'ec', name: 'Ecuador' },
  { code: 'eg', name: 'Egypt' },
  { code: 'sv', name: 'El Salvador' },
  { code: 'gb-eng', name: 'England' },
  { code: 'gq', name: 'Equatorial Guinea' },
  { code: 'er', name: 'Eritrea' },
  { code: 'ee', name: 'Estonia' },
  { code: 'sz', name: 'Eswatini' },
  { code: 'et', name: 'Ethiopia' },
  { code: 'eu', name: 'European Union' },
  { code: 'fk', name: 'Falkland Islands (Malvinas)' },
  { code: 'fo', name: 'Faroe Islands' },
  { code: 'fj', name: 'Fiji' },
  { code: 'fi', name: 'Finland' },
  { code: 'fr', name: 'France' },
  { code: 'gf', name: 'French Guiana' },
  { code: 'pf', name: 'French Polynesia' },
  { code: 'tf', name: 'French Southern Territories' },
  { code: 'ga', name: 'Gabon' },
  { code: 'gm', name: 'Gambia' },
  { code: 'ge', name: 'Georgia' },
  { code: 'de', name: 'Germany' },
  { code: 'gh', name: 'Ghana' },
  { code: 'gi', name: 'Gibraltar' },
  { code: 'gr', name: 'Greece' },
  { code: 'gl', name: 'Greenland' },
  { code: 'gd', name: 'Grenada' },
  { code: 'gp', name: 'Guadeloupe' },
  { code: 'gu', name: 'Guam' },
  { code: 'gt', name: 'Guatemala' },
  { code: 'gg', name: 'Guernsey' },
  { code: 'gn', name: 'Guinea' },
  { code: 'gw', name: 'Guinea-Bissau' },
  { code: 'gy', name: 'Guyana' },
  { code: 'ht', name: 'Haiti' },
  { code: 'hm', name: 'Heard Island and McDonald Islands' },
  { code: 'va', name: 'Holy See (Vatican City)' },
  { code: 'hn', name: 'Honduras' },
  { code: 'hk', name: 'Hong Kong, China', category: 'region', parentCode: 'cn' },
  { code: 'hu', name: 'Hungary' },
  { code: 'is', name: 'Iceland' },
  { code: 'in', name: 'India' },
  { code: 'id', name: 'Indonesia' },
  { code: 'ir', name: 'Iran' },
  { code: 'iq', name: 'Iraq' },
  { code: 'ie', name: 'Ireland' },
  { code: 'im', name: 'Isle of Man' },
  { code: 'il', name: 'Israel' },
  { code: 'it', name: 'Italy' },
  { code: 'jm', name: 'Jamaica' },
  { code: 'jp', name: 'Japan' },
  { code: 'je', name: 'Jersey' },
  { code: 'jo', name: 'Jordan' },
  { code: 'kz', name: 'Kazakhstan' },
  { code: 'ke', name: 'Kenya' },
  { code: 'ki', name: 'Kiribati' },
  { code: 'kp', name: 'Korea, North' },
  { code: 'kr', name: 'Korea, South' },
  { code: 'xk', name: 'Kosovo' },
  { code: 'kw', name: 'Kuwait' },
  { code: 'kg', name: 'Kyrgyzstan' },
  { code: 'la', name: "Lao People's Democratic Republic" },
  { code: 'lv', name: 'Latvia' },
  { code: 'lb', name: 'Lebanon' },
  { code: 'ls', name: 'Lesotho' },
  { code: 'lr', name: 'Liberia' },
  { code: 'LY'.toLowerCase(), name: 'Libya' },
  { code: 'li', name: 'Liechtenstein' },
  { code: 'lt', name: 'Lithuania' },
  { code: 'lu', name: 'Luxembourg' },
  { code: 'mo', name: 'Macau, China', category: 'region', parentCode: 'cn' },
  { code: 'mg', name: 'Madagascar' },
  { code: 'mw', name: 'Malawi' },
  { code: 'my', name: 'Malaysia' },
  { code: 'mv', name: 'Maldives' },
  { code: 'ml', name: 'Mali' },
  { code: 'mt', name: 'Malta' },
  { code: 'mh', name: 'Marshall Islands' },
  { code: 'mq', name: 'Martinique' },
  { code: 'mr', name: 'Mauritania' },
  { code: 'mu', name: 'Mauritius' },
  { code: 'yt', name: 'Mayotte' },
  { code: 'mx', name: 'Mexico' },
  { code: 'fm', name: 'Micronesia' },
  { code: 'md', name: 'Moldova' },
  { code: 'mc', name: 'Monaco' },
  { code: 'mn', name: 'Mongolia' },
  { code: 'me', name: 'Montenegro' },
  { code: 'ms', name: 'Montserrat' },
  { code: 'ma', name: 'Morocco' },
  { code: 'mz', name: 'Mozambique' },
  { code: 'mm', name: 'Myanmar' },
  { code: 'na', name: 'Namibia' },
  { code: 'nr', name: 'Nauru' },
  { code: 'np', name: 'Nepal' },
  { code: 'nl', name: 'Netherlands' },
  { code: 'nc', name: 'New Caledonia' },
  { code: 'nz', name: 'New Zealand' },
  { code: 'ni', name: 'Nicaragua' },
  { code: 'ne', name: 'Niger' },
  { code: 'ng', name: 'Nigeria' },
  { code: 'nu', name: 'Niue' },
  { code: 'nf', name: 'Norfolk Island' },
  { code: 'mk', name: 'North Macedonia' },
  { code: 'gb-nir', name: 'Northern Ireland' },
  { code: 'mp', name: 'Northern Mariana Islands' },
  { code: 'no', name: 'Norway' },
  { code: 'om', name: 'Oman' },
  { code: 'pk', name: 'Pakistan' },
  { code: 'pw', name: 'Palau' },
  { code: 'ps', name: 'Palestine, State of' },
  { code: 'pa', name: 'Panama' },
  { code: 'PG'.toLowerCase(), name: 'Papua New Guinea' },
  { code: 'py', name: 'Paraguay' },
  { code: 'pe', name: 'Peru' },
  { code: 'ph', name: 'Philippines' },
  { code: 'pn', name: 'Pitcairn' },
  { code: 'pl', name: 'Poland' },
  { code: 'pt', name: 'Portugal' },
  { code: 'pr', name: 'Puerto Rico' },
  { code: 'qa', name: 'Qatar' },
  { code: 're', name: 'Reunion' },
  { code: 'ro', name: 'Romania' },
  { code: 'ru', name: 'Russia' },
  { code: 'rw', name: 'Rwanda' },
  { code: 'bl', name: 'Saint Barthelemy' },
  { code: 'sh', name: 'Saint Helena, Ascension and Tristan da Cunha' },
  { code: 'kn', name: 'Saint Kitts and Nevis' },
  { code: 'lc', name: 'Saint Lucia' },
  { code: 'mf', name: 'Saint Martin (French part)' },
  { code: 'pm', name: 'Saint Pierre and Miquelon' },
  { code: 'vc', name: 'Saint Vincent and the Grenadines' },
  { code: 'ws', name: 'Samoa' },
  { code: 'sm', name: 'San Marino' },
  { code: 'st', name: 'Sao Tome and Principe' },
  { code: 'sa', name: 'Saudi Arabia' },
  { code: 'gb-sct', name: 'Scotland' },
  { code: 'sn', name: 'Senegal' },
  { code: 'rs', name: 'Serbia' },
  { code: 'sc', name: 'Seychelles' },
  { code: 'sl', name: 'Sierra Leone' },
  { code: 'sg', name: 'Singapore' },
  { code: 'sx', name: 'Sint Maarten (Dutch part)' },
  { code: 'sk', name: 'Slovakia' },
  { code: 'si', name: 'Slovenia' },
  { code: 'sb', name: 'Solomon Islands' },
  { code: 'so', name: 'Somalia' },
  { code: 'za', name: 'South Africa' },
  { code: 'gs', name: 'South Georgia and the South Sandwich Islands' },
  { code: 'SS'.toLowerCase(), name: 'South Sudan' },
  { code: 'es', name: 'Spain' },
  { code: 'lk', name: 'Sri Lanka' },
  { code: 'sd', name: 'Sudan' },
  { code: 'sr', name: 'Suriname' },
  { code: 'sj', name: 'Svalbard and Jan Mayen' },
  { code: 'se', name: 'Sweden' },
  { code: 'ch', name: 'Switzerland' },
  { code: 'sy', name: 'Syrian Arab Republic' },
  { code: 'tw', name: 'Taiwan, China', category: 'region', parentCode: 'cn' },
  { code: 'tj', name: 'Tajikistan' },
  { code: 'tz', name: 'Tanzania' },
  { code: 'th', name: 'Thailand' },
  { code: 'tl', name: 'Timor-Leste' },
  { code: 'tg', name: 'Togo' },
  { code: 'tk', name: 'Tokelau' },
  { code: 'to', name: 'Tonga' },
  { code: 'tt', name: 'Trinidad and Tobago' },
  { code: 'tn', name: 'Tunisia' },
  { code: 'tr', name: 'Turkey' },
  { code: 'tm', name: 'Turkmenistan' },
  { code: 'tc', name: 'Turks and Caicos Islands' },
  { code: 'tv', name: 'Tuvalu' },
  { code: 'ug', name: 'Uganda' },
  { code: 'ua', name: 'Ukraine' },
  { code: 'ae', name: 'United Arab Emirates' },
  { code: 'gb', name: 'United Kingdom' },
  { code: 'us', name: 'United States' },
  { code: 'um', name: 'United States Minor Outlying Islands' },
  { code: 'uy', name: 'Uruguay' },
  { code: 'uz', name: 'Uzbekistan' },
  { code: 'vu', name: 'Vanuatu' },
  { code: 've', name: 'Venezuela' },
  { code: 'vn', name: 'Vietnam' },
  { code: 'vg', name: 'Virgin Islands (British)' },
  { code: 'vi', name: 'Virgin Islands (U.S.)' },
  { code: 'gb-wls', name: 'Wales' },
  { code: 'wf', name: 'Wallis and Futuna' },
  { code: 'eh', name: 'Western Sahara' },
  { code: 'ye', name: 'Yemen' },
  { code: 'zm', name: 'Zambia' },
  { code: 'zw', name: 'Zimbabwe' },
];

export const FLAGCDN_FALLBACK_CODES: Readonly<Record<string, string>> = Object.fromEntries(
  FLAGS_API_COUNTRIES.map((entry) => [entry.code, entry.name]),
);

const VALID_FLAGCDN_CODE_REGEX = /^[a-z]{2}(?:-[a-z]{2,3})?$/;

/**
 * Strictly normalize country codes to lowercase FlagCDN format.
 * Supports standard ISO-3166-1 alpha-2 codes (e.g. 'vn', 'xk', 'dk', 'eu')
 * as well as FlagCDN sub-region hyphenated codes (e.g. 'gb-eng', 'gb-sct', 'us-ca').
 */
export function normalizeCountryCode(raw?: string | null): string {
  const cleaned = (raw ?? '').trim().toLowerCase();
  if (!VALID_FLAGCDN_CODE_REGEX.test(cleaned)) return '';
  return cleaned;
}

export function mergeFlagCdnCodesMap(
  remoteMap?: Record<string, unknown> | null,
): FlagsApiCountryOption[] {
  const merged = new Map<string, string>();

  for (const entry of FLAGS_API_COUNTRIES) {
    merged.set(entry.code, entry.name);
  }

  if (remoteMap && typeof remoteMap === 'object' && !Array.isArray(remoteMap)) {
    for (const [rawCode, rawName] of Object.entries(remoteMap)) {
      const code = normalizeCountryCode(rawCode);
      const name = typeof rawName === 'string' ? rawName.trim() : '';
      if (code && name) {
        merged.set(code, name);
      }
    }
  }

  // Always enforce canonical region labeling under China even after remote FlagCDN merges.
  for (const [code, override] of Object.entries(CHINA_REGION_OVERRIDES)) {
    merged.set(code, override.name);
  }

  return Array.from(merged.entries())
    .map(([code, name]): FlagsApiCountryOption => {
      if (Object.prototype.hasOwnProperty.call(CHINA_REGION_OVERRIDES, code)) {
        return { code, name, category: 'region', parentCode: 'cn' };
      }
      return { code, name, category: 'country' };
    })
    .sort((a, b) => a.name.localeCompare(b.name, 'en'));
}

let cachedCountries: FlagsApiCountryOption[] = (() => {
  if (typeof window !== 'undefined') {
    try {
      const raw = window.localStorage.getItem(FLAGCDN_CACHE_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as Record<string, unknown>;
        return mergeFlagCdnCodesMap(parsed);
      }
    } catch {
      // Fall back to static map
    }
  }
  return mergeFlagCdnCodesMap(null);
})();

let countryByCode = new Map<string, FlagsApiCountryOption>(
  cachedCountries.map((entry) => [entry.code, entry]),
);

let inflightFetchPromise: Promise<ReadonlyArray<FlagsApiCountryOption>> | null = null;
let hasFetchedRemoteCodes = false;

function setLoadedCountries(list: FlagsApiCountryOption[]) {
  cachedCountries = list;
  countryByCode = new Map(list.map((entry) => [entry.code, entry]));
}

export function getLoadedFlagCdnCountries(): ReadonlyArray<FlagsApiCountryOption> {
  return cachedCountries;
}

/**
 * Fetches and caches the live FlagCDN country dictionary from https://flagcdn.com/en/codes.json,
 * merging it with our built-in static fallback map so CS esports & sub-region codes are always ready.
 */
export async function loadFlagCdnCountryCodes(
  fetcher: typeof fetch | undefined = typeof fetch === 'function' ? fetch : undefined,
): Promise<ReadonlyArray<FlagsApiCountryOption>> {
  if (hasFetchedRemoteCodes) {
    return cachedCountries;
  }
  if (inflightFetchPromise) {
    return inflightFetchPromise;
  }
  if (!fetcher) {
    return cachedCountries;
  }

  inflightFetchPromise = (async () => {
    try {
      const res = await fetcher(FLAGCDN_CODES_URL, { cache: 'force-cache' });
      if (!res.ok) return cachedCountries;
      const data = (await res.json()) as Record<string, unknown>;
      if (data && typeof data === 'object' && !Array.isArray(data)) {
        const merged = mergeFlagCdnCodesMap(data);
        setLoadedCountries(merged);
        hasFetchedRemoteCodes = true;
        if (typeof window !== 'undefined') {
          try {
            window.localStorage.setItem(FLAGCDN_CACHE_STORAGE_KEY, JSON.stringify(data));
          } catch {
            // Ignore quota errors
          }
        }
      }
    } catch {
      // Offline or blocked — built-in static fallback remains active
    } finally {
      inflightFetchPromise = null;
    }
    return cachedCountries;
  })();

  return inflightFetchPromise;
}

export function findFlagsApiCountry(
  rawCode?: string | null,
  countriesList?: ReadonlyArray<FlagsApiCountryOption>,
): FlagsApiCountryOption | null {
  const code = normalizeCountryCode(rawCode);
  if (!code) return null;
  if (countriesList) {
    return countriesList.find((c) => c.code === code) ?? null;
  }
  return countryByCode.get(code) ?? null;
}

/**
 * Resolves the flag asset code used for FlagCDN URLs.
 * Regions under China (hk, mo, tw) always render the China flag (cn) rather than separate flags.
 */
export function resolveFlagAssetCode(rawCode?: string | null): string {
  const code = normalizeCountryCode(rawCode);
  if (!code) return '';
  if (Object.prototype.hasOwnProperty.call(CHINA_REGION_OVERRIDES, code)) {
    return 'cn';
  }
  return code;
}

/**
 * Builds the FlagCDN w80 PNG flag URL with strictly lowercase country/region code normalization.
 * Returns null for empty or malformed codes.
 */
export function getFlagCdnUrl(rawCode?: string | null, cdnWidth = 80): string | null {
  const assetCode = resolveFlagAssetCode(rawCode);
  if (!assetCode) return null;
  if (cdnWidth === 160 || cdnWidth === 320) {
    return `https://flagcdn.com/w${cdnWidth}/${assetCode}.png`;
  }
  return `${FLAGCDN_BASE_URL}/${assetCode}.png`;
}

export const getFlagsApiUrl = getFlagCdnUrl;

export function filterFlagsApiCountries(
  query: string,
  countriesList: ReadonlyArray<FlagsApiCountryOption> = cachedCountries,
): FlagsApiCountryOption[] {
  const q = query.trim().toLowerCase();
  if (!q) return [...countriesList];

  const exactCodeMatches: FlagsApiCountryOption[] = [];
  const startsWithMatches: FlagsApiCountryOption[] = [];
  const substringMatches: FlagsApiCountryOption[] = [];

  for (const country of countriesList) {
    const codeLower = country.code.toLowerCase();
    const nameLower = country.name.toLowerCase();
    const regionMeta = CHINA_REGION_OVERRIDES[codeLower];
    const keywordHit = regionMeta
      ? regionMeta.keywords.some((kw) => kw.includes(q) || q.includes(kw))
      : false;
    if (codeLower === q) {
      exactCodeMatches.push(country);
    } else if (codeLower.startsWith(q) || nameLower.startsWith(q)) {
      startsWithMatches.push(country);
    } else if (nameLower.includes(q) || codeLower.includes(q) || keywordHit) {
      substringMatches.push(country);
    }
  }

  return [...exactCodeMatches, ...startsWithMatches, ...substringMatches];
}
