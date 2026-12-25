// @vitest-environment node
import { describe, expect, it } from 'vitest';

import { extractCountryFromText, normalizeIso2 } from './country-match';

describe('cyber-threats country-match', () => {
  it('validates ISO2 codes and normalizes UK -> GB', () => {
    expect(normalizeIso2('de')).toBe('DE');
    expect(normalizeIso2('UK')).toBe('GB');
    expect(normalizeIso2('XX')).toBeNull();
    expect(normalizeIso2('')).toBeNull();
  });

  it('matches countries, demonyms, and national CERT agencies accurately', () => {
    expect(extractCountryFromText('CERT-UA warns of new Sandworm campaign')).toBe('UA');
    expect(extractCountryFromText('Major German logistics firm hit by ransomware')).toBe('DE');
    expect(extractCountryFromText('South Korean semiconductor supplier reports breach')).toBe('KR');
    expect(extractCountryFromText('ANSSI publishes advisory on router zero-day')).toBe('FR');
    expect(extractCountryFromText('UK NCSC reports rise in municipal extortion')).toBe('GB');
  });

  it('avoids false-positive traps for lowercase us, lowercase turkey, US state Georgia, and person Jordan', () => {
    expect(extractCountryFromText('New malware targets us all during holiday season')).toBeNull();
    expect(extractCountryFromText('Ransomware gang ruins holiday turkey dinner plans')).toBeNull();
    expect(extractCountryFromText('Turkish telecom provider mitigates DDoS wave')).toBe('TR');
    expect(extractCountryFromText('Atlanta, Georgia hospital restores systems after outage')).toBeNull();
    expect(extractCountryFromText('Tbilisi confirms cyberattack on Georgia government portal')).toBe('GE');
    expect(extractCountryFromText('Researcher Michael Jordan discloses browser bug')).toBeNull();
  });
});
