import { describe, expect, it, vi } from 'vitest';
import {
  createHttpArticleContentFetcher,
  extractReadableText,
} from '../../../src/server/notifications/articleContentFetcher';

describe('article content fetcher', () => {
  it('extracts readable article text and removes page chrome', () => {
    const html = `<!doctype html>
      <html>
        <body>
          <nav>Navigation should not appear</nav>
          <script>alert("x")</script>
          <article>
            <h1>OpenAI launches a new model</h1>
            <p>First paragraph with the key announcement.</p>
            <p>Second paragraph with implementation details.</p>
          </article>
          <footer>Footer should not appear</footer>
        </body>
      </html>`;

    expect(extractReadableText(html)).toBe(
      [
        'OpenAI launches a new model',
        'First paragraph with the key announcement.',
        'Second paragraph with implementation details.',
      ].join('\n\n'),
    );
  });

  it('uses structured articleBody when visible page chrome is longer than the article', () => {
    const html = `<!doctype html>
      <html>
        <head>
          <script type="application/ld+json">
            {
              "@context": "https://schema.org",
              "@type": "NewsArticle",
              "headline": "OpenAI leadership story",
              "articleBody": "First full article paragraph.\\n\\nSecond full article paragraph.\\n\\nThird full article paragraph."
            }
          </script>
        </head>
        <body>
          <main>
            <p>Navigation and recommendation text that should not win.</p>
            <p>${'Related story link. '.repeat(80)}</p>
          </main>
        </body>
      </html>`;

    expect(extractReadableText(html)).toBe(
      [
        'OpenAI leadership story',
        'First full article paragraph.',
        'Second full article paragraph.',
        'Third full article paragraph.',
      ].join('\n\n'),
    );
  });

  it('follows canonical article pages and returns the longer readable text', async () => {
    const fetchImpl = vi.fn(async (url: string | URL | Request) => {
      const requestUrl = String(url);

      if (requestUrl === 'https://news.google.com/rss/articles/wrapper') {
        return new Response(
          `<!doctype html>
          <html>
            <head>
              <link rel="canonical" href="https://publisher.example.com/full-story">
            </head>
            <body>
              <p>Short wrapper snippet.</p>
            </body>
          </html>`,
          { headers: { 'content-type': 'text/html' } },
        );
      }

      return new Response(
        `<!doctype html>
        <html>
          <body>
            <article>
              <h1>Full story</h1>
              <p>Paragraph one from the publisher article.</p>
              <p>Paragraph two from the publisher article.</p>
              <p>Paragraph three from the publisher article.</p>
            </article>
          </body>
        </html>`,
        { headers: { 'content-type': 'text/html' } },
      );
    });
    const fetcher = createHttpArticleContentFetcher({ fetchImpl });

    await expect(
      fetcher.fetch('https://news.google.com/rss/articles/wrapper'),
    ).resolves.toBe(
      [
        'Full story',
        'Paragraph one from the publisher article.',
        'Paragraph two from the publisher article.',
        'Paragraph three from the publisher article.',
      ].join('\n\n'),
    );
    expect(fetchImpl).toHaveBeenCalledTimes(2);
  });
});
