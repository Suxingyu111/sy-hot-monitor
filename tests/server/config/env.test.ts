import { afterEach, describe, expect, it, vi } from 'vitest';

async function loadConfigModule() {
  return import('../../../src/server/config/env');
}

afterEach(() => {
  vi.unstubAllEnvs();
  vi.resetModules();
  vi.restoreAllMocks();
  vi.doUnmock('dotenv');
});

function clearConfigEnv(): void {
  [
    'PORT',
    'DATABASE_PATH',
    'SCAN_INTERVAL_MINUTES',
    'TWITTERAPI_IO_API_KEY',
    'X_BEARER_TOKEN',
    'ANALYZER_PROVIDER_CHAIN',
    'DEEPSEEK_API_KEY',
    'DEEPSEEK_BASE_URL',
    'DEEPSEEK_MODELS',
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
  it('does not load dotenv as an import side effect', async () => {
    const config = vi.fn();
    vi.doMock('dotenv', () => ({
      default: { config },
    }));

    const { loadDotenv } = await loadConfigModule();

    expect(config).not.toHaveBeenCalled();

    loadDotenv();

    expect(config).toHaveBeenCalledTimes(1);
  });

  it('parses configured providers without exposing secrets', async () => {
    vi.stubEnv('PORT', '4000');
    vi.stubEnv('DATABASE_PATH', './data/test.db');
    vi.stubEnv('SCAN_INTERVAL_MINUTES', '90');
    vi.stubEnv('TWITTERAPI_IO_API_KEY', 'twitterapi-test');
    vi.stubEnv('ANALYZER_PROVIDER_CHAIN', 'deepseek,openrouter,local');
    vi.stubEnv('DEEPSEEK_API_KEY', 'deepseek-test');
    vi.stubEnv('DEEPSEEK_BASE_URL', 'https://api.deepseek.com');
    vi.stubEnv('DEEPSEEK_MODELS', 'deepseek-v4-flash,deepseek-v4-pro');
    vi.stubEnv('OPENROUTER_API_KEY', 'or-test');
    vi.stubEnv('OPENROUTER_MODELS', 'anthropic/claude-sonnet-4.5,openai/gpt-5-mini');
    vi.stubEnv('SMTP_HOST', 'smtp.example.com');
    vi.stubEnv('SMTP_PORT', '587');
    vi.stubEnv('SMTP_SECURE', 'false');
    vi.stubEnv('SMTP_USER', 'sender@example.com');
    vi.stubEnv('SMTP_PASS', 'smtp-pass');
    vi.stubEnv('MAIL_FROM', 'AI Hot Monitor <sender@example.com>');
    vi.stubEnv('MAIL_TO', 'reader@example.com');

    const { getServerConfig } = await loadConfigModule();
    const config = getServerConfig();

    expect(config.port).toBe(4000);
    expect(config.databasePath).toBe('./data/test.db');
    expect(config.scanIntervalMinutes).toBe(90);
    expect(config.analyzer.providerChain).toEqual(['deepseek', 'openrouter', 'local']);
    expect(config.deepSeek).toEqual({
      apiKey: 'deepseek-test',
      baseUrl: 'https://api.deepseek.com',
      models: ['deepseek-v4-flash', 'deepseek-v4-pro'],
    });
    expect(config.openRouter.models).toEqual([
      'anthropic/claude-sonnet-4.5',
      'openai/gpt-5-mini',
    ]);
    expect(config.status).toEqual({
      xConfigured: true,
      deepSeekConfigured: true,
      openRouterConfigured: true,
      smtpConfigured: true,
    });
    expect(Object.keys(config.status)).toEqual([
      'xConfigured',
      'deepSeekConfigured',
      'openRouterConfigured',
      'smtpConfigured',
    ]);
    expect(JSON.stringify(config.status)).not.toContain('twitterapi-test');
    expect(JSON.stringify(config.status)).not.toContain('deepseek-test');
    expect(JSON.stringify(config.status)).not.toContain('or-test');
    expect(JSON.stringify(config.status)).not.toContain('smtp-pass');
  });

  it('uses safe local defaults when optional env values are missing', async () => {
    clearConfigEnv();

    const { getServerConfig } = await loadConfigModule();
    const config = getServerConfig();

    expect(config.port).toBe(3001);
    expect(config.databasePath).toBe('./data/sy-hot-monitor.db');
    expect(config.scanIntervalMinutes).toBe(120);
    expect(config.status).toEqual({
      xConfigured: false,
      deepSeekConfigured: false,
      openRouterConfigured: false,
      smtpConfigured: false,
    });
  });

  it('uses DeepSeek direct access as the first analyzer provider by default', async () => {
    clearConfigEnv();

    const { getServerConfig } = await loadConfigModule();
    const config = getServerConfig();

    expect(config.analyzer.providerChain).toEqual(['deepseek', 'openrouter', 'local']);
    expect(config.deepSeek).toEqual({
      apiKey: undefined,
      baseUrl: 'https://api.deepseek.com',
      models: ['deepseek-v4-flash'],
    });
  });

  it('reads optional TwitterAPI.io key without exposing it in status', async () => {
    clearConfigEnv();
    vi.stubEnv('TWITTERAPI_IO_API_KEY', 'twitterapi-test');

    const { getServerConfig } = await loadConfigModule();
    const config = getServerConfig();

    expect(config.x).toEqual({ apiKey: 'twitterapi-test' });
    expect(config.status).toEqual(expect.objectContaining({
      xConfigured: true,
    }));
    expect(JSON.stringify(config.status)).not.toContain('twitterapi-test');
  });

  it('keeps X_BEARER_TOKEN as a backwards-compatible TwitterAPI.io key fallback', async () => {
    clearConfigEnv();
    vi.stubEnv('X_BEARER_TOKEN', 'legacy-twitterapi-key');

    const { getServerConfig } = await loadConfigModule();
    const config = getServerConfig();

    expect(config.x).toEqual({ apiKey: 'legacy-twitterapi-key' });
    expect(config.status).toEqual(expect.objectContaining({
      xConfigured: true,
    }));
  });

  it('parses SMTP_SECURE=true as true', async () => {
    clearConfigEnv();
    vi.stubEnv('SMTP_SECURE', 'true');

    const { getServerConfig } = await loadConfigModule();
    const config = getServerConfig();

    expect(config.smtp.secure).toBe(true);
  });

  it('parses SMTP_SECURE=FALSE as false', async () => {
    clearConfigEnv();
    vi.stubEnv('SMTP_SECURE', 'FALSE');

    const { getServerConfig } = await loadConfigModule();
    const config = getServerConfig();

    expect(config.smtp.secure).toBe(false);
  });

  it('rejects invalid SMTP_SECURE values', async () => {
    clearConfigEnv();
    vi.stubEnv('SMTP_SECURE', 'treu');

    const { getServerConfig } = await loadConfigModule();

    expect(() => getServerConfig()).toThrow(/SMTP_SECURE/);
  });

  it.each([
    ['PORT', '1.5', /PORT 必须是 1-65535 的整数/],
    ['PORT', '99999', /PORT 必须是 1-65535 的整数/],
    ['SMTP_PORT', '70000', /SMTP_PORT 必须是 1-65535 的整数/],
    ['SCAN_INTERVAL_MINUTES', '0', /SCAN_INTERVAL_MINUTES 必须是大于 0 的整数/],
    ['SCAN_INTERVAL_MINUTES', '1.5', /SCAN_INTERVAL_MINUTES 必须是大于 0 的整数/],
  ])('rejects invalid integer env %s=%s', async (name, value, message) => {
    clearConfigEnv();
    vi.stubEnv(name, value);

    const { getServerConfig } = await loadConfigModule();

    expect(() => getServerConfig()).toThrow(message);
  });
});
