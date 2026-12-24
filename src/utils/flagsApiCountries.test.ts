import test from 'node:test';
import assert from 'node:assert/strict';
import {
  FLAGCDN_CODES_URL,
  FLAGS_API_COUNTRIES,
  filterFlagsApiCountries,
  findFlagsApiCountry,
  getFlagCdnUrl,
  getFlagsApiUrl,
  loadFlagCdnCountryCodes,
  mergeFlagCdnCodesMap,
  normalizeCountryCode,
} from './flagsApiCountries';

test('FlagCDN fallback country list includes standard ISO-3166-1 alpha-2, Kosovo (xk), EU (eu), and UK sub-regions', () => {
  assert.ok(FLAGS_API_COUNTRIES.length >= 245);
  for (const requiredCode of ['xk', 'vn', 'dk', 'se', 'fr', 'br', 'ua', 'ru', 'us', 'de', 'pl', 'fi', 'no', 'au', 'ca', 'gb', 'gb-eng', 'gb-sct', 'gb-wls', 'gb-nir', 'eu']) {
    const found = findFlagsApiCountry(requiredCode);
    assert.ok(found, `Expected FlagCDN fallback code ${requiredCode} to exist`);
    assert.equal(found.code, requiredCode);
  }
  assert.equal(findFlagsApiCountry('XK')?.name, 'Kosovo');
  assert.equal(findFlagsApiCountry('VN')?.name, 'Vietnam');
  assert.equal(findFlagsApiCountry('DK')?.name, 'Denmark');
  assert.equal(findFlagsApiCountry('GB-ENG')?.name, 'England');
});

test('getFlagCdnUrl / getFlagsApiUrl strictly lowercases codes and supports sub-region hyphenated codes', () => {
  assert.equal(getFlagCdnUrl('DK'), 'https://flagcdn.com/w80/dk.png');
  assert.equal(getFlagsApiUrl(' ua '), 'https://flagcdn.com/w80/ua.png');
  assert.equal(getFlagCdnUrl('XK'), 'https://flagcdn.com/w80/xk.png');
  assert.equal(getFlagCdnUrl('vn'), 'https://flagcdn.com/w80/vn.png');
  assert.equal(getFlagCdnUrl('US'), 'https://flagcdn.com/w80/us.png');
  assert.equal(getFlagCdnUrl('BR'), 'https://flagcdn.com/w80/br.png');
  assert.equal(getFlagCdnUrl('GB-ENG'), 'https://flagcdn.com/w80/gb-eng.png');
  assert.equal(getFlagCdnUrl('us-ca'), 'https://flagcdn.com/w80/us-ca.png');
  assert.equal(getFlagCdnUrl(''), null);
  assert.equal(getFlagCdnUrl('--'), null);
  assert.equal(getFlagCdnUrl(null), null);
  assert.equal(getFlagCdnUrl('USA'), null);
  assert.equal(normalizeCountryCode('  SE '), 'se');
  assert.equal(normalizeCountryCode('GB-SCT'), 'gb-sct');
  assert.equal(normalizeCountryCode(''), '');
});

test('filterFlagsApiCountries supports live search by country name or lowercase/sub-region code', () => {
  const byName = filterFlagsApiCountries('Denmark');
  assert.equal(byName[0]?.code, 'dk');

  const byCode = filterFlagsApiCountries('UA');
  assert.equal(byCode[0]?.code, 'ua');

  const englandMatches = filterFlagsApiCountries('gb-eng');
  assert.equal(englandMatches[0]?.code, 'gb-eng');
  assert.equal(englandMatches[0]?.name, 'England');

  const vnMatches = filterFlagsApiCountries('vn');
  assert.equal(vnMatches[0]?.code, 'vn');
  assert.equal(vnMatches[0]?.name, 'Vietnam');

  const kosovoMatches = filterFlagsApiCountries('Kosovo');
  assert.equal(kosovoMatches[0]?.code, 'xk');

  const all = filterFlagsApiCountries('');
  assert.ok(all.length >= FLAGS_API_COUNTRIES.length);
});

test('mergeFlagCdnCodesMap and loadFlagCdnCountryCodes merge remote codes.json with static fallback', async () => {
  const merged = mergeFlagCdnCodesMap({
    'us-tx': 'Texas',
    'us-ca': 'California',
    xk: 'Kosovo',
    invalid_code_123: 'Ignored',
  });
  assert.ok(merged.some((c) => c.code === 'us-tx' && c.name === 'Texas'));
  assert.ok(merged.some((c) => c.code === 'us-ca' && c.name === 'California'));
  assert.ok(merged.some((c) => c.code === 'vn' && c.name === 'Vietnam'));
  assert.ok(!merged.some((c) => c.code === 'invalid_code_123'));

  let requestedUrl = '';
  const mockFetch = (async (input: string | URL | Request) => {
    requestedUrl = String(input);
    return {
      ok: true,
      json: async () => ({ 'us-ny': 'New York', xk: 'Kosovo' }),
    } as unknown as Response;
  }) as typeof fetch;

  const loaded = await loadFlagCdnCountryCodes(mockFetch);
  assert.equal(requestedUrl, FLAGCDN_CODES_URL);
  assert.ok(loaded.some((c) => c.code === 'us-ny' && c.name === 'New York'));
  assert.equal(findFlagsApiCountry('us-ny')?.name, 'New York');
});

test('Hong Kong, Macau, and Taiwan are labeled under China and always resolve to the China flag (cn.png)', () => {
  const merged = mergeFlagCdnCodesMap({
    hk: 'Hong Kong',
    mo: 'Macao',
    tw: 'Taiwan',
    cn: 'China',
  });

  const hk = merged.find((c) => c.code === 'hk');
  const mo = merged.find((c) => c.code === 'mo');
  const tw = merged.find((c) => c.code === 'tw');
  const cn = merged.find((c) => c.code === 'cn');

  assert.equal(cn?.category, 'country');
  assert.equal(hk?.name, 'Hong Kong, China');
  assert.equal(hk?.category, 'region');
  assert.equal(hk?.parentCode, 'cn');
  assert.equal(mo?.name, 'Macau, China');
  assert.equal(mo?.category, 'region');
  assert.equal(mo?.parentCode, 'cn');
  assert.equal(tw?.name, 'Taiwan, China');
  assert.equal(tw?.category, 'region');
  assert.equal(tw?.parentCode, 'cn');

  // Flag URLs must always resolve to China's flag (cn.png) — never separate flags
  for (const code of ['hk', 'HK', 'mo', 'MO', 'tw', 'TW']) {
    assert.equal(getFlagCdnUrl(code), 'https://flagcdn.com/w80/cn.png');
    assert.equal(getFlagCdnUrl(code, 160), 'https://flagcdn.com/w160/cn.png');
    assert.equal(getFlagsApiUrl(code), 'https://flagcdn.com/w80/cn.png');
  }

  const macaoMatches = filterFlagsApiCountries('macao', merged);
  assert.ok(macaoMatches.some((c) => c.code === 'mo'));

  const chinaMatches = filterFlagsApiCountries('china', merged);
  assert.ok(chinaMatches.some((c) => c.code === 'cn'));
  assert.ok(chinaMatches.some((c) => c.code === 'hk'));
  assert.ok(chinaMatches.some((c) => c.code === 'mo'));
  assert.ok(chinaMatches.some((c) => c.code === 'tw'));

  const zhHkMatches = filterFlagsApiCountries('香港', merged);
  assert.ok(zhHkMatches.some((c) => c.code === 'hk'));
  const zhTwMatches = filterFlagsApiCountries('台湾', merged);
  assert.ok(zhTwMatches.some((c) => c.code === 'tw'));
});
