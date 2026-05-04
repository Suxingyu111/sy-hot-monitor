import dotenv from 'dotenv';

export interface ServerConfig {
  port: number;
  databasePath: string;
  scanIntervalMinutes: number;
  tavily: { apiKey?: string };
  github: { token?: string };
  x: { apiKey?: string };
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
    tavilyConfigured: boolean;
    githubConfigured: boolean;
    xConfigured: boolean;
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

export function getServerConfig(): ServerConfig {
  const tavilyApiKey = optionalEnv('TAVILY_API_KEY');
  const githubToken = optionalEnv('GITHUB_TOKEN');
  const xApiKey = optionalEnv('TWITTERAPI_IO_API_KEY') ?? optionalEnv('X_BEARER_TOKEN');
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
    tavily: { apiKey: tavilyApiKey },
    github: { token: githubToken },
    x: { apiKey: xApiKey },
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
      tavilyConfigured: Boolean(tavilyApiKey),
      githubConfigured: Boolean(githubToken),
      xConfigured: Boolean(xApiKey),
      openRouterConfigured: Boolean(openRouterApiKey),
      smtpConfigured,
    },
  };
}
