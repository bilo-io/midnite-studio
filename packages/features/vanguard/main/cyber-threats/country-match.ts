/**
 * Deterministic victim/target country extractor for cyberattack news &
 * threat-intel feeds.
 *
 * Supports direct ISO2 validation (Ransomware.live) and word-boundary matching
 * over country names, demonyms, and national CERT/cyber-agency markers with
 * explicit false-positive guards (e.g., lowercase "us", lowercase "turkey",
 * US state "Georgia", person name "Jordan").
 */

import type { Iso2Code } from '@midnite/studio-shared';

const VALID_ISO2: ReadonlySet<string> = new Set([
  'AF', 'AL', 'DZ', 'AO', 'AQ', 'AR', 'AM', 'AU', 'AT', 'AZ', 'BS', 'BH', 'BD', 'BY', 'BE', 'BZ',
  'BJ', 'BT', 'BO', 'BA', 'BW', 'BR', 'BN', 'BG', 'BF', 'BI', 'KH', 'CM', 'CA', 'CF', 'TD', 'CL',
  'CN', 'CO', 'CG', 'CD', 'CR', 'CI', 'HR', 'CU', 'CY', 'CZ', 'DK', 'DJ', 'DO', 'EC', 'EG', 'SV',
  'GQ', 'ER', 'EE', 'SZ', 'ET', 'FK', 'FJ', 'FI', 'FR', 'TF', 'GA', 'GM', 'GE', 'DE', 'GH', 'GR',
  'GL', 'GT', 'GN', 'GW', 'GY', 'HT', 'HN', 'HK', 'HU', 'IS', 'IN', 'ID', 'IR', 'IQ', 'IE', 'IL',
  'IT', 'JM', 'JP', 'JO', 'KZ', 'KE', 'KP', 'KR', 'XK', 'KW', 'KG', 'LA', 'LV', 'LB', 'LS', 'LR',
  'LY', 'LT', 'LU', 'MG', 'MW', 'MY', 'ML', 'MT', 'MR', 'MX', 'MD', 'MN', 'ME', 'MA', 'MZ', 'MM',
  'NA', 'NP', 'NL', 'NC', 'NZ', 'NI', 'NE', 'NG', 'MK', 'NO', 'OM', 'PK', 'PS', 'PA', 'PG', 'PY',
  'PE', 'PH', 'PL', 'PT', 'PR', 'QA', 'RO', 'RU', 'RW', 'SA', 'SN', 'RS', 'SL', 'SG', 'SK', 'SI',
  'SB', 'SO', 'ZA', 'SS', 'ES', 'LK', 'SD', 'SR', 'SE', 'CH', 'SY', 'TW', 'TJ', 'TZ', 'TH', 'TL',
  'TG', 'TT', 'TN', 'TR', 'TM', 'UG', 'UA', 'AE', 'GB', 'US', 'UY', 'UZ', 'VU', 'VE', 'VN', 'EH',
  'YE', 'ZM', 'ZW',
]);

/** Validates a raw country code (normalizing common non-ISO `"UK"` -> `"GB"`). */
export function normalizeIso2(raw: unknown): Iso2Code | null {
  if (typeof raw !== 'string') return null;
  const upper = raw.trim().toUpperCase();
  if (upper === 'UK') return 'GB';
  return VALID_ISO2.has(upper) ? upper : null;
}

type MatchRule = {
  iso2: Iso2Code;
  pattern: RegExp;
  /** Optional guard returning false to reject known false positives. */
  guard?: (text: string) => boolean;
};

const US_GEORGIA_HINT = /\b(Atlanta|Savannah|Fulton\s+County|Georgia\s+Tech|US\s+state|U\.S\.\s+state|County,\s*GA|,\s*GA\b|American\s+state)\b/i;

/**
 * Ordered from most specific (multi-word names, CERT agencies, uppercase codes)
 * to general country names and demonyms.
 */
const MATCH_RULES: readonly MatchRule[] = [
  // National CERTs & cyber agencies (high precision)
  { iso2: 'UA', pattern: /\bCERT-UA\b/ },
  { iso2: 'US', pattern: /\b(CISA|US-CERT|FBI|NSA|Pentagon)\b/ },
  { iso2: 'GB', pattern: /\b(NCSC|GCHQ|NHS)\b/ },
  { iso2: 'DE', pattern: /\bBSI\b(?=.*\b(German|Germany|cyber|agency|security|federal)\b)/i },
  { iso2: 'FR', pattern: /\b(ANSSI|CERT-FR)\b/ },
  { iso2: 'AU', pattern: /\b(ACSC|ASD)\b(?=.*\b(Australia|Australian|cyber|security|advisory)\b)/i },
  { iso2: 'JP', pattern: /\bJPCERT\b/ },
  { iso2: 'KR', pattern: /\bKISA\b/ },
  { iso2: 'IN', pattern: /\bCERT-In\b/i },
  { iso2: 'CA', pattern: /\b(CCCS|CSE)\b(?=.*\b(Canada|Canadian|cyber|security)\b)/i },
  { iso2: 'PL', pattern: /\bCERT\s+Polska\b/i },
  { iso2: 'SG', pattern: /\bSingCERT\b/i },

  // Multi-word countries & unambiguous geopolitical phrases
  { iso2: 'US', pattern: /\b(United\s+States|U\.S\.A?\.|American\s+(?:hospital|city|school|bank|agency|utility|company|companies|firm|government|infrastructure|healthcare|municipal))\b/i },
  { iso2: 'US', pattern: /\b(?:US|USA)\b/ },
  { iso2: 'GB', pattern: /\b(United\s+Kingdom|Great\s+Britain|Britain|British|England|Scotland|Wales|London)\b/i },
  { iso2: 'GB', pattern: /\b(?:UK|U\.K\.)\b/ },
  { iso2: 'KR', pattern: /\b(South\s+Korea|South\s+Korean|Seoul)\b/i },
  { iso2: 'KP', pattern: /\b(North\s+Korea|North\s+Korean|DPRK|Pyongyang)\b/i },
  { iso2: 'ZA', pattern: /\b(South\s+Africa|South\s+African|Johannesburg)\b/i },
  { iso2: 'SA', pattern: /\b(Saudi\s+Arabia|Saudi|Riyadh)\b/i },
  { iso2: 'AE', pattern: /\b(United\s+Arab\s+Emirates|Emirati|Dubai|Abu\s+Dhabi)\b/i },
  { iso2: 'AE', pattern: /\bUAE\b/ },
  { iso2: 'NZ', pattern: /\b(New\s+Zealand|Auckland|Wellington)\b/i },
  { iso2: 'HK', pattern: /\bHong\s+Kong\b/i },
  { iso2: 'CZ', pattern: /\b(Czech\s+Republic|Czechia|Czech|Prague)\b/i },
  { iso2: 'CR', pattern: /\bCosta\s+Rica\b/i },
  { iso2: 'LK', pattern: /\bSri\s+Lanka\b/i },
  { iso2: 'DO', pattern: /\bDominican\s+Republic\b/i },
  { iso2: 'SV', pattern: /\bEl\s+Salvador\b/i },
  { iso2: 'BA', pattern: /\bBosnia\b/i },
  { iso2: 'MK', pattern: /\bNorth\s+Macedonia\b/i },

  // Major single-word countries & demonyms
  { iso2: 'UA', pattern: /\b(Ukraine|Ukrainian|Kyiv)\b/i },
  { iso2: 'RU', pattern: /\b(Russia|Russian|Moscow|Kremlin)\b/i },
  { iso2: 'CN', pattern: /\b(China|Chinese|Beijing|Shanghai)\b/i },
  { iso2: 'DE', pattern: /\b(Germany|German|Berlin|Munich)\b/i },
  { iso2: 'FR', pattern: /\b(France|French|Paris)\b/i },
  { iso2: 'IT', pattern: /\b(Italy|Italian|Rome|Milan)\b/i },
  { iso2: 'ES', pattern: /\b(Spain|Spanish|Madrid|Barcelona)\b/i },
  { iso2: 'PT', pattern: /\b(Portugal|Portuguese|Lisbon)\b/i },
  { iso2: 'NL', pattern: /\b(Netherlands|Dutch|Amsterdam)\b/i },
  { iso2: 'BE', pattern: /\b(Belgium|Belgian|Brussels)\b/i },
  { iso2: 'CH', pattern: /\b(Switzerland|Swiss|Zurich|Geneva)\b/i },
  { iso2: 'AT', pattern: /\b(Austria|Austrian|Vienna)\b/i },
  { iso2: 'PL', pattern: /\b(Poland|Polish|Warsaw)\b/i },
  { iso2: 'SE', pattern: /\b(Sweden|Swedish|Stockholm)\b/i },
  { iso2: 'NO', pattern: /\b(Norway|Norwegian|Oslo)\b/i },
  { iso2: 'FI', pattern: /\b(Finland|Finnish|Helsinki)\b/i },
  { iso2: 'DK', pattern: /\b(Denmark|Danish|Copenhagen)\b/i },
  { iso2: 'IE', pattern: /\b(Ireland|Irish|Dublin)\b/i },
  { iso2: 'GR', pattern: /\b(Greece|Greek|Athens)\b/i },
  { iso2: 'RO', pattern: /\b(Romania|Romanian|Bucharest)\b/i },
  { iso2: 'HU', pattern: /\b(Hungary|Hungarian|Budapest)\b/i },
  { iso2: 'BG', pattern: /\b(Bulgaria|Bulgarian|Sofia)\b/i },
  { iso2: 'SK', pattern: /\b(Slovakia|Slovak|Bratislava)\b/i },
  { iso2: 'HR', pattern: /\b(Croatia|Croatian|Zagreb)\b/i },
  { iso2: 'SI', pattern: /\b(Slovenia|Slovenian|Ljubljana)\b/i },
  { iso2: 'RS', pattern: /\b(Serbia|Serbian|Belgrade)\b/i },
  { iso2: 'LT', pattern: /\b(Lithuania|Lithuanian|Vilnius)\b/i },
  { iso2: 'LV', pattern: /\b(Latvia|Latvian|Riga)\b/i },
  { iso2: 'EE', pattern: /\b(Estonia|Estonian|Tallinn)\b/i },
  { iso2: 'BY', pattern: /\b(Belarus|Belarusian|Minsk)\b/i },
  { iso2: 'MD', pattern: /\b(Moldova|Moldovan)\b/i },
  { iso2: 'AL', pattern: /\b(Albania|Albanian|Tirana)\b/i },
  { iso2: 'IS', pattern: /\b(Iceland|Icelandic|Reykjavik)\b/i },
  { iso2: 'LU', pattern: /\bLuxembourg\b/i },
  { iso2: 'CY', pattern: /\b(Cyprus|Cypriot)\b/i },
  { iso2: 'MT', pattern: /\b(Malta|Maltese)\b/i },
  { iso2: 'XK', pattern: /\bKosovo\b/i },

  { iso2: 'CA', pattern: /\b(Canada|Canadian|Toronto|Ottawa|Montreal)\b/i },
  { iso2: 'MX', pattern: /\b(Mexico|Mexican)\b/i },
  { iso2: 'BR', pattern: /\b(Brazil|Brazilian|Brasilia|Sao\s+Paulo)\b/i },
  { iso2: 'AR', pattern: /\b(Argentina|Argentine|Argentinian|Buenos\s+Aires)\b/i },
  { iso2: 'CL', pattern: /\b(Chile|Chilean|Santiago)\b/i },
  { iso2: 'CO', pattern: /\b(Colombia|Colombian|Bogota)\b/i },
  { iso2: 'PE', pattern: /\b(Peru|Peruvian|Lima)\b/i },
  { iso2: 'VE', pattern: /\b(Venezuela|Venezuelan|Caracas)\b/i },
  { iso2: 'EC', pattern: /\b(Ecuador|Ecuadorian)\b/i },
  { iso2: 'UY', pattern: /\b(Uruguay|Uruguayan)\b/i },
  { iso2: 'PY', pattern: /\b(Paraguay|Paraguayan)\b/i },
  { iso2: 'BO', pattern: /\b(Bolivia|Bolivian)\b/i },
  { iso2: 'PA', pattern: /\b(Panama|Panamanian)\b/i },
  { iso2: 'CU', pattern: /\b(Cuba|Cuban|Havana)\b/i },

  { iso2: 'JP', pattern: /\b(Japan|Japanese|Tokyo)\b/i },
  { iso2: 'IN', pattern: /\b(India|Indian|Mumbai|New\s+Delhi|Bengaluru)\b/i },
  { iso2: 'AU', pattern: /\b(Australia|Australian|Sydney|Melbourne|Canberra)\b/i },
  { iso2: 'SG', pattern: /\b(Singapore|Singaporean)\b/i },
  { iso2: 'TW', pattern: /\b(Taiwan|Taiwanese|Taipei)\b/i },
  { iso2: 'ID', pattern: /\b(Indonesia|Indonesian|Jakarta)\b/i },
  { iso2: 'VN', pattern: /\b(Vietnam|Vietnamese|Hanoi)\b/i },
  { iso2: 'TH', pattern: /\b(Thailand|Thai|Bangkok)\b/i },
  { iso2: 'MY', pattern: /\b(Malaysia|Malaysian|Kuala\s+Lumpur)\b/i },
  { iso2: 'PH', pattern: /\b(Philippines|Philippine|Filipino|Manila)\b/i },
  { iso2: 'PK', pattern: /\b(Pakistan|Pakistani|Islamabad)\b/i },
  { iso2: 'BD', pattern: /\b(Bangladesh|Bangladeshi|Dhaka)\b/i },
  { iso2: 'KZ', pattern: /\b(Kazakhstan|Kazakh)\b/i },
  { iso2: 'UZ', pattern: /\b(Uzbekistan|Uzbek)\b/i },
  { iso2: 'MN', pattern: /\b(Mongolia|Mongolian)\b/i },
  { iso2: 'KH', pattern: /\b(Cambodia|Cambodian)\b/i },
  { iso2: 'MM', pattern: /\b(Myanmar|Burmese)\b/i },
  { iso2: 'NP', pattern: /\b(Nepal|Nepalese)\b/i },

  { iso2: 'IL', pattern: /\b(Israel|Israeli|Tel\s+Aviv|Jerusalem)\b/i },
  { iso2: 'IR', pattern: /\b(Iran|Iranian|Tehran)\b/i },
  { iso2: 'IQ', pattern: /\b(Iraq|Iraqi|Baghdad)\b/i },
  { iso2: 'SY', pattern: /\b(Syria|Syrian|Damascus)\b/i },
  { iso2: 'LB', pattern: /\b(Lebanon|Lebanese|Beirut)\b/i },
  { iso2: 'QA', pattern: /\b(Qatar|Qatari|Doha)\b/i },
  { iso2: 'KW', pattern: /\b(Kuwait|Kuwaiti)\b/i },
  { iso2: 'BH', pattern: /\b(Bahrain|Bahraini)\b/i },
  { iso2: 'OM', pattern: /\b(Oman|Omani)\b/i },
  { iso2: 'YE', pattern: /\b(Yemen|Yemeni)\b/i },
  { iso2: 'AZ', pattern: /\b(Azerbaijan|Azerbaijani|Baku)\b/i },
  { iso2: 'AM', pattern: /\b(Armenia|Armenian|Yerevan)\b/i },

  { iso2: 'EG', pattern: /\b(Egypt|Egyptian|Cairo)\b/i },
  { iso2: 'NG', pattern: /\b(Nigeria|Nigerian|Lagos|Abuja)\b/i },
  { iso2: 'KE', pattern: /\b(Kenya|Kenyan|Nairobi)\b/i },
  { iso2: 'MA', pattern: /\b(Morocco|Moroccan|Rabat)\b/i },
  { iso2: 'DZ', pattern: /\b(Algeria|Algerian|Algiers)\b/i },
  { iso2: 'TN', pattern: /\b(Tunisia|Tunisian|Tunis)\b/i },
  { iso2: 'ET', pattern: /\b(Ethiopia|Ethiopian|Addis\s+Ababa)\b/i },
  { iso2: 'GH', pattern: /\b(Ghana|Ghanaian|Accra)\b/i },
  { iso2: 'TZ', pattern: /\b(Tanzania|Tanzanian)\b/i },
  { iso2: 'UG', pattern: /\b(Uganda|Ugandan)\b/i },
  { iso2: 'SN', pattern: /\b(Senegal|Senegalese)\b/i },
  { iso2: 'AO', pattern: /\b(Angola|Angolan)\b/i },
  { iso2: 'ZW', pattern: /\b(Zimbabwe|Zimbabwean)\b/i },

  // Disambiguated countries (require casing or context guards)
  { iso2: 'TR', pattern: /\b(Türkiye|Turkiye|Turkish|Ankara|Istanbul)\b/i },
  { iso2: 'TR', pattern: /\bTurkey\b/ },
  {
    iso2: 'GE',
    pattern: /\b(Georgian|Tbilisi)\b/i,
  },
  {
    iso2: 'GE',
    pattern: /\bGeorgia\b/,
    guard: (text) => !US_GEORGIA_HINT.test(text),
  },
  {
    iso2: 'JO',
    pattern: /\b(Jordanian|Kingdom\s+of\s+Jordan|Amman|Jordan's\s+(?:government|ministry|telecom|bank|infrastructure))\b/i,
  },
];

/** Extracts the earliest-mentioned unambiguous country ISO2 from a headline or summary, or `null`. */
export function extractCountryFromText(text: string): Iso2Code | null {
  if (!text) return null;
  let bestIso: Iso2Code | null = null;
  let bestIndex = Infinity;

  for (const rule of MATCH_RULES) {
    const match = rule.pattern.exec(text);
    if (!match) continue;
    if (rule.guard && !rule.guard(text)) continue;
    if (match.index < bestIndex) {
      bestIndex = match.index;
      bestIso = rule.iso2;
    }
  }
  return bestIso;
}
