import { createApp } from './app.js';
import {
  createOpenAICompatibleClient,
  createOpenRouterClient,
  createProviderChainAnalyzer,
  type AnalysisProvider,
  type OpenRouterChatClient,
} from './analysis/openRouterAnalyzer.js';
import { createBilibiliCollector } from './collector/bilibiliCollector.js';
import { createConfiguredXCollector } from './collector/xCollector.js';
import { createCollectorRegistry } from './collector/collectorRegistry.js';
import { createDuckDuckGoLiteCollector } from './collector/duckDuckGoLiteCollector.js';
import { createHttpContentEnricher } from './enrichment/contentEnricher.js';
import { createHackerNewsCollector } from './collector/hackerNewsCollector.js';
import { createRssCollector } from './collector/rssCollector.js';
import { createSearchRssCollector } from './collector/searchRssCollector.js';
import { createSearxngCollector } from './collector/searxngCollector.js';
import { createSogouWeixinCollector } from './collector/sogouWeixinCollector.js';
import { createWeiboHotCollector } from './collector/weiboHotCollector.js';
import { getServerConfig, loadDotenv } from './config/env.js';
import {
  createEmailNotifier,
  createSmtpTransporter,
} from './notifications/emailNotifier.js';
import { createHttpArticleContentFetcher } from './notifications/articleContentFetcher.js';
import {
  createCachedEmailTranslator,
  createOpenRouterEmailTranslator,
  createPassthroughEmailTranslator,
} from './notifications/emailTranslation.js';
import {
  createSerializedRunScan,
  startScheduler,
} from './scheduler/scheduler.js';
import {
  createScanService,
  type ScanRunOptions,
} from './scanner/scanService.js';
import { createDatabase, migrateDatabase } from './storage/database.js';
import { seedDefaultSources } from './storage/defaultSources.js';
import { createScanRunsRepository } from './storage/scanRunsRepository.js';

loadDotenv();
const config = getServerConfig();

if (config.analyzer.providerChain.includes('deepseek') && !config.status.deepSeekConfigured) {
  console.warn('DEEPSEEK_API_KEY 未配置，DeepSeek 直连分析会跳过');
}

if (config.analyzer.providerChain.includes('openrouter') && !config.status.openRouterConfigured) {
  console.warn('OPENROUTER_API_KEY 未配置，OpenRouter 分析会跳过');
}

if (!config.status.deepSeekConfigured && !config.status.openRouterConfigured) {
  console.warn('模型分析供应商未配置，扫描会使用本地降级规则生成待复核热点');
}

if (!config.status.xConfigured) {
  console.warn('TWITTERAPI_IO_API_KEY 或 X_BEARER_TOKEN 未配置，仅 X/Twitter 来源会记录配置错误，其他来源仍可运行');
}

if (!config.status.smtpConfigured) {
  console.warn('SMTP 未完整配置，邮件通知会失败直到配置完成');
}

const db = createDatabase(config.databasePath);
migrateDatabase(db);
seedDefaultSources(db);
createScanRunsRepository(db).failRunning('服务重启前扫描未完成');

const rssCollector = createRssCollector();
const hackerNewsCollector = createHackerNewsCollector();
const xCollector = createConfiguredXCollector(config.x.apiKey);
const searchRssCollector = createSearchRssCollector();
const searxngCollector = createSearxngCollector();
const duckDuckGoLiteCollector = createDuckDuckGoLiteCollector();
const sogouWeixinCollector = createSogouWeixinCollector();
const bilibiliCollector = createBilibiliCollector();
const weiboHotCollector = createWeiboHotCollector();
const collectorRegistry = createCollectorRegistry([
  rssCollector,
  hackerNewsCollector,
  xCollector,
  searchRssCollector,
  searxngCollector,
  duckDuckGoLiteCollector,
  sogouWeixinCollector,
  bilibiliCollector,
  weiboHotCollector,
]);
const analysisProviders: AnalysisProvider[] = [];
const providerClients = new Map<string, {
  client: OpenRouterChatClient;
  models: string[];
}>();

function deepSeekProvider(): AnalysisProvider | undefined {
  if (!config.status.deepSeekConfigured || !config.deepSeek.apiKey) {
    return undefined;
  }

  const existing = providerClients.get('deepseek');
  const client = existing?.client ?? createOpenAICompatibleClient({
    baseURL: config.deepSeek.baseUrl,
    apiKey: config.deepSeek.apiKey,
  });
  providerClients.set('deepseek', { client, models: config.deepSeek.models });

  return {
    id: 'deepseek',
    label: 'DeepSeek',
    client,
    models: config.deepSeek.models,
    maxTokensParam: 'max_tokens',
  };
}

function openRouterProvider(): AnalysisProvider | undefined {
  if (!config.status.openRouterConfigured || !config.openRouter.apiKey) {
    return undefined;
  }

  const existing = providerClients.get('openrouter');
  const client = existing?.client ?? createOpenRouterClient({
    apiKey: config.openRouter.apiKey,
    siteUrl: config.openRouter.siteUrl,
    siteName: config.openRouter.siteName,
  });
  providerClients.set('openrouter', { client, models: config.openRouter.models });

  return {
    id: 'openrouter',
    label: 'OpenRouter',
    client,
    models: config.openRouter.models,
  };
}

for (const providerId of config.analyzer.providerChain) {
  const provider = providerId === 'deepseek'
    ? deepSeekProvider()
    : providerId === 'openrouter'
      ? openRouterProvider()
      : undefined;

  if (provider) {
    analysisProviders.push(provider);
  }
}

const analyzer = createProviderChainAnalyzer(analysisProviders);
const translatorProvider =
  analysisProviders.find((provider) => provider.id === 'openrouter') ??
  analysisProviders.find((provider) => provider.id === 'deepseek');
const emailTranslator = translatorProvider
  ? createCachedEmailTranslator(
      db,
      createOpenRouterEmailTranslator(translatorProvider.client, {
        models: translatorProvider.models,
        providerLabel: translatorProvider.label,
        maxTokensParam: translatorProvider.maxTokensParam,
        fallbackModels:
          translatorProvider.id === 'openrouter'
            ? undefined
            : [],
      }),
    )
  : createPassthroughEmailTranslator();
const transporter = createSmtpTransporter({
  host: config.smtp.host ?? '',
  port: config.smtp.port,
  secure: config.smtp.secure,
  user: config.smtp.user ?? '',
  pass: config.smtp.pass ?? '',
});
const notifier = createEmailNotifier({
  db,
  transporter,
  mailFrom: config.smtp.mailFrom ?? '',
  mailTo: config.smtp.mailTo ?? '',
  appBaseUrl: 'http://localhost:5173',
  translator: emailTranslator,
  contentFetcher: createHttpArticleContentFetcher(),
});
const contentEnricher = createHttpContentEnricher();
const scanService = createScanService({
  db,
  collectorRegistry,
  analyzer,
  notifier,
  contentEnricher,
});
const runScan = createSerializedRunScan((options?: ScanRunOptions) =>
  scanService.runOnce(options),
);
const email = config.status.smtpConfigured
  ? {
      transporter,
      mailFrom: config.smtp.mailFrom ?? '',
      mailTo: config.smtp.mailTo ?? '',
    }
  : undefined;
const app = createApp({ db, runScan, email });

app.listen(config.port, '127.0.0.1', () => {
  console.log(`sy-hot-monitor api listening on http://127.0.0.1:${config.port}`);
  startScheduler({
    intervalMinutes: config.scanIntervalMinutes,
    runScan,
  });
});
