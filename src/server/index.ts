import { createApp } from './app.js';
import {
  createOpenRouterAnalyzer,
  createOpenRouterClient,
} from './analysis/openRouterAnalyzer.js';
import {
  createTavilyClient,
  createTavilyCollector,
} from './collector/tavilyCollector.js';
import { createCollectorRegistry } from './collector/collectorRegistry.js';
import { createGitHubCollector } from './collector/githubCollector.js';
import { createHackerNewsCollector } from './collector/hackerNewsCollector.js';
import { createRssCollector } from './collector/rssCollector.js';
import { getServerConfig, loadDotenv } from './config/env.js';
import {
  createEmailNotifier,
  createSmtpTransporter,
} from './notifications/emailNotifier.js';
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
  console.warn('TAVILY_API_KEY 未配置，扫描会失败直到配置完成');
}

if (!config.status.openRouterConfigured) {
  console.warn('OPENROUTER_API_KEY 未配置，扫描会失败直到配置完成');
}

if (!config.status.githubConfigured) {
  console.warn('GITHUB_TOKEN 未配置，GitHub 来源会使用未认证请求或受限于公共 API 限额');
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
const tavilyCollector = createTavilyCollector(
  createTavilyClient(config.tavily.apiKey ?? ''),
);
const collectorRegistry = createCollectorRegistry([
  rssCollector,
  githubCollector,
  hackerNewsCollector,
  tavilyCollector,
]);
const analyzer = createOpenRouterAnalyzer(
  createOpenRouterClient({
    apiKey: config.openRouter.apiKey ?? '',
    siteUrl: config.openRouter.siteUrl,
    siteName: config.openRouter.siteName,
  }),
  { models: config.openRouter.models },
);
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
