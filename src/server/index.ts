import { createApp } from './app.js';
import {
  createOpenRouterAnalyzer,
  createOpenRouterClient,
} from './analysis/openRouterAnalyzer.js';
import {
  createConfiguredTavilyCollector,
} from './collector/tavilyCollector.js';
import { createBilibiliCollector } from './collector/bilibiliCollector.js';
import { createConfiguredXCollector } from './collector/xCollector.js';
import { createCollectorRegistry } from './collector/collectorRegistry.js';
import { createDuckDuckGoLiteCollector } from './collector/duckDuckGoLiteCollector.js';
import { createGitHubCollector } from './collector/githubCollector.js';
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

if (!config.status.tavilyConfigured) {
  console.warn('TAVILY_API_KEY 未配置，仅 Tavily 来源会记录配置错误，RSS/GitHub/HN 仍可运行');
}

if (!config.status.openRouterConfigured) {
  console.warn('OPENROUTER_API_KEY 未配置，扫描会失败直到配置完成');
}

if (!config.status.githubConfigured) {
  console.warn('GITHUB_TOKEN 未配置，GitHub 来源会使用未认证请求或受限于公共 API 限额');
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
const githubCollector = createGitHubCollector({ token: config.github.token });
const hackerNewsCollector = createHackerNewsCollector();
const tavilyCollector = createConfiguredTavilyCollector(config.tavily.apiKey);
const xCollector = createConfiguredXCollector(config.x.apiKey);
const searchRssCollector = createSearchRssCollector();
const searxngCollector = createSearxngCollector();
const duckDuckGoLiteCollector = createDuckDuckGoLiteCollector();
const sogouWeixinCollector = createSogouWeixinCollector();
const bilibiliCollector = createBilibiliCollector();
const weiboHotCollector = createWeiboHotCollector();
const collectorRegistry = createCollectorRegistry([
  rssCollector,
  githubCollector,
  hackerNewsCollector,
  tavilyCollector,
  xCollector,
  searchRssCollector,
  searxngCollector,
  duckDuckGoLiteCollector,
  sogouWeixinCollector,
  bilibiliCollector,
  weiboHotCollector,
]);
const openRouterClient = createOpenRouterClient({
  apiKey: config.openRouter.apiKey ?? '',
  siteUrl: config.openRouter.siteUrl,
  siteName: config.openRouter.siteName,
});
const analyzer = createOpenRouterAnalyzer(openRouterClient, {
  models: config.openRouter.models,
});
const emailTranslator = config.status.openRouterConfigured
  ? createCachedEmailTranslator(
      db,
      createOpenRouterEmailTranslator(openRouterClient, {
        models: config.openRouter.models,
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
const scanService = createScanService({ db, collectorRegistry, analyzer, notifier });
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
