import { afterEach, describe, expect, it, vi } from 'vitest';
import { getServerConfig } from '../../../src/server/config/env';

afterEach(() => {
  vi.unstubAllEnvs();
});

function clearConfigEnv(): void {
  [
    'PORT',
    'DATABASE_PATH',
    'SCAN_INTERVAL_MINUTES',
    'TAVILY_API_KEY',
    'OPENROUTER_API_KEY',
    'OPENROUTER_MODELS',
    'OPENROUTER_SITE_URL',
    'OPENROUTER_SITE_NAME',
    'SMTP_HOST',
    'SMTP_PORT',
    'SMTP_SECURE',
    'SMTP_USER',
    'SMTP_PASS',
    'MAIL_FROM',
    'MAIL_TO',
  ].forEach((name) => {
    vi.stubEnv(name, '');
  });
}

describe('getServerConfig', () => {
  it('parses configured providers without exposing secrets', () => {
    vi.stubEnv('PORT', '4000');
    vi.stubEnv('DATABASE_PATH', './data/test.db');
    vi.stubEnv('SCAN_INTERVAL_MINUTES', '90');
    vi.stubEnv('TAVILY_API_KEY', 'tvly-test');
    vi.stubEnv('OPENROUTER_API_KEY', 'or-test');
    vi.stubEnv('OPENROUTER_MODELS', 'anthropic/claude-sonnet-4.5,openai/gpt-5-mini');
    vi.stubEnv('SMTP_HOST', 'smtp.example.com');
    vi.stubEnv('SMTP_PORT', '587');
    vi.stubEnv('SMTP_SECURE', 'false');
    vi.stubEnv('SMTP_USER', 'sender@example.com');
    vi.stubEnv('SMTP_PASS', 'smtp-pass');
    vi.stubEnv('MAIL_FROM', 'AI Hot Monitor <sender@example.com>');
    vi.stubEnv('MAIL_TO', 'reader@example.com');

    const config = getServerConfig();

    expect(config.port).toBe(4000);
    expect(config.databasePath).toBe('./data/test.db');
    expect(config.scanIntervalMinutes).toBe(90);
    expect(config.openRouter.models).toEqual([
      'anthropic/claude-sonnet-4.5',
      'openai/gpt-5-mini',
    ]);
    expect(config.status).toEqual({
      tavilyConfigured: true,
      openRouterConfigured: true,
      smtpConfigured: true,
    });
  });

  it('uses safe local defaults when optional env values are missing', () => {
    clearConfigEnv();

    const config = getServerConfig();

    expect(config.port).toBe(3001);
    expect(config.databasePath).toBe('./data/sy-hot-monitor.db');
    expect(config.scanIntervalMinutes).toBe(120);
    expect(config.status).toEqual({
      tavilyConfigured: false,
      openRouterConfigured: false,
      smtpConfigured: false,
    });
  });
});
