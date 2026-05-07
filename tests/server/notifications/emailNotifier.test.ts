import { describe, expect, it, vi } from 'vitest';
import {
  createEmailNotifier,
  renderEventEmail,
} from '../../../src/server/notifications/emailNotifier';
import {
  createDatabase,
  migrateDatabase,
} from '../../../src/server/storage/database';
import {
  createEventsRepository,
  type CreateEventInput,
} from '../../../src/server/storage/eventsRepository';
import { createNotificationsRepository } from '../../../src/server/storage/notificationsRepository';
import { createRawItemEnrichmentsRepository } from '../../../src/server/storage/rawItemEnrichmentsRepository';
import { createRawItemsRepository } from '../../../src/server/storage/rawItemsRepository';

function createEventInput(
  overrides: Partial<CreateEventInput> = {},
): CreateEventInput {
  return {
    topicId: undefined,
    title: 'OpenAI 发布新模型',
    summary: '官方来源确认。',
    eventType: 'model_release',
    confidence: 'high',
    heatScore: 95,
    spoofRisk: 'low',
    notificationLevel: 'immediate',
    status: 'active',
    evidence: [
      {
        rawItemId: undefined,
        url: 'https://openai.com/news/model',
        title: 'OpenAI News',
        reason: '官方来源',
      },
    ],
    analysisJson: { shouldNotify: true },
    ...overrides,
  };
}

describe('email notifier', () => {
  it('sends immediate events and records notification status', async () => {
    const db = createDatabase(':memory:');
    migrateDatabase(db);

    try {
      const event = createEventsRepository(db).createEvent(createEventInput());
      const sendMail = vi.fn().mockResolvedValue({ messageId: 'msg_1' });

      const notifier = createEmailNotifier({
        db,
        transporter: { sendMail },
        mailFrom: 'AI Hot Monitor <sender@example.com>',
        mailTo: 'reader@example.com',
        appBaseUrl: 'http://localhost:5173',
      });

      const count = await notifier.notifyImmediateEvents();

      expect(count).toBe(1);
      expect(sendMail).toHaveBeenCalledWith(
        expect.objectContaining({
          to: 'reader@example.com',
          subject: expect.stringContaining('OpenAI 发布新模型'),
        }),
      );
      expect(createNotificationsRepository(db).list(10)[0]).toMatchObject({
        eventId: event.id,
        channel: 'email',
        recipient: 'reader@example.com',
        status: 'sent',
      });
      expect(event.notificationLevel).toBe('immediate');
    } finally {
      db.close();
    }
  });

  it('does not send an event again after a sent notification exists', async () => {
    const db = createDatabase(':memory:');
    migrateDatabase(db);

    try {
      const event = createEventsRepository(db).createEvent(createEventInput());
      const sendMail = vi.fn().mockResolvedValue({ messageId: 'msg_1' });
      const notifier = createEmailNotifier({
        db,
        transporter: { sendMail },
        mailFrom: 'AI Hot Monitor <sender@example.com>',
        mailTo: 'reader@example.com',
        appBaseUrl: 'http://localhost:5173',
      });

      await expect(notifier.notifyImmediateEvents()).resolves.toBe(1);
      await expect(notifier.notifyImmediateEvents()).resolves.toBe(0);

      expect(sendMail).toHaveBeenCalledTimes(1);
      expect(
        createNotificationsRepository(db)
          .list(10)
          .filter((notification) => notification.eventId === event.id),
      ).toHaveLength(1);
    } finally {
      db.close();
    }
  });

  it('sends a styled enhanced email with translated full source content', async () => {
    const db = createDatabase(':memory:');
    migrateDatabase(db);

    try {
      const [rawItem] = createRawItemsRepository(db).saveMany([
        {
          sourceType: 'official',
          platform: 'rss',
          authorityLevel: 'official',
          url: 'https://openai.com/news/model',
          title: 'OpenAI launches a new model',
          content:
            'OpenAI launched a new model today.\n\nIt improves coding workflows and agent reliability.',
          publishedAt: '2026-05-05T02:00:00.000Z',
          collectedAt: '2026-05-05T02:05:00.000Z',
          score: 0.98,
          rawJson: { keywordValue: 'OpenAI' },
        },
      ]);
      const event = createEventsRepository(db).createEvent(
        createEventInput({
          title: 'OpenAI launches a new model',
          evidence: [
            {
              rawItemId: rawItem?.id,
              url: 'https://openai.com/news/model',
              title: 'OpenAI launches a new model',
              reason: '官方 RSS 命中',
            },
          ],
        }),
      );
      const sendMail = vi.fn().mockResolvedValue({ messageId: 'msg_1' });
      const translate = vi.fn().mockResolvedValue({
        title: 'OpenAI 发布新模型',
        content:
          'OpenAI 今天发布了一款新模型。\n\n它改进了编程工作流和 Agent 可靠性。',
        model: 'test-translator',
      });

      const notifier = createEmailNotifier({
        db,
        transporter: { sendMail },
        mailFrom: 'AI Hot Monitor <sender@example.com>',
        mailTo: 'reader@example.com',
        appBaseUrl: 'http://localhost:5173',
        translator: { translate },
      });

      await expect(notifier.notifyImmediateEvents()).resolves.toBe(1);

      expect(translate).toHaveBeenCalledWith(
        expect.objectContaining({
          rawItemId: rawItem?.id,
          title: 'OpenAI launches a new model',
          content:
            'OpenAI launched a new model today.\n\nIt improves coding workflows and agent reliability.',
        }),
      );
      expect(sendMail).toHaveBeenCalledWith(
        expect.objectContaining({
          subject: expect.stringContaining('OpenAI 发布新模型'),
          html: expect.stringContaining('AI 情报简报'),
          text: expect.stringContaining('OpenAI 今天发布了一款新模型。'),
        }),
      );
      const message = sendMail.mock.calls[0]?.[0] as Record<string, unknown>;
      expect(message.html).toContain('30 秒速读');
      expect(message.html).toContain('中文全文');
      expect(message.html).toContain('OpenAI 今天发布了一款新模型。');
      expect(message.html).toContain('它改进了编程工作流和 Agent 可靠性。');
      expect(message.html).toContain('官方');
      expect(message.html).toContain('打开原文');
      expect(message.html).not.toContain('查看事件详情');
    } finally {
      db.close();
    }
  });

  it('renders a rich intelligence briefing from collected signals, source metadata and extracted article body', async () => {
    const db = createDatabase(':memory:');
    migrateDatabase(db);

    try {
      const [officialItem, xItem] = createRawItemsRepository(db).saveMany([
        {
          sourceType: 'official',
          platform: 'rss',
          authorityLevel: 'official',
          url: 'https://openai.com/news/agent-brief',
          title: 'OpenAI Agent Brief',
          content: 'RSS 摘要片段，不是完整正文。',
          publishedAt: '2026-05-05T02:00:00.000Z',
          collectedAt: '2026-05-05T02:05:00.000Z',
          score: 0.96,
          rawJson: { keywordValue: 'Agent' },
        },
        {
          sourceType: 'community',
          platform: 'x',
          authorityLevel: 'community',
          url: 'https://x.com/example/status/1',
          title: 'Agent discussion',
          content: '社区帖子正文提到了 Agent 发布。',
          publishedAt: '2026-05-05T02:03:00.000Z',
          collectedAt: '2026-05-05T02:06:00.000Z',
          score: 0.74,
          engagementJson: {
            likes: 1200,
            reposts: 240,
            replies: 88,
            views: 56000,
          },
          rawJson: { keywordValue: 'Agent' },
        },
      ]);
      createRawItemEnrichmentsRepository(db).upsert({
        rawItemId: officialItem?.id ?? '',
        canonicalUrl: 'https://openai.com/news/agent-brief',
        resolvedUrl: 'https://openai.com/news/agent-brief',
        extractedTitle: 'OpenAI Agent Brief',
        excerpt: '官方完整摘要：OpenAI 介绍新的 Agent 能力和发布时间。',
        fullText:
          '这是 enrichment 抽取到的完整正文第一段。\n\n这是完整正文第二段，解释 Agent 能力、发布时间和影响范围。',
        author: 'OpenAI',
        siteName: 'OpenAI 官方博客',
        language: 'zh-CN',
        publishedAt: '2026-05-05T02:00:00.000Z',
        publishedAtSource: 'metadata',
        metadataJson: { contentType: 'article' },
        status: 'success',
        fetchedAt: '2026-05-05T02:07:00.000Z',
      });
      createEventsRepository(db).createEvent(
        createEventInput({
          title: 'OpenAI Agent Brief',
          summary: '官方和社区同时出现 Agent 相关信号。',
          heatScore: 88,
          evidence: [
            {
              rawItemId: officialItem?.id,
              url: 'https://openai.com/news/agent-brief',
              title: 'OpenAI Agent Brief',
              reason: '官方公告命中核心关键词',
            },
            {
              rawItemId: xItem?.id,
              url: 'https://x.com/example/status/1',
              title: 'Agent discussion',
              reason: 'X 社区互动快速增长',
            },
          ],
          analysisJson: {
            shouldNotify: true,
            analysisMode: 'llm',
            evidenceGrade: 'A',
            preAnalysisHeatScore: 82,
            signalScores: {
              freshnessScore: 92,
              relevanceScore: 89,
              credibilityScore: 84,
              momentumScore: 77,
              coverageScore: 71,
              noveltyScore: 66,
              riskScore: 18,
              evidenceStrengthScore: 90,
            },
            freshnessStatusCounts: { fresh: 2 },
            sourcePlatforms: ['rss', 'x'],
          },
        }),
      );
      const sendMail = vi.fn().mockResolvedValue({ messageId: 'msg_1' });

      const notifier = createEmailNotifier({
        db,
        transporter: { sendMail },
        mailFrom: 'AI Hot Monitor <sender@example.com>',
        mailTo: 'reader@example.com',
        appBaseUrl: 'http://localhost:5173',
      });

      await expect(notifier.notifyImmediateEvents()).resolves.toBe(1);

      const message = sendMail.mock.calls[0]?.[0] as Record<string, unknown>;
      expect(message.subject).toContain('热度 88');
      expect(message.html).toContain('信号强度');
      expect(message.html).toContain('证据等级 A');
      expect(message.html).toContain('新鲜度 92');
      expect(message.html).toContain('覆盖度 71');
      expect(message.html).toContain('来源覆盖');
      expect(message.html).toContain('RSS 1');
      expect(message.html).toContain('X 1');
      expect(message.html).toContain('正文抽取：成功 1 / 待补采 1');
      expect(message.html).toContain('摘要：官方完整摘要');
      expect(message.html).toContain('采纳理由：官方公告命中核心关键词');
      expect(message.html).toContain('OpenAI 官方博客');
      expect(message.html).toContain('作者：OpenAI');
      expect(message.html).toContain('互动：likes 1200');
      expect(message.html).toContain('这是 enrichment 抽取到的完整正文第一段。');
      expect(message.text).toContain('信号强度');
      expect(message.text).toContain('采纳理由：官方公告命中核心关键词');
      expect(message.text).toContain('这是 enrichment 抽取到的完整正文第一段。');
    } finally {
      db.close();
    }
  });

  it('uses fetched article text before translation when it is more complete', async () => {
    const db = createDatabase(':memory:');
    migrateDatabase(db);

    try {
      const [rawItem] = createRawItemsRepository(db).saveMany([
        {
          sourceType: 'search',
          platform: 'duckduckgo_lite',
          authorityLevel: 'community',
          url: 'https://example.com/agent-report',
          title: 'Agent report',
          content: 'Short snippet.',
          collectedAt: '2026-05-05T02:05:00.000Z',
          score: 0.7,
          rawJson: { keywordValue: 'Agent' },
        },
      ]);
      createEventsRepository(db).createEvent(
        createEventInput({
          title: 'Agent report',
          evidence: [
            {
              rawItemId: rawItem?.id,
              url: 'https://example.com/agent-report',
              title: 'Agent report',
              reason: '搜索结果命中',
            },
          ],
        }),
      );
      const translate = vi.fn().mockResolvedValue({
        title: 'Agent 报告',
        content: '这是抓取到的完整正文。',
        model: 'test-translator',
      });

      const notifier = createEmailNotifier({
        db,
        transporter: { sendMail: vi.fn().mockResolvedValue({ messageId: 'msg_1' }) },
        mailFrom: 'AI Hot Monitor <sender@example.com>',
        mailTo: 'reader@example.com',
        appBaseUrl: 'http://localhost:5173',
        translator: { translate },
        contentFetcher: {
          fetch: vi
            .fn()
            .mockResolvedValue('This is the fetched complete article body.'),
        },
      });

      await expect(notifier.notifyImmediateEvents()).resolves.toBe(1);

      expect(translate).toHaveBeenCalledWith(
        expect.objectContaining({
          content: 'This is the fetched complete article body.',
        }),
      );
    } finally {
      db.close();
    }
  });

  it('strips RSS HTML snippets before translating and rendering email content', async () => {
    const db = createDatabase(':memory:');
    migrateDatabase(db);

    try {
      const [rawItem] = createRawItemsRepository(db).saveMany([
        {
          sourceType: 'search',
          platform: 'search_rss',
          authorityLevel: 'trusted',
          url: 'https://news.google.com/rss/articles/example',
          title: 'Which Market Event Was Bigger',
          content:
            '<a href="https://news.google.com/rss/articles/example" target="_blank">Which Market Event Was Bigger</a> <font color="#6f6f6f">Seeking Alpha</font>',
          publishedAt: '2026-05-05T11:05:00.000Z',
          collectedAt: '2026-05-05T12:39:00.000Z',
          score: 0.72,
          rawJson: { keywordValue: 'DeepSeek' },
        },
      ]);
      createEventsRepository(db).createEvent(
        createEventInput({
          title: 'Which Market Event Was Bigger',
          evidence: [
            {
              rawItemId: rawItem?.id,
              url: 'https://news.google.com/rss/articles/example',
              title: 'Which Market Event Was Bigger',
              reason: '搜索 RSS 命中',
            },
          ],
        }),
      );
      const sendMail = vi.fn().mockResolvedValue({ messageId: 'msg_1' });
      const translate = vi.fn().mockResolvedValue({
        title: '哪个市场事件影响更大',
        content: '哪个市场事件影响更大。来源：Seeking Alpha。',
        model: 'test-translator',
      });

      const notifier = createEmailNotifier({
        db,
        transporter: { sendMail },
        mailFrom: 'AI Hot Monitor <sender@example.com>',
        mailTo: 'reader@example.com',
        appBaseUrl: 'http://localhost:5173',
        translator: { translate },
      });

      await expect(notifier.notifyImmediateEvents()).resolves.toBe(1);

      expect(translate).toHaveBeenCalledWith(
        expect.objectContaining({
          content: 'Which Market Event Was Bigger Seeking Alpha',
        }),
      );
      const message = sendMail.mock.calls[0]?.[0] as Record<string, unknown>;
      expect(message.html).toContain('打开原文');
      expect(message.html).not.toContain('&lt;a');
      expect(message.html).not.toContain('&lt;font');
      expect(message.html).not.toContain('target=&quot;_blank&quot;');
    } finally {
      db.close();
    }
  });

  it('translates the quick read and event overview when the event summary is English', async () => {
    const db = createDatabase(':memory:');
    migrateDatabase(db);

    try {
      const [rawItem] = createRawItemsRepository(db).saveMany([
        {
          sourceType: 'official',
          platform: 'rss',
          authorityLevel: 'official',
          url: 'https://openai.com/news/model',
          title: 'OpenAI launches a new model',
          content: 'Full official article body.',
          collectedAt: '2026-05-05T02:05:00.000Z',
          score: 0.98,
          rawJson: { keywordValue: 'OpenAI' },
        },
      ]);
      createEventsRepository(db).createEvent(
        createEventInput({
          title: 'OpenAI launches a new model',
          summary: 'Official sources confirmed the new model release.',
          evidence: [
            {
              rawItemId: rawItem?.id,
              url: 'https://openai.com/news/model',
              title: 'OpenAI launches a new model',
              reason: 'Official source',
            },
          ],
        }),
      );
      const sendMail = vi.fn().mockResolvedValue({ messageId: 'msg_1' });
      const translate = vi.fn(async (input: { title: string; content: string }) => {
        if (input.content === 'Official sources confirmed the new model release.') {
          return {
            title: 'OpenAI 发布新模型',
            content: '官方来源确认发布了新模型。',
            model: 'test-translator',
          };
        }

        return {
          title: 'OpenAI 发布新模型',
          content: '完整的官方文章正文。',
          model: 'test-translator',
        };
      });

      const notifier = createEmailNotifier({
        db,
        transporter: { sendMail },
        mailFrom: 'AI Hot Monitor <sender@example.com>',
        mailTo: 'reader@example.com',
        appBaseUrl: 'http://localhost:5173',
        translator: { translate },
      });

      await expect(notifier.notifyImmediateEvents()).resolves.toBe(1);

      const message = sendMail.mock.calls[0]?.[0] as Record<string, unknown>;
      expect(message.html).toContain('官方来源确认发布了新模型。');
      expect(message.html).not.toContain('Official sources confirmed');
      expect(message.text).toContain('官方来源确认发布了新模型。');
      expect(message.text).not.toContain('Official sources confirmed');
    } finally {
      db.close();
    }
  });

  it('tries embedded article links when stored content is only a short RSS snippet', async () => {
    const db = createDatabase(':memory:');
    migrateDatabase(db);

    try {
      const [rawItem] = createRawItemsRepository(db).saveMany([
        {
          sourceType: 'search',
          platform: 'search_rss',
          authorityLevel: 'trusted',
          url: 'https://news.google.com/rss/articles/google-wrapper',
          title: 'Market analysis',
          content:
            '<a href="https://publisher.example.com/full-report">Market analysis</a> Short snippet.',
          collectedAt: '2026-05-05T12:39:00.000Z',
          score: 0.72,
          rawJson: { keywordValue: 'DeepSeek' },
        },
      ]);
      createEventsRepository(db).createEvent(
        createEventInput({
          title: 'Market analysis',
          evidence: [
            {
              rawItemId: rawItem?.id,
              url: 'https://news.google.com/rss/articles/google-wrapper',
              title: 'Market analysis',
              reason: '搜索 RSS 命中',
            },
          ],
        }),
      );
      const fetch = vi
        .fn()
        .mockResolvedValueOnce('Market analysis Short snippet.')
        .mockResolvedValueOnce(
          'Paragraph one from the full article.\n\nParagraph two from the full article.\n\nParagraph three from the full article.',
        );
      const translate = vi.fn().mockResolvedValue({
        title: '市场分析',
        content: '完整文章第一段。\n\n完整文章第二段。\n\n完整文章第三段。',
        model: 'test-translator',
      });

      const notifier = createEmailNotifier({
        db,
        transporter: { sendMail: vi.fn().mockResolvedValue({ messageId: 'msg_1' }) },
        mailFrom: 'AI Hot Monitor <sender@example.com>',
        mailTo: 'reader@example.com',
        appBaseUrl: 'http://localhost:5173',
        translator: { translate },
        contentFetcher: { fetch },
      });

      await expect(notifier.notifyImmediateEvents()).resolves.toBe(1);

      expect(fetch).toHaveBeenNthCalledWith(
        1,
        'https://news.google.com/rss/articles/google-wrapper',
      );
      expect(fetch).toHaveBeenNthCalledWith(
        2,
        'https://publisher.example.com/full-report',
      );
      expect(translate).toHaveBeenCalledWith(
        expect.objectContaining({
          content: [
            'Paragraph one from the full article.',
            'Paragraph two from the full article.',
            'Paragraph three from the full article.',
          ].join('\n\n'),
        }),
      );
    } finally {
      db.close();
    }
  });

  it('inlines the full translated article by default without truncating to an attachment', async () => {
    const db = createDatabase(':memory:');
    migrateDatabase(db);

    try {
      const [rawItem] = createRawItemsRepository(db).saveMany([
        {
          sourceType: 'official',
          platform: 'rss',
          authorityLevel: 'official',
          url: 'https://openai.com/news/very-long',
          title: 'Very long official post',
          content: 'Very long source content.',
          collectedAt: '2026-05-05T02:05:00.000Z',
          score: 0.95,
          rawJson: { keywordValue: 'OpenAI' },
        },
      ]);
      createEventsRepository(db).createEvent(
        createEventInput({
          title: 'Very long official post',
          evidence: [
            {
              rawItemId: rawItem?.id,
              url: 'https://openai.com/news/very-long',
              title: 'Very long official post',
              reason: '官方来源',
            },
          ],
        }),
      );
      const longTranslatedContent = `${'完整译文段落。'.repeat(4000)}最后一段必须出现在邮件正文。`;
      const sendMail = vi.fn().mockResolvedValue({ messageId: 'msg_1' });

      const notifier = createEmailNotifier({
        db,
        transporter: { sendMail },
        mailFrom: 'AI Hot Monitor <sender@example.com>',
        mailTo: 'reader@example.com',
        appBaseUrl: 'http://localhost:5173',
        translator: {
          translate: vi.fn().mockResolvedValue({
            title: '超长官方文章',
            content: longTranslatedContent,
            model: 'test-translator',
          }),
        },
      });

      await expect(notifier.notifyImmediateEvents()).resolves.toBe(1);

      const message = sendMail.mock.calls[0]?.[0] as Record<string, unknown>;
      expect(message.html).toContain('最后一段必须出现在邮件正文。');
      expect(message.html).not.toContain('完整中文译文已作为附件随邮件发送');
      expect(message.attachments).toBeUndefined();
    } finally {
      db.close();
    }
  });

  it('attaches the complete translated content when the inline email would be too long', async () => {
    const db = createDatabase(':memory:');
    migrateDatabase(db);

    try {
      const [rawItem] = createRawItemsRepository(db).saveMany([
        {
          sourceType: 'official',
          platform: 'rss',
          authorityLevel: 'official',
          url: 'https://openai.com/news/long',
          title: 'Long official post',
          content: 'Long source content',
          collectedAt: '2026-05-05T02:05:00.000Z',
          score: 0.95,
          rawJson: { keywordValue: 'OpenAI' },
        },
      ]);
      createEventsRepository(db).createEvent(
        createEventInput({
          title: 'Long official post',
          evidence: [
            {
              rawItemId: rawItem?.id,
              url: 'https://openai.com/news/long',
              title: 'Long official post',
              reason: '官方来源',
            },
          ],
        }),
      );
      const longTranslatedContent = '完整译文'.repeat(20);
      const sendMail = vi.fn().mockResolvedValue({ messageId: 'msg_1' });

      const notifier = createEmailNotifier({
        db,
        transporter: { sendMail },
        mailFrom: 'AI Hot Monitor <sender@example.com>',
        mailTo: 'reader@example.com',
        appBaseUrl: 'http://localhost:5173',
        translator: {
          translate: vi.fn().mockResolvedValue({
            title: '长篇官方文章',
            content: longTranslatedContent,
            model: 'test-translator',
          }),
        },
        maxInlineContentCharacters: 10,
      });

      await expect(notifier.notifyImmediateEvents()).resolves.toBe(1);

      const message = sendMail.mock.calls[0]?.[0] as Record<string, unknown>;
      expect(message.html).toContain('完整中文译文已作为附件随邮件发送');
      expect(message.attachments).toEqual([
        expect.objectContaining({
          filename: expect.stringContaining('长篇官方文章'),
          content: expect.stringContaining(longTranslatedContent),
          contentType: 'text/plain; charset=utf-8',
        }),
      ]);
    } finally {
      db.close();
    }
  });

  it('falls back to original source content when translation fails', async () => {
    const db = createDatabase(':memory:');
    migrateDatabase(db);

    try {
      const [rawItem] = createRawItemsRepository(db).saveMany([
        {
          sourceType: 'community',
          platform: 'hacker_news',
          authorityLevel: 'community',
          url: 'https://news.ycombinator.com/item?id=1',
          title: 'Community discussion',
          content: 'Original community discussion text.',
          collectedAt: '2026-05-05T02:05:00.000Z',
          score: 0.6,
          rawJson: { keywordValue: 'Agent' },
        },
      ]);
      createEventsRepository(db).createEvent(
        createEventInput({
          title: 'Community discussion',
          evidence: [
            {
              rawItemId: rawItem?.id,
              url: 'https://news.ycombinator.com/item?id=1',
              title: 'Community discussion',
              reason: '社区讨论',
            },
          ],
        }),
      );
      const sendMail = vi.fn().mockResolvedValue({ messageId: 'msg_1' });

      const notifier = createEmailNotifier({
        db,
        transporter: { sendMail },
        mailFrom: 'AI Hot Monitor <sender@example.com>',
        mailTo: 'reader@example.com',
        appBaseUrl: 'http://localhost:5173',
        translator: {
          translate: vi.fn().mockRejectedValue(new Error('translation timeout')),
        },
      });

      await expect(notifier.notifyImmediateEvents()).resolves.toBe(1);

      const message = sendMail.mock.calls[0]?.[0] as Record<string, unknown>;
      expect(message.html).toContain('翻译失败，以下展示原始采集内容');
      expect(message.html).toContain('Original community discussion text.');
    } finally {
      db.close();
    }
  });

  it('limits translated source articles per event so one notification cannot stall the scan', async () => {
    const db = createDatabase(':memory:');
    migrateDatabase(db);

    try {
      const rawItems = createRawItemsRepository(db).saveMany(
        Array.from({ length: 5 }, (_, index) => ({
          sourceType: 'search' as const,
          platform: 'search_rss' as const,
          authorityLevel: 'trusted' as const,
          url: `https://example.com/article-${index}`,
          title: `AI services acquisition ${index}`,
          content: `Original article body ${index}.`,
          collectedAt: '2026-05-05T02:05:00.000Z',
          score: 0.7,
          rawJson: { keywordValue: 'OpenAI' },
        })),
      );
      createEventsRepository(db).createEvent(
        createEventInput({
          title: 'OpenAI 收购服务公司',
          summary: '多个来源确认交易进展。',
          evidence: rawItems.map((item, index) => ({
            rawItemId: item.id,
            url: item.url,
            title: item.title,
            reason: `来源 ${index}`,
          })),
        }),
      );
      const sendMail = vi.fn().mockResolvedValue({ messageId: 'msg_1' });
      const translate = vi.fn(async (input: { title: string; content: string }) => ({
        title: `${input.title} 中文`,
        content: `${input.content} 中文`,
        model: 'test-translator',
      }));

      const notifier = createEmailNotifier({
        db,
        transporter: { sendMail },
        mailFrom: 'AI Hot Monitor <sender@example.com>',
        mailTo: 'reader@example.com',
        appBaseUrl: 'http://localhost:5173',
        translator: { translate },
      });

      await expect(notifier.notifyImmediateEvents()).resolves.toBe(1);

      expect(translate).toHaveBeenCalledTimes(3);
      const message = sendMail.mock.calls[0]?.[0] as Record<string, unknown>;
      expect(message.html).toContain('文章/帖子 3 篇');
    } finally {
      db.close();
    }
  });

  it('records failed sends without incrementing sent count and continues with later events', async () => {
    const db = createDatabase(':memory:');
    migrateDatabase(db);

    try {
      const events = createEventsRepository(db);
      const failedEvent = events.createEvent(
        createEventInput({ title: '失败事件' }),
      );
      const sentEvent = events.createEvent(
        createEventInput({ title: '成功事件' }),
      );
      const sendMail = vi.fn(async (message: Record<string, unknown>) => {
        if (String(message.subject).includes('失败事件')) {
          throw new Error('SMTP unavailable');
        }

        return { messageId: 'msg_success' };
      });
      const notifier = createEmailNotifier({
        db,
        transporter: { sendMail },
        mailFrom: 'AI Hot Monitor <sender@example.com>',
        mailTo: 'reader@example.com',
        appBaseUrl: 'http://localhost:5173',
      });

      const count = await notifier.notifyImmediateEvents();
      const notifications = createNotificationsRepository(db).list(10);

      expect(count).toBe(1);
      expect(sendMail).toHaveBeenCalledTimes(2);
      expect(notifications).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            eventId: failedEvent.id,
            status: 'failed',
            errorMessage: 'SMTP unavailable',
          }),
          expect.objectContaining({
            eventId: sentEvent.id,
            status: 'sent',
          }),
        ]),
      );
    } finally {
      db.close();
    }
  });

  it('times out a stalled email send and records it as a failed notification', async () => {
    vi.useFakeTimers();
    const db = createDatabase(':memory:');
    migrateDatabase(db);

    try {
      const event = createEventsRepository(db).createEvent(
        createEventInput({ title: '卡住的邮件' }),
      );
      const sendMail = vi.fn().mockReturnValue(new Promise(() => {}));
      const notifier = createEmailNotifier({
        db,
        transporter: { sendMail },
        mailFrom: 'AI Hot Monitor <sender@example.com>',
        mailTo: 'reader@example.com',
        appBaseUrl: 'http://localhost:5173',
        sendMailTimeoutMs: 50,
      });

      const result = notifier.notifyImmediateEvents();
      await vi.advanceTimersByTimeAsync(50);

      await expect(result).resolves.toBe(0);
      expect(createNotificationsRepository(db).list(10)[0]).toMatchObject({
        eventId: event.id,
        status: 'failed',
        errorMessage: '邮件发送超时',
      });
    } finally {
      vi.useRealTimers();
      db.close();
    }
  });

  it('allows retrying an event after a failed notification record', async () => {
    const db = createDatabase(':memory:');
    migrateDatabase(db);

    try {
      const event = createEventsRepository(db).createEvent(createEventInput());
      const sendMail = vi
        .fn()
        .mockRejectedValueOnce(new Error('temporary SMTP failure'))
        .mockResolvedValueOnce({ messageId: 'msg_retry' });
      const notifier = createEmailNotifier({
        db,
        transporter: { sendMail },
        mailFrom: 'AI Hot Monitor <sender@example.com>',
        mailTo: 'reader@example.com',
        appBaseUrl: 'http://localhost:5173',
      });

      await expect(notifier.notifyImmediateEvents()).resolves.toBe(0);
      await expect(notifier.notifyImmediateEvents()).resolves.toBe(1);

      expect(sendMail).toHaveBeenCalledTimes(2);
      expect(
        createNotificationsRepository(db)
          .list(10)
          .filter((notification) => notification.eventId === event.id)
          .map((notification) => notification.status)
          .sort(),
      ).toEqual(['failed', 'sent']);
    } finally {
      db.close();
    }
  });

  it('escapes event content in HTML and avoids unsafe evidence hrefs', () => {
    const db = createDatabase(':memory:');
    migrateDatabase(db);

    try {
      const event = createEventsRepository(db).createEvent(
        createEventInput({
          title: '<script>alert("title")</script> & 标题',
          summary: '摘要含 <script>alert("summary")</script> & 内容',
          evidence: [
            {
              rawItemId: undefined,
              url: 'javascript:alert("<script>")&x=1',
              title: '证据 <script>alert("title")</script> & "quote"',
              reason: '原因 <script>alert("reason")</script> & "quote"',
            },
          ],
        }),
      );

      const email = renderEventEmail(event, 'http://localhost:5173/');

      expect(email.html).toContain(
        '&lt;script&gt;alert(&quot;title&quot;)&lt;/script&gt; &amp; 标题',
      );
      expect(email.html).toContain(
        '摘要含 &lt;script&gt;alert(&quot;summary&quot;)&lt;/script&gt; &amp; 内容',
      );
      expect(email.html).toContain(
        '证据 &lt;script&gt;alert(&quot;title&quot;)&lt;/script&gt; &amp; &quot;quote&quot;',
      );
      expect(email.html).toContain(
        '原因 &lt;script&gt;alert(&quot;reason&quot;)&lt;/script&gt; &amp; &quot;quote&quot;',
      );
      expect(email.html).not.toContain(
        'javascript:alert(&quot;&lt;script&gt;&quot;)&amp;x=1',
      );
      expect(email.html).not.toContain('<script');
      expect(email.html).not.toContain('href="javascript:');
      expect(email.html).not.toContain('查看事件详情');
    } finally {
      db.close();
    }
  });
});
