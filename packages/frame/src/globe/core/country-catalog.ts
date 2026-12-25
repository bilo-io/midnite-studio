/**
 * Complete static geopolitical catalog covering all 177 Natural Earth 1:110m
 * geometries (including disputed territories XK/XS/XN) plus key micro-states
 * frequently referenced in threat-intel feeds (SG, HK, BH, MT).
 */

import type {
  ContinentId,
  HemisphereId,
  Iso2Code,
  PoliticalBlocId,
} from '@midnite/studio-shared';

export type CountryMeta = {
  iso2: Iso2Code;
  iso3: string;
  numeric: string | null;
  name: string;
  aliases: readonly string[];
  continent: ContinentId;
  hemispheres: readonly HemisphereId[];
  blocs: readonly PoliticalBlocId[];
  /** Visual centroid `[lat, lon]`. */
  centroid: readonly [lat: number, lon: number];
  isDisputed?: boolean;
};

export const CONTINENT_LABELS: Readonly<Record<ContinentId, string>> = {
  africa: 'Africa',
  antarctica: 'Antarctica',
  asia: 'Asia',
  europe: 'Europe',
  'north-america': 'North America',
  oceania: 'Oceania',
  'south-america': 'South America',
};

export const HEMISPHERE_LABELS: Readonly<Record<HemisphereId, string>> = {
  northern: 'Northern',
  southern: 'Southern',
  eastern: 'Eastern',
  western: 'Western',
};

export const BLOC_LABELS: Readonly<Record<PoliticalBlocId, string>> = {
  nato: 'NATO',
  eu: 'EU',
  brics: 'BRICS',
  g7: 'G7',
  g20: 'G20',
  'five-eyes': 'Five Eyes',
  asean: 'ASEAN',
  au: 'African Union',
  oecd: 'OECD',
  opec: 'OPEC',
  mercosur: 'Mercosur',
  sco: 'SCO',
};

const BLOC_MEMBERS: Readonly<Record<PoliticalBlocId, ReadonlySet<Iso2Code>>> = {
  nato: new Set([
    'AL', 'BE', 'BG', 'CA', 'HR', 'CZ', 'DK', 'EE', 'FI', 'FR', 'DE', 'GR', 'HU', 'IS', 'IT',
    'LV', 'LT', 'LU', 'ME', 'NL', 'MK', 'NO', 'PL', 'PT', 'RO', 'SK', 'SI', 'ES', 'SE', 'TR',
    'GB', 'US',
  ]),
  eu: new Set([
    'AT', 'BE', 'BG', 'HR', 'CY', 'CZ', 'DK', 'EE', 'FI', 'FR', 'DE', 'GR', 'HU', 'IE', 'IT',
    'LV', 'LT', 'LU', 'MT', 'NL', 'PL', 'PT', 'RO', 'SK', 'SI', 'ES', 'SE',
  ]),
  brics: new Set(['BR', 'RU', 'IN', 'CN', 'ZA', 'EG', 'ET', 'IR', 'AE', 'ID']),
  g7: new Set(['CA', 'FR', 'DE', 'IT', 'JP', 'GB', 'US']),
  g20: new Set([
    'AR', 'AU', 'BR', 'CA', 'CN', 'FR', 'DE', 'IN', 'ID', 'IT', 'JP', 'MX', 'RU', 'SA', 'ZA',
    'KR', 'TR', 'GB', 'US',
  ]),
  'five-eyes': new Set(['AU', 'CA', 'NZ', 'GB', 'US']),
  asean: new Set(['BN', 'KH', 'ID', 'LA', 'MY', 'MM', 'PH', 'SG', 'TH', 'VN']),
  au: new Set([
    'DZ', 'AO', 'BJ', 'BW', 'BF', 'BI', 'CM', 'CF', 'TD', 'CG', 'CD', 'CI', 'DJ', 'EG', 'GQ',
    'ER', 'SZ', 'ET', 'GA', 'GM', 'GH', 'GN', 'GW', 'KE', 'LS', 'LR', 'LY', 'MG', 'MW', 'ML',
    'MR', 'MA', 'MZ', 'NA', 'NE', 'NG', 'RW', 'SN', 'SL', 'SO', 'ZA', 'SS', 'SD', 'TZ', 'TG',
    'TN', 'UG', 'ZM', 'ZW', 'EH', 'XS',
  ]),
  oecd: new Set([
    'AU', 'AT', 'BE', 'CA', 'CL', 'CO', 'CR', 'CZ', 'DK', 'EE', 'FI', 'FR', 'DE', 'GR', 'HU',
    'IS', 'IE', 'IL', 'IT', 'JP', 'KR', 'LV', 'LT', 'LU', 'MX', 'NL', 'NZ', 'NO', 'PL', 'PT',
    'SK', 'SI', 'ES', 'SE', 'CH', 'TR', 'GB', 'US',
  ]),
  opec: new Set(['DZ', 'CG', 'GQ', 'GA', 'IR', 'IQ', 'KW', 'LY', 'NG', 'SA', 'AE', 'VE']),
  mercosur: new Set(['AR', 'BO', 'BR', 'PY', 'UY']),
  sco: new Set(['BY', 'CN', 'IN', 'IR', 'KZ', 'KG', 'PK', 'RU', 'TJ', 'UZ']),
};

/** Countries straddling the Equator or Prime Meridian / 180th meridian. */
const HEMISPHERE_OVERRIDES: Readonly<Partial<Record<Iso2Code, readonly HemisphereId[]>>> = {
  BR: ['northern', 'southern', 'western'],
  CO: ['northern', 'southern', 'western'],
  EC: ['northern', 'southern', 'western'],
  GA: ['northern', 'southern', 'eastern'],
  CG: ['northern', 'southern', 'eastern'],
  CD: ['northern', 'southern', 'eastern'],
  UG: ['northern', 'southern', 'eastern'],
  KE: ['northern', 'southern', 'eastern'],
  SO: ['northern', 'southern', 'eastern'],
  ID: ['northern', 'southern', 'eastern'],
  GB: ['northern', 'eastern', 'western'],
  FR: ['northern', 'eastern', 'western'],
  ES: ['northern', 'eastern', 'western'],
  DZ: ['northern', 'eastern', 'western'],
  ML: ['northern', 'eastern', 'western'],
  BF: ['northern', 'eastern', 'western'],
  GH: ['northern', 'eastern', 'western'],
  TG: ['northern', 'eastern', 'western'],
  RU: ['northern', 'eastern', 'western'],
  US: ['northern', 'eastern', 'western'],
  FJ: ['southern', 'eastern', 'western'],
  AQ: ['southern', 'eastern', 'western'],
};

type RawCountryRow = readonly [
  iso2: Iso2Code,
  iso3: string,
  numeric: string | null,
  name: string,
  continent: ContinentId,
  lat: number,
  lon: number,
  aliases?: readonly string[],
  isDisputed?: boolean,
];

const RAW_COUNTRIES: readonly RawCountryRow[] = [
  // North America
  ['US', 'USA', '840', 'United States', 'north-america', 39.8, -98.6, ['USA', 'U.S.', 'U.S.A.', 'United States of America', 'America']],
  ['CA', 'CAN', '124', 'Canada', 'north-america', 56.1, -106.3],
  ['MX', 'MEX', '484', 'Mexico', 'north-america', 23.6, -102.5],
  ['GL', 'GRL', '304', 'Greenland', 'north-america', 71.7, -42.6],
  ['CU', 'CUB', '192', 'Cuba', 'north-america', 21.5, -77.8],
  ['JM', 'JAM', '388', 'Jamaica', 'north-america', 18.1, -77.3],
  ['HT', 'HTI', '332', 'Haiti', 'north-america', 19.0, -72.3],
  ['DO', 'DOM', '214', 'Dominican Republic', 'north-america', 18.7, -70.2, ['Dominican Rep.']],
  ['PR', 'PRI', '630', 'Puerto Rico', 'north-america', 18.2, -66.6],
  ['BS', 'BHS', '044', 'Bahamas', 'north-america', 25.0, -77.4, ['The Bahamas']],
  ['TT', 'TTO', '780', 'Trinidad and Tobago', 'north-america', 10.7, -61.2],
  ['GT', 'GTM', '320', 'Guatemala', 'north-america', 15.8, -90.2],
  ['BZ', 'BLZ', '084', 'Belize', 'north-america', 17.2, -88.5],
  ['HN', 'HND', '340', 'Honduras', 'north-america', 15.2, -86.2],
  ['SV', 'SLV', '222', 'El Salvador', 'north-america', 13.8, -88.9],
  ['NI', 'NIC', '558', 'Nicaragua', 'north-america', 12.9, -85.2],
  ['CR', 'CRI', '188', 'Costa Rica', 'north-america', 9.7, -83.8],
  ['PA', 'PAN', '591', 'Panama', 'north-america', 8.5, -80.8],

  // South America
  ['BR', 'BRA', '076', 'Brazil', 'south-america', -14.2, -51.9],
  ['AR', 'ARG', '032', 'Argentina', 'south-america', -38.4, -63.6],
  ['CL', 'CHL', '152', 'Chile', 'south-america', -35.7, -71.5],
  ['CO', 'COL', '170', 'Colombia', 'south-america', 4.6, -74.3],
  ['PE', 'PER', '604', 'Peru', 'south-america', -9.2, -75.0],
  ['VE', 'VEN', '862', 'Venezuela', 'south-america', 6.4, -66.6],
  ['EC', 'ECU', '218', 'Ecuador', 'south-america', -1.8, -78.2],
  ['BO', 'BOL', '068', 'Bolivia', 'south-america', -16.3, -63.6],
  ['PY', 'PRY', '600', 'Paraguay', 'south-america', -23.4, -58.4],
  ['UY', 'URY', '858', 'Uruguay', 'south-america', -32.5, -55.8],
  ['GY', 'GUY', '328', 'Guyana', 'south-america', 4.9, -58.9],
  ['SR', 'SUR', '740', 'Suriname', 'south-america', 3.9, -56.0],
  ['FK', 'FLK', '238', 'Falkland Islands', 'south-america', -51.8, -59.5, ['Falkland Is.']],

  // Europe
  ['GB', 'GBR', '826', 'United Kingdom', 'europe', 54.4, -2.5, ['UK', 'U.K.', 'Britain', 'Great Britain']],
  ['IE', 'IRL', '372', 'Ireland', 'europe', 53.4, -8.2],
  ['FR', 'FRA', '250', 'France', 'europe', 46.2, 2.2],
  ['DE', 'DEU', '276', 'Germany', 'europe', 51.2, 10.4],
  ['ES', 'ESP', '724', 'Spain', 'europe', 40.5, -3.7],
  ['PT', 'PRT', '620', 'Portugal', 'europe', 39.4, -8.2],
  ['IT', 'ITA', '380', 'Italy', 'europe', 41.9, 12.6],
  ['CH', 'CHE', '756', 'Switzerland', 'europe', 46.8, 8.2],
  ['AT', 'AUT', '040', 'Austria', 'europe', 47.5, 14.6],
  ['BE', 'BEL', '056', 'Belgium', 'europe', 50.5, 4.5],
  ['NL', 'NLD', '528', 'Netherlands', 'europe', 52.1, 5.3, ['Holland', 'The Netherlands']],
  ['LU', 'LUX', '442', 'Luxembourg', 'europe', 49.8, 6.1],
  ['DK', 'DNK', '208', 'Denmark', 'europe', 56.3, 9.5],
  ['NO', 'NOR', '578', 'Norway', 'europe', 60.5, 8.5],
  ['SE', 'SWE', '752', 'Sweden', 'europe', 60.1, 18.6],
  ['FI', 'FIN', '246', 'Finland', 'europe', 61.9, 25.7],
  ['IS', 'ISL', '352', 'Iceland', 'europe', 65.0, -19.0],
  ['PL', 'POL', '616', 'Poland', 'europe', 51.9, 19.1],
  ['CZ', 'CZE', '203', 'Czechia', 'europe', 49.8, 15.5, ['Czech Republic']],
  ['SK', 'SVK', '703', 'Slovakia', 'europe', 48.7, 19.7],
  ['HU', 'HUN', '348', 'Hungary', 'europe', 47.2, 19.5],
  ['RO', 'ROU', '642', 'Romania', 'europe', 45.9, 25.0],
  ['BG', 'BGR', '100', 'Bulgaria', 'europe', 42.7, 25.5],
  ['GR', 'GRC', '300', 'Greece', 'europe', 39.1, 21.8],
  ['SI', 'SVN', '705', 'Slovenia', 'europe', 46.2, 15.0],
  ['HR', 'HRV', '191', 'Croatia', 'europe', 45.1, 15.2],
  ['BA', 'BIH', '070', 'Bosnia and Herzegovina', 'europe', 43.9, 17.7, ['Bosnia and Herz.', 'Bosnia']],
  ['RS', 'SRB', '688', 'Serbia', 'europe', 44.0, 21.0],
  ['ME', 'MNE', '499', 'Montenegro', 'europe', 42.7, 19.4],
  ['MK', 'MKD', '807', 'North Macedonia', 'europe', 41.6, 21.7, ['Macedonia']],
  ['AL', 'ALB', '008', 'Albania', 'europe', 41.2, 20.2],
  ['XK', 'XKX', null, 'Kosovo', 'europe', 42.6, 20.9],
  ['MD', 'MDA', '498', 'Moldova', 'europe', 47.4, 28.4],
  ['UA', 'UKR', '804', 'Ukraine', 'europe', 48.4, 31.2],
  ['BY', 'BLR', '112', 'Belarus', 'europe', 53.7, 27.9],
  ['LT', 'LTU', '440', 'Lithuania', 'europe', 55.2, 23.9],
  ['LV', 'LVA', '428', 'Latvia', 'europe', 56.9, 24.6],
  ['EE', 'EST', '233', 'Estonia', 'europe', 58.6, 25.0],
  ['RU', 'RUS', '643', 'Russia', 'europe', 61.5, 95.3, ['Russian Federation']],
  ['CY', 'CYP', '196', 'Cyprus', 'europe', 35.1, 33.4],
  ['XN', 'XNC', null, 'Northern Cyprus', 'europe', 35.25, 33.7, ['N. Cyprus'], true],
  ['MT', 'MLT', '470', 'Malta', 'europe', 35.9, 14.4],

  // Asia
  ['TR', 'TUR', '792', 'Turkey', 'asia', 39.0, 35.2, ['Türkiye', 'Turkiye']],
  ['GE', 'GEO', '268', 'Georgia', 'asia', 42.3, 43.4],
  ['AM', 'ARM', '051', 'Armenia', 'asia', 40.1, 45.0],
  ['AZ', 'AZE', '031', 'Azerbaijan', 'asia', 40.1, 47.6],
  ['IL', 'ISR', '376', 'Israel', 'asia', 31.0, 34.9],
  ['PS', 'PSE', '275', 'Palestine', 'asia', 31.9, 35.2],
  ['LB', 'LBN', '422', 'Lebanon', 'asia', 33.9, 35.9],
  ['SY', 'SYR', '760', 'Syria', 'asia', 34.8, 39.0],
  ['JO', 'JOR', '400', 'Jordan', 'asia', 30.6, 36.2],
  ['IQ', 'IRQ', '368', 'Iraq', 'asia', 33.2, 43.7],
  ['IR', 'IRN', '364', 'Iran', 'asia', 32.4, 53.7],
  ['SA', 'SAU', '682', 'Saudi Arabia', 'asia', 23.9, 45.1],
  ['YE', 'YEM', '887', 'Yemen', 'asia', 15.6, 48.5],
  ['OM', 'OMN', '512', 'Oman', 'asia', 21.5, 55.9],
  ['AE', 'ARE', '784', 'United Arab Emirates', 'asia', 23.4, 53.8, ['UAE', 'U.A.E.']],
  ['QA', 'QAT', '634', 'Qatar', 'asia', 25.4, 51.2],
  ['KW', 'KWT', '414', 'Kuwait', 'asia', 29.3, 47.5],
  ['BH', 'BHR', '048', 'Bahrain', 'asia', 26.0, 50.5],
  ['KZ', 'KAZ', '398', 'Kazakhstan', 'asia', 48.0, 66.9],
  ['UZ', 'UZB', '860', 'Uzbekistan', 'asia', 41.4, 64.6],
  ['TM', 'TKM', '795', 'Turkmenistan', 'asia', 39.0, 59.6],
  ['KG', 'KGZ', '417', 'Kyrgyzstan', 'asia', 41.2, 74.8],
  ['TJ', 'TJK', '762', 'Tajikistan', 'asia', 38.9, 71.3],
  ['AF', 'AFG', '004', 'Afghanistan', 'asia', 33.9, 67.7],
  ['PK', 'PAK', '586', 'Pakistan', 'asia', 30.4, 69.3],
  ['IN', 'IND', '356', 'India', 'asia', 20.6, 79.0],
  ['NP', 'NPL', '524', 'Nepal', 'asia', 28.4, 84.1],
  ['BT', 'BTN', '064', 'Bhutan', 'asia', 27.5, 90.4],
  ['BD', 'BGD', '050', 'Bangladesh', 'asia', 23.7, 90.4],
  ['LK', 'LKA', '144', 'Sri Lanka', 'asia', 7.9, 80.8],
  ['MM', 'MMR', '104', 'Myanmar', 'asia', 21.9, 96.0, ['Burma']],
  ['TH', 'THA', '764', 'Thailand', 'asia', 15.9, 100.9],
  ['LA', 'LAO', '418', 'Laos', 'asia', 19.9, 102.5],
  ['KH', 'KHM', '116', 'Cambodia', 'asia', 12.6, 105.0],
  ['VN', 'VNM', '704', 'Vietnam', 'asia', 14.1, 108.3, ['Viet Nam']],
  ['MY', 'MYS', '458', 'Malaysia', 'asia', 4.2, 101.9],
  ['SG', 'SGP', '702', 'Singapore', 'asia', 1.35, 103.8],
  ['BN', 'BRN', '096', 'Brunei', 'asia', 4.5, 114.7],
  ['ID', 'IDN', '360', 'Indonesia', 'asia', -0.8, 113.9],
  ['TL', 'TLS', '626', 'Timor-Leste', 'asia', -8.9, 125.7, ['East Timor']],
  ['PH', 'PHL', '608', 'Philippines', 'asia', 12.9, 121.8],
  ['CN', 'CHN', '156', 'China', 'asia', 35.9, 104.2, ['PRC']],
  ['HK', 'HKG', '344', 'Hong Kong', 'asia', 22.3, 114.2],
  ['TW', 'TWN', '158', 'Taiwan', 'asia', 23.7, 121.0],
  ['MN', 'MNG', '496', 'Mongolia', 'asia', 46.9, 103.8],
  ['KP', 'PRK', '408', 'North Korea', 'asia', 40.3, 127.5, ['DPRK']],
  ['KR', 'KOR', '410', 'South Korea', 'asia', 35.9, 127.8, ['ROK', 'Republic of Korea']],
  ['JP', 'JPN', '392', 'Japan', 'asia', 36.2, 138.3],

  // Africa
  ['MA', 'MAR', '504', 'Morocco', 'africa', 31.8, -7.1],
  ['EH', 'ESH', '732', 'Western Sahara', 'africa', 24.2, -12.9, ['W. Sahara']],
  ['DZ', 'DZA', '012', 'Algeria', 'africa', 28.0, 1.7],
  ['TN', 'TUN', '788', 'Tunisia', 'africa', 33.9, 9.5],
  ['LY', 'LBY', '434', 'Libya', 'africa', 26.3, 17.2],
  ['EG', 'EGY', '818', 'Egypt', 'africa', 26.8, 30.8],
  ['MR', 'MRT', '478', 'Mauritania', 'africa', 21.0, -10.9],
  ['ML', 'MLI', '466', 'Mali', 'africa', 17.6, -4.0],
  ['NE', 'NER', '562', 'Niger', 'africa', 17.6, 8.1],
  ['TD', 'TCD', '148', 'Chad', 'africa', 15.5, 18.7],
  ['SD', 'SDN', '729', 'Sudan', 'africa', 12.9, 30.2],
  ['SS', 'SSD', '728', 'South Sudan', 'africa', 6.9, 31.3, ['S. Sudan']],
  ['ER', 'ERI', '232', 'Eritrea', 'africa', 15.2, 39.8],
  ['DJ', 'DJI', '262', 'Djibouti', 'africa', 11.8, 42.6],
  ['ET', 'ETH', '231', 'Ethiopia', 'africa', 9.1, 40.5],
  ['SO', 'SOM', '706', 'Somalia', 'africa', 5.2, 46.2],
  ['XS', 'XSO', null, 'Somaliland', 'africa', 9.6, 46.0, undefined, true],
  ['SN', 'SEN', '686', 'Senegal', 'africa', 14.5, -14.5],
  ['GM', 'GMB', '270', 'Gambia', 'africa', 13.4, -15.3, ['The Gambia']],
  ['GW', 'GNB', '624', 'Guinea-Bissau', 'africa', 11.8, -15.2],
  ['GN', 'GIN', '324', 'Guinea', 'africa', 9.9, -9.7],
  ['SL', 'SLE', '694', 'Sierra Leone', 'africa', 8.5, -11.8],
  ['LR', 'LBR', '430', 'Liberia', 'africa', 6.4, -9.4],
  ['CI', 'CIV', '384', "Côte d'Ivoire", 'africa', 7.5, -5.5, ['Ivory Coast', "Cote d'Ivoire"]],
  ['BF', 'BFA', '854', 'Burkina Faso', 'africa', 12.2, -1.6],
  ['GH', 'GHA', '288', 'Ghana', 'africa', 7.9, -1.0],
  ['TG', 'TGO', '768', 'Togo', 'africa', 8.6, 0.8],
  ['BJ', 'BEN', '204', 'Benin', 'africa', 9.3, 2.3],
  ['NG', 'NGA', '566', 'Nigeria', 'africa', 9.1, 8.7],
  ['CM', 'CMR', '120', 'Cameroon', 'africa', 7.4, 12.4],
  ['CF', 'CAF', '140', 'Central African Republic', 'africa', 6.6, 20.9, ['Central African Rep.']],
  ['GQ', 'GNQ', '226', 'Equatorial Guinea', 'africa', 1.7, 10.3, ['Eq. Guinea']],
  ['GA', 'GAB', '266', 'Gabon', 'africa', -0.8, 11.6],
  ['CG', 'COG', '178', 'Republic of the Congo', 'africa', -0.2, 15.8, ['Congo']],
  ['CD', 'COD', '180', 'DR Congo', 'africa', -4.0, 21.8, ['Dem. Rep. Congo', 'Democratic Republic of the Congo']],
  ['UG', 'UGA', '800', 'Uganda', 'africa', 1.4, 32.3],
  ['KE', 'KEN', '404', 'Kenya', 'africa', -0.02, 37.9],
  ['RW', 'RWA', '646', 'Rwanda', 'africa', -1.9, 29.9],
  ['BI', 'BDI', '108', 'Burundi', 'africa', -3.4, 29.9],
  ['TZ', 'TZA', '834', 'Tanzania', 'africa', -6.4, 34.9],
  ['AO', 'AGO', '024', 'Angola', 'africa', -11.2, 17.9],
  ['ZM', 'ZMB', '894', 'Zambia', 'africa', -13.1, 27.8],
  ['MW', 'MWI', '454', 'Malawi', 'africa', -13.3, 34.3],
  ['MZ', 'MOZ', '508', 'Mozambique', 'africa', -18.7, 35.5],
  ['ZW', 'ZWE', '716', 'Zimbabwe', 'africa', -19.0, 29.2],
  ['BW', 'BWA', '072', 'Botswana', 'africa', -22.3, 24.7],
  ['NA', 'NAM', '516', 'Namibia', 'africa', -22.9, 18.5],
  ['ZA', 'ZAF', '710', 'South Africa', 'africa', -30.6, 22.9],
  ['LS', 'LSO', '426', 'Lesotho', 'africa', -29.6, 28.2],
  ['SZ', 'SWZ', '748', 'Eswatini', 'africa', -26.5, 31.5, ['eSwatini', 'Swaziland']],
  ['MG', 'MDG', '450', 'Madagascar', 'africa', -18.8, 46.9],

  // Oceania
  ['AU', 'AUS', '036', 'Australia', 'oceania', -25.3, 133.8],
  ['NZ', 'NZL', '554', 'New Zealand', 'oceania', -40.9, 174.9],
  ['PG', 'PNG', '598', 'Papua New Guinea', 'oceania', -6.3, 143.9],
  ['FJ', 'FJI', '242', 'Fiji', 'oceania', -17.7, 178.0],
  ['SB', 'SLB', '090', 'Solomon Islands', 'oceania', -9.6, 160.2, ['Solomon Is.']],
  ['VU', 'VUT', '548', 'Vanuatu', 'oceania', -15.4, 166.9],
  ['NC', 'NCL', '540', 'New Caledonia', 'oceania', -20.9, 165.6],

  // Antarctica & Southern Territories
  ['AQ', 'ATA', '010', 'Antarctica', 'antarctica', -78.0, 0.0],
  ['TF', 'ATF', '260', 'French Southern Territories', 'antarctica', -49.3, 69.3, ['Fr. S. Antarctic Lands']],
];

function computeHemispheres(iso2: Iso2Code, lat: number, lon: number): readonly HemisphereId[] {
  const override = HEMISPHERE_OVERRIDES[iso2];
  if (override) return override;
  const ns: HemisphereId = lat >= 0 ? 'northern' : 'southern';
  const ew: HemisphereId = lon >= 0 ? 'eastern' : 'western';
  return [ns, ew];
}

function computeBlocs(iso2: Iso2Code): readonly PoliticalBlocId[] {
  const out: PoliticalBlocId[] = [];
  for (const [bloc, members] of Object.entries(BLOC_MEMBERS) as [
    PoliticalBlocId,
    ReadonlySet<Iso2Code>,
  ][]) {
    if (members.has(iso2)) out.push(bloc);
  }
  return out;
}

export const COUNTRY_CATALOG: readonly CountryMeta[] = RAW_COUNTRIES.map(
  ([iso2, iso3, numeric, name, continent, lat, lon, aliases, isDisputed]) => ({
    iso2,
    iso3,
    numeric,
    name,
    aliases: aliases ?? [],
    continent,
    hemispheres: computeHemispheres(iso2, lat, lon),
    blocs: computeBlocs(iso2),
    centroid: [lat, lon] as const,
    ...(isDisputed ? { isDisputed: true } : {}),
  }),
);

export const COUNTRY_BY_ISO2: ReadonlyMap<Iso2Code, CountryMeta> = new Map(
  COUNTRY_CATALOG.map((c) => [c.iso2, c]),
);

export const COUNTRY_NUMERIC_TO_ISO2: ReadonlyMap<string, Iso2Code> = new Map(
  COUNTRY_CATALOG.filter((c): c is CountryMeta & { numeric: string } => c.numeric !== null).map(
    (c) => [c.numeric, c.iso2],
  ),
);
