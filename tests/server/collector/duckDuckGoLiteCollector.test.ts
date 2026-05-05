import { describe, expect, it, vi } from 'vitest';
import { createDuckDuckGoLiteCollector } from '../../../src/server/collector/duckDuckGoLiteCollector';
import type { SourceConfig } from '../../../src/shared/types';

function source(overrides: Partial<SourceConfig> = {}): SourceConfig {
  return {
    id: 'source_ddg',
    name: 'DuckDuckGo Lite',
    type: 'search',
    platform: 'duckduckgo_lite',
    url: 'https://lite.duckduckgo.com/lite/',
    authorityLevel: 'community',
    scanIntervalMinutes: 120,
    configJson: {},
    cursorJson: {},
    errorCount: 0,
    lastErrorMessage: '',
    enabled: true,
    createdAt: '2026-05-04T00:00:00.000Z',
    updatedAt: '2026-05-04T00:00:00.000Z',
    ...overrides,
  };
}

describe('DuckDuckGo Lite collector', () => {
  it('parses lite HTML results and decodes result redirect URLs', async () => {
    const fetchText = vi.fn().mockResolvedValue(`
      <html>
        <body>
          <a rel="nofollow" class="result-link" href="/l/?uddg=https%3A%2F%2Fexample.com%2Fcodex">OpenAI <b>Codex</b> update</a>
          <td class="result-snippet">2026-05-04 Useful search snippet.</td>
        </body>
      </html>`);
    const collector = createDuckDuckGoLiteCollector({ fetchText });

    const result = await collector.collect({
      source: source({ configJson: { queryTemplates: ['"{keyword}" update'], maxResults: 5 } }),
      keyword: {
        id: 'keyword_codex',
        value: 'OpenAI Codex',
        matchMode: 'semantic',
        enabled: true,
        createdAt: '',
        updatedAt: '',
      },
      now: new Date('2026-05-04T01:00:00.000Z'),
      recentHours: 24,
    });

    expect(fetchText).toHaveBeenCalledWith(
      'https://lite.duckduckgo.com/lite/?q=%22OpenAI%20Codex%22%20update',
    );
    expect(result.items).toHaveLength(1);
    expect(result.items[0]).toMatchObject({
      platform: 'duckduckgo_lite',
      title: 'OpenAI Codex update',
      url: 'https://example.com/codex',
      content: 'Useful search snippet.',
      publishedAt: '2026-05-04T23:59:59.999Z',
      rawJson: {
        provider: 'duckduckgo_lite',
        keywordValue: 'OpenAI Codex',
      },
    });
  });

  it('skips sponsored lite rows and their more-info links', async () => {
    const fetchText = vi.fn().mockResolvedValue(`
      <html>
        <body>
          <table>
            <tr class="result-sponsored">
              <td>
                <a rel="nofollow" class="result-link" href="/l/?uddg=https%3A%2F%2Fads.example.com">OpenAI ad</a>
                (Sponsored link - <a rel="nofollow" class="result-link" href="https://duckduckgo.com/help">more info</a>)
              </td>
            </tr>
            <tr class="result-sponsored"><td class="result-snippet">Sponsored snippet.</td></tr>
            <tr>
              <td>
                <a rel="nofollow" class="result-link" href="/l/?uddg=https%3A%2F%2Fexample.com%2Fcodex">OpenAI Codex article</a>
              </td>
            </tr>
            <tr><td class="result-snippet">2026-05-04 Organic Codex snippet.</td></tr>
          </table>
        </body>
      </html>`);
    const collector = createDuckDuckGoLiteCollector({ fetchText });

    const result = await collector.collect({
      source: source(),
      keyword: {
        id: 'keyword_codex',
        value: 'OpenAI Codex',
        matchMode: 'semantic',
        enabled: true,
        createdAt: '',
        updatedAt: '',
      },
      now: new Date('2026-05-04T01:00:00.000Z'),
      recentHours: 24,
    });

    expect(result.items).toHaveLength(1);
    expect(result.items[0]).toMatchObject({
      title: 'OpenAI Codex article',
      url: 'https://example.com/codex',
      content: 'Organic Codex snippet.',
    });
  });

  it('drops lite results without a fresh publish date', async () => {
    const fetchText = vi.fn().mockResolvedValue(`
      <html>
        <body>
          <a rel="nofollow" class="result-link" href="/l/?uddg=https%3A%2F%2Fexample.com%2Fold">OpenAI Codex old article</a>
          <td class="result-snippet">2026-05-01 Old Codex snippet.</td>
          <a rel="nofollow" class="result-link" href="/l/?uddg=https%3A%2F%2Fexample.com%2Funknown">OpenAI Codex unknown date</a>
          <td class="result-snippet">No date snippet.</td>
          <a rel="nofollow" class="result-link" href="/l/?uddg=https%3A%2F%2Fexample.com%2Ffresh">OpenAI Codex fresh article</a>
          <td class="result-snippet">2026-05-04 Fresh Codex snippet.</td>
        </body>
      </html>`);
    const collector = createDuckDuckGoLiteCollector({ fetchText });

    const result = await collector.collect({
      source: source(),
      keyword: {
        id: 'keyword_codex',
        value: 'OpenAI Codex',
        matchMode: 'semantic',
        enabled: true,
        createdAt: '',
        updatedAt: '',
      },
      now: new Date('2026-05-04T01:00:00.000Z'),
      recentHours: 24,
    });

    expect(result.items).toHaveLength(1);
    expect(result.items[0]?.url).toBe('https://example.com/fresh');
  });
});
