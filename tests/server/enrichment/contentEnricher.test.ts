import { describe, expect, it, vi, afterEach } from 'vitest';
import { createHash } from 'node:crypto';
import {
  createHttpContentEnricher,
  extractArticleEnrichment,
} from '../../../src/server/enrichment/contentEnricher';
import type { RawCandidate } from '../../../src/shared/types';

function candidate(overrides: Partial<RawCandidate> = {}): RawCandidate {
  return {
    sourceType: 'search',
    platform: 'search_rss',
    url: 'https://collector.example.com/story',
    title: 'Collector title',
    content: 'Collector summary',
    publishedAt: '2026-05-06T10:00:00.000Z',
    collectedAt: '2026-05-06T10:05:00.000Z',
    score: 0.7,
    rawJson: { collector: 'test' },
    ...overrides,
  };
}

describe('content enricher', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('extracts JSON-LD preferred metadata, canonical URL and readable article text', () => {
    const html = `<!doctype html>
      <html lang="zh-CN">
        <head>
          <link rel="canonical" href="/canonical/story">
          <meta property="og:title" content="Open Graph title">
          <meta property="og:site_name" content="Open Graph Site">
          <meta property="og:image" content="/og-image.jpg">
          <meta property="article:published_time" content="2026-05-06T09:00:00+08:00">
          <script type="application/ld+json">
            {
              "@context": "https://schema.org",
              "@graph": [
                {
                  "@type": "Organization",
                  "name": "Ignored Organization"
                },
                {
                  "@type": "NewsArticle",
                  "headline": "JSON-LD headline",
                  "datePublished": "2026-05-06T08:30:00+08:00",
                  "author": [{ "name": "JSON Author" }],
                  "publisher": { "name": "JSON Publisher" },
                  "inLanguage": "en",
                  "image": { "url": "/json-image.jpg" }
                }
              ]
            }
          </script>
        </head>
        <body>
          <article>
            <h1>Visible headline</h1>
            <p>First paragraph from the article body.</p>
            <p>Second paragraph from the article body.</p>
          </article>
        </body>
      </html>`;

    const enrichment = extractArticleEnrichment(html, 'https://news.example.com/path/page');
    const fullText = [
      'Visible headline',
      'First paragraph from the article body.',
      'Second paragraph from the article body.',
    ].join('\n\n');

    expect(enrichment).toMatchObject({
      canonicalUrl: 'https://news.example.com/canonical/story',
      resolvedUrl: 'https://news.example.com/path/page',
      extractedTitle: 'JSON-LD headline',
      author: 'JSON Author',
      siteName: 'JSON Publisher',
      language: 'en',
      imageUrl: 'https://news.example.com/json-image.jpg',
      publishedAt: '2026-05-06T00:30:00.000Z',
      publishedAtSource: 'json-ld.datePublished',
      status: 'success',
      fullText,
      contentFingerprint: createHash('sha256')
        .update(`JSON-LD headline\n${fullText}`)
        .digest('hex'),
    });
    expect(enrichment.excerpt).toBe('Visible headline First paragraph from the article body. Second paragraph from the article body.');
    expect(enrichment.metadataJson).toMatchObject({
      jsonLd: {
        headline: 'JSON-LD headline',
        datePublished: '2026-05-06T08:30:00+08:00',
      },
      openGraph: {
        title: 'Open Graph title',
      },
    });
  });

  it('returns fetch_timeout when the request aborts on timeout', async () => {
    vi.useFakeTimers();
    const fetchImpl = vi.fn(
      (_url: string | URL | Request, init?: RequestInit) =>
        new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener('abort', () => {
            reject(new DOMException('Aborted', 'AbortError'));
          });
        }),
    );
    const enricher = createHttpContentEnricher({ fetchImpl, timeoutMs: 10 });

    const resultPromise = enricher.enrich(candidate());
    await vi.advanceTimersByTimeAsync(10);

    await expect(resultPromise).resolves.toMatchObject({
      enrichment: {
        status: 'fetch_timeout',
      },
    });
  });

  it('blocks unsafe URLs without calling fetch', async () => {
    const fetchImpl = vi.fn<typeof fetch>();
    const enricher = createHttpContentEnricher({ fetchImpl });

    await expect(
      enricher.enrich(candidate({ url: 'file:///etc/passwd' })),
    ).resolves.toMatchObject({
      enrichment: {
        status: 'blocked',
      },
    });
    expect(fetchImpl).not.toHaveBeenCalled();
  });
});
