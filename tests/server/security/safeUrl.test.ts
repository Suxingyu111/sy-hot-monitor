import { describe, expect, it } from 'vitest';
import { assertSafeRssFeedUrl } from '../../../src/server/security/safeUrl';

describe('safe RSS URL validation', () => {
  it('allows fake-ip proxy ranges for public hostnames', async () => {
    await expect(
      assertSafeRssFeedUrl('https://openai.com/news/rss.xml', {
        resolveHostname: async () => ['198.18.0.19'],
      }),
    ).resolves.toBeUndefined();
  });

  it('still rejects localhost, private, link-local, and metadata-style addresses', async () => {
    const blockedAddresses = [
      '127.0.0.1',
      '10.0.0.8',
      '172.16.0.8',
      '192.168.1.8',
      '169.254.169.254',
      '::1',
      'fc00::1',
      'fe80::1',
    ];

    await Promise.all(
      blockedAddresses.map((address) =>
        expect(
          assertSafeRssFeedUrl('https://example.com/feed.xml', {
            resolveHostname: async () => [address],
          }),
        ).rejects.toThrow('RSS feed URL 不安全: 目标主机不允许访问'),
      ),
    );
  });
});
