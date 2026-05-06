import dotenv from 'dotenv';

export interface ServerConfig {
  port: number;
  databasePath: string;
  scanIntervalMinutes: number;
  x: { apiKey?: string };
  analyzer: {
    providerChain: Array<'deepseek' | 'openrouter' | 'local'>;
  };
  deepSeek: {
    apiKey?: string;
    baseUrl: string;
    models: string[];
  };
  openRouter: {
    apiKey?: string;
    models: string[];
    siteUrl?: string;
    siteName?: string;
  };
  smtp: {
    host?: string;
    port: number;
    secure: boolean;
    user?: string;
    pass?: string;
    mailFrom?: string;
    mailTo?: string;
  };
  status: {
    xConfigured: boolean;
    deepSeekConfigured: boolean;
    openRouterConfigured: boolean;
    smtpConfigured: boolean;
  };
}

export function loadDotenv(): void {
  dotenv.config();
}

function integerFromEnv(
  name: string,
  fallback: number,
  requirementMessage: string,
  options: { min: number; max?: number },
): number {
  const raw = process.env[name];
  if (!raw) return fallback;
  const parsed = Number(raw);
  const belowMin = parsed < options.min;
  const aboveMax = options.max !== undefined && parsed > options.max;

  if (!Number.isInteger(parsed) || belowMin || aboveMax) {
    throw new Error(`${name} 必须是${requirementMessage}`);
  }

  return parsed;
}

function booleanFromEnv(name: string, fallback: boolean): boolean {
  const raw = process.env[name]?.trim().toLowerCase();
  if (!raw) return fallback;
  if (raw === 'true') return true;
  if (raw === 'false') return false;
  throw new Error(`${name} 必须是 true 或 false`);
}

function optionalEnv(name: string): string | undefined {
  const raw = process.env[name]?.trim();
  return raw ? raw : undefined;
}

function parseModels(raw: string | undefined): string[] {
  const models = raw
    ?.split(',')
    .map((model) => model.trim())
    .filter(Boolean);

  return models?.length ? models : ['openai/gpt-5-mini'];
}

function parseDeepSeekModels(raw: string | undefined): string[] {
  const models = raw
    ?.split(',')
    .map((model) => model.trim())
    .filter(Boolean);

  return models?.length ? models : ['deepseek-v4-flash'];
}

function parseAnalyzerProviderChain(
  raw: string | undefined,
): Array<'deepseek' | 'openrouter' | 'local'> {
  const supported = new Set(['deepseek', 'openrouter', 'local']);
  const providers = raw
    ?.split(',')
    .map((provider) => provider.trim().toLowerCase())
    .filter(Boolean);

  if (!providers || providers.length === 0) {
    return ['deepseek', 'openrouter', 'local'];
  }

  const invalidProvider = providers.find((provider) => !supported.has(provider));
  if (invalidProvider) {
    throw new Error(`ANALYZER_PROVIDER_CHAIN 包含不支持的供应商：${invalidProvider}`);
  }

  return Array.from(new Set(providers)) as Array<'deepseek' | 'openrouter' | 'local'>;
}

export function getServerConfig(): ServerConfig {
  const xApiKey = optionalEnv('TWITTERAPI_IO_API_KEY') ?? optionalEnv('X_BEARER_TOKEN');
  const deepSeekApiKey = optionalEnv('DEEPSEEK_API_KEY');
  const openRouterApiKey = optionalEnv('OPENROUTER_API_KEY');
  const smtpHost = optionalEnv('SMTP_HOST');
  const smtpUser = optionalEnv('SMTP_USER');
  const smtpPass = optionalEnv('SMTP_PASS');
  const mailFrom = optionalEnv('MAIL_FROM');
  const mailTo = optionalEnv('MAIL_TO');

  const smtpConfigured = Boolean(smtpHost && smtpUser && smtpPass && mailFrom && mailTo);

  return {
    port: integerFromEnv('PORT', 3001, ' 1-65535 的整数', { min: 1, max: 65535 }),
    databasePath: optionalEnv('DATABASE_PATH') ?? './data/sy-hot-monitor.db',
    scanIntervalMinutes: integerFromEnv('SCAN_INTERVAL_MINUTES', 120, '大于 0 的整数', {
      min: 1,
    }),
    x: { apiKey: xApiKey },
    analyzer: {
      providerChain: parseAnalyzerProviderChain(process.env.ANALYZER_PROVIDER_CHAIN),
    },
    deepSeek: {
      apiKey: deepSeekApiKey,
      baseUrl: optionalEnv('DEEPSEEK_BASE_URL') ?? 'https://api.deepseek.com',
      models: parseDeepSeekModels(process.env.DEEPSEEK_MODELS),
    },
    openRouter: {
      apiKey: openRouterApiKey,
      models: parseModels(process.env.OPENROUTER_MODELS),
      siteUrl: optionalEnv('OPENROUTER_SITE_URL'),
      siteName: optionalEnv('OPENROUTER_SITE_NAME'),
    },
    smtp: {
      host: smtpHost,
      port: integerFromEnv('SMTP_PORT', 587, ' 1-65535 的整数', { min: 1, max: 65535 }),
      secure: booleanFromEnv('SMTP_SECURE', false),
      user: smtpUser,
      pass: smtpPass,
      mailFrom,
      mailTo,
    },
    status: {
      xConfigured: Boolean(xApiKey),
      deepSeekConfigured: Boolean(deepSeekApiKey),
      openRouterConfigured: Boolean(openRouterApiKey),
      smtpConfigured,
    },
  };
}
