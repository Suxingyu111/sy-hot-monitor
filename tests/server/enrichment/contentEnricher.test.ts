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

  it('falls back to the first actual JSON-LD graph record when no article record exists', () => {
    const html = `<!doctype html>
      <html>
        <head>
          <script type="application/ld+json">
            {
              "@context": "https://schema.org",
              "@graph": [
                {
                  "@type": "WebPage",
                  "headline": "Graph fallback title",
                  "datePublished": "2026-05-06T12:15:00+08:00",
                  "author": { "name": "Graph Author" },
                  "publisher": { "name": "Graph Publisher" },
                  "inLanguage": "zh-CN",
                  "image": "/graph.jpg"
                },
                {
                  "@type": "Organization",
                  "name": "Second graph record"
                }
              ]
            }
          </script>
        </head>
        <body>
          <article>
            <p>Body text from graph fallback story.</p>
          </article>
        </body>
      </html>`;

    const enrichment = extractArticleEnrichment(html, 'https://news.example.com/story');

    expect(enrichment).toMatchObject({
      extractedTitle: 'Graph fallback title',
      author: 'Graph Author',
      siteName: 'Graph Publisher',
      language: 'zh-CN',
      imageUrl: 'https://news.example.com/graph.jpg',
      publishedAt: '2026-05-06T04:15:00.000Z',
      publishedAtSource: 'json-ld.datePublished',
      status: 'success',
    });
    expect(enrichment.metadataJson).toMatchObject({
      jsonLd: {
        type: 'WebPage',
        headline: 'Graph fallback title',
      },
    });
  });

  it('extracts Open Graph, canonical and normalized meta published time without JSON-LD', () => {
    const html = `<!doctype html>
      <html lang="en-US">
        <head>
          <link rel="canonical" href="../canonical/og-story">
          <meta property="og:title" content="OG fallback title">
          <meta property="og:site_name" content="OG Publisher">
          <meta property="og:image" content="/images/og-story.png">
          <meta name="date" content="2026-05-06T14:00:00+08:00">
        </head>
        <body>
          <main>
            <p>Open Graph fallback article body.</p>
          </main>
        </body>
      </html>`;

    const enrichment = extractArticleEnrichment(
      html,
      'https://news.example.com/posts/source/story',
    );

    expect(enrichment).toMatchObject({
      canonicalUrl: 'https://news.example.com/posts/canonical/og-story',
      extractedTitle: 'OG fallback title',
      siteName: 'OG Publisher',
      language: 'en-US',
      imageUrl: 'https://news.example.com/images/og-story.png',
      publishedAt: '2026-05-06T06:00:00.000Z',
      publishedAtSource: 'meta.published_time',
      status: 'success',
    });
  });

  it('updates the returned candidate after a successful HTTP enrichment', async () => {
    const fetchImpl = vi.fn(async () =>
      new Response(
        `<!doctype html>
        <html>
          <head>
            <link rel="canonical" href="https://publisher.example.com/story">
            <meta name="author" content="Publisher Author">
            <meta property="og:site_name" content="Publisher Site">
            <meta property="article:published_time" content="2026-05-06T08:20:00Z">
          </head>
          <body>
            <article>
              <h1>Publisher title</h1>
              <p>Publisher paragraph one.</p>
              <p>Publisher paragraph two.</p>
            </article>
          </body>
        </html>`,
        {
          headers: { 'content-type': 'text/html' },
        },
      ),
    );
    const enricher = createHttpContentEnricher({ fetchImpl });

    const result = await enricher.enrich(
      candidate({
        rawJson: {
          collector: 'test',
          enrichment: {
            previous: 'keep',
            author: 'old',
          },
        },
      }),
    );

    expect(result.candidate).toMatchObject({
      title: 'Publisher title',
      content: [
        'Publisher title',
        'Publisher paragraph one.',
        'Publisher paragraph two.',
      ].join('\n\n'),
      publishedAt: '2026-05-06T08:20:00.000Z',
      rawJson: {
        collector: 'test',
        enrichment: {
          previous: 'keep',
          canonicalUrl: 'https://publisher.example.com/story',
          author: 'Publisher Author',
          siteName: 'Publisher Site',
          status: 'success',
        },
      },
    });
    expect(result.enrichment.publishedAtSource).toBe('meta.published_time');
  });

  it('returns fetch_timeout when reading the response body does not finish before timeout', async () => {
    const fetchImpl = vi.fn(async () => ({
      ok: true,
      status: 200,
      url: 'https://publisher.example.com/slow',
      text: () => new Promise<string>(() => undefined),
    } as Response));
    const enricher = createHttpContentEnricher({ fetchImpl, timeoutMs: 1 });

    const resultPromise = enricher.enrich(candidate());
    const status = await Promise.race([
      resultPromise.then((result) => result.enrichment.status),
      new Promise((resolve) => {
        setTimeout(() => resolve('still_pending'), 25);
      }),
    ]);

    expect(status).toBe('fetch_timeout');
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

  it('returns blocked for HTTP 401 and 403 responses', async () => {
    for (const status of [401, 403]) {
      const fetchImpl = vi.fn(async () => new Response('', { status }));
      const enricher = createHttpContentEnricher({ fetchImpl });

      await expect(enricher.enrich(candidate())).resolves.toMatchObject({
        enrichment: {
          status: 'blocked',
          errorMessage: `HTTP ${status}`,
        },
      });
    }
  });

  it('returns fetch_failed for HTTP 500 responses', async () => {
    const fetchImpl = vi.fn(async () => new Response('', { status: 500 }));
    const enricher = createHttpContentEnricher({ fetchImpl });

    await expect(enricher.enrich(candidate())).resolves.toMatchObject({
      enrichment: {
        status: 'fetch_failed',
        errorMessage: 'HTTP 500',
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
