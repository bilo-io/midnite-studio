// @vitest-environment node
import { describe, expect, it } from 'vitest';

import { parseGdeltDoc, parseRansomwareLive, parseRssOrAtom } from './parsers';

describe('cyber-threats parsers', () => {
  it('parses Ransomware.live v2 JSON and isolates malformed rows cleanly', () => {
    const payload = JSON.stringify([
      {
        post_title: 'Acme Med GmbH',
        group_name: 'LockBit',
        country: 'DE',
        discovered: '2026-12-20 11:20:00',
        activity: 'Healthcare',
        post_url: 'https://www.ransomware.live/id/acme',
      },
      {
        post_title: 'Bad URL Victim',
        group_name: 'Akira',
        country: 'UK',
        discovered: '2026-12-19',
        post_url: 'javascript:alert(1)',
      },
      { post_title: 'No Country', group_name: 'Foo', country: '' },
      null,
      42,
    ]);

    const items = parseRansomwareLive(payload);
    expect(items).toHaveLength(2);
    expect(items[0]).toMatchObject({
      countryIso2: 'DE',
      date: '2026-12-20',
      category: 'ransomware',
      threatGroup: 'LockBit',
      sector: 'Healthcare',
      url: 'https://www.ransomware.live/id/acme',
    });
    expect(items[1]).toMatchObject({
      countryIso2: 'GB',
      date: '2026-12-19',
      threatGroup: 'Akira',
    });
    expect(items[1]?.url).toBeUndefined();
  });

  it('parses GDELT 2.0 DOC strictly from headline/summary and NEVER falls back to sourcecountry', () => {
    const payload = JSON.stringify({
      articles: [
        {
          title: 'Japanese automotive supplier confirms ransomware attack',
          url: 'https://example.com/jp-ransomware',
          seendate: '20261221T090000Z',
          sourcecountry: 'United States',
        },
        {
          title: 'Global cloud outage sparks resilience debate',
          url: 'https://example.com/no-country',
          seendate: '20261221T100000Z',
          sourcecountry: 'United States',
        },
      ],
    });

    const items = parseGdeltDoc(payload);
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({
      countryIso2: 'JP',
      date: '2026-12-21',
      category: 'ransomware',
      sourceId: 'gdelt',
    });
  });

  it('parses RSS 2.0 and Atom XML feeds with CDATA, XSS sanitization, and country attribution', () => {
    const rss = `<?xml version="1.0" encoding="UTF-8"?>
      <rss version="2.0"><channel>
        <item>
          <title><![CDATA[<b>Brazilian</b> bank discloses major data breach]]></title>
          <link>https://therecord.media/br-bank</link>
          <pubDate>Mon, 21 Dec 2026 14:00:00 GMT</pubDate>
          <description><![CDATA[<script>evil()</script>Customer records exposed in Sao Paulo.]]></description>
        </item>
      </channel></rss>`;

    const rssItems = parseRssOrAtom(rss, 'the-record', 'The Record');
    expect(rssItems).toHaveLength(1);
    expect(rssItems[0]).toMatchObject({
      title: 'Brazilian bank discloses major data breach',
      summary: 'Customer records exposed in Sao Paulo.',
      countryIso2: 'BR',
      date: '2026-12-21',
      category: 'breach',
      url: 'https://therecord.media/br-bank',
    });

    const atom = `<?xml version="1.0" encoding="UTF-8"?>
      <feed xmlns="http://www.w3.org/2005/Atom">
        <entry>
          <title>APT28 targets Polish energy grid</title>
          <link rel="replies" href="https://thehackernews.com/comments/pl-apt" />
          <link href="https://thehackernews.com/2026/12/pl-apt.html" rel="alternate" />
          <published>2026-12-22T08:00:00Z</published>
          <summary>Nation-state espionage campaign detected.</summary>
        </entry>
      </feed>`;

    const atomItems = parseRssOrAtom(atom, 'hacker-news', 'The Hacker News');
    expect(atomItems).toHaveLength(1);
    expect(atomItems[0]).toMatchObject({
      countryIso2: 'PL',
      date: '2026-12-22',
      category: 'apt',
      url: 'https://thehackernews.com/2026/12/pl-apt.html',
    });
  });
});
