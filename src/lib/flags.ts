import { assetUrl } from './teamAssets';

/**
 * Self-hosted country flags (public/flags/<iso>.svg).
 *
 * The SVGs are from flag-icons v7.2.3 (MIT licence; see CREDITS.md),
 * bundled locally so no flag image is ever hotlinked from a CDN.
 * Keys cover every country/nationality string used in the app's data:
 * circuit/GP countries, driver nationalities and constructor
 * nationalities (both country-name and demonym forms, as they appear
 * in the bundled JSON and Jolpica/OpenF1 responses).
 */
export const COUNTRY_CODES: Record<string, string> = {
  // Circuit / Grand Prix countries
  'Australia': 'au',
  'Austria': 'at',
  'Azerbaijan': 'az',
  'Bahrain': 'bh',
  'Belgium': 'be',
  'Brazil': 'br',
  'Canada': 'ca',
  'China': 'cn',
  'France': 'fr',
  'Germany': 'de',
  'Hungary': 'hu',
  'Italy': 'it',
  'Japan': 'jp',
  'Malaysia': 'my',
  'Mexico': 'mx',
  'Monaco': 'mc',
  'Netherlands': 'nl',
  'Portugal': 'pt',
  'Qatar': 'qa',
  'Russia': 'ru',
  'Saudi Arabia': 'sa',
  'Singapore': 'sg',
  'Spain': 'es',
  'Thailand': 'th',
  'Turkey': 'tr',
  'UAE': 'ae',
  'United Arab Emirates': 'ae',
  'United Kingdom': 'gb',
  'UK': 'gb',
  'USA': 'us',
  'United States': 'us',
  'Argentina': 'ar',
  'Finland': 'fi',
  'New Zealand': 'nz',
  // Driver / constructor nationalities (demonym form)
  'American': 'us',
  'Argentine': 'ar',
  'Australian': 'au',
  'Austrian': 'at',
  'Brazilian': 'br',
  'British': 'gb',
  'Canadian': 'ca',
  'Chinese': 'cn',
  'Danish': 'dk',
  'Dutch': 'nl',
  'Finnish': 'fi',
  'French': 'fr',
  'German': 'de',
  'Italian': 'it',
  'Japanese': 'jp',
  'Mexican': 'mx',
  'Monegasque': 'mc',
  'New Zealander': 'nz',
  'Polish': 'pl',
  'Russian': 'ru',
  'Spanish': 'es',
  'Thai': 'th',
};

/** Every ISO code with a bundled flag file in public/flags/. */
export const BUNDLED_FLAG_CODES: readonly string[] = [
  ...new Set(Object.values(COUNTRY_CODES)),
].sort();

export function getFlagUrl(country: string): string | null {
  const code = COUNTRY_CODES[country];
  if (!code) return null;
  return assetUrl(`flags/${code}.svg`);
}

export function getFlagEmoji(country: string): string {
  const code = COUNTRY_CODES[country];
  if (!code) return '🏁';
  const codePoints = code
    .toUpperCase()
    .split('')
    .map(char => 0x1f1a5 + char.charCodeAt(0));
  return String.fromCodePoint(...codePoints);
}
