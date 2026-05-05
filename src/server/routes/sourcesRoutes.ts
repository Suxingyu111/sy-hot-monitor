import { Router } from 'express';
import type { SourceConfig } from '../../shared/types.js';
import { isRssFeedUrlBasicallySafe } from '../security/safeUrl.js';
import type { AppDatabase } from '../storage/database.js';
import {
  createSourcesRepository,
  type SourceHealthFilter,
  type SourceListSort,
} from '../storage/sourcesRepository.js';
import {
  parseBooleanQuery,
  parseCsvEnum,
  parseDirection,
  parseQueryText,
  parseSort,
} from './queryParsing.js';
import {
  parseEnum,
  parsePositiveInteger,
  requiredString,
  sendValidationError,
  validationMessages,
} from './validation.js';

const sourceTypes = [
  'official',
  'community',
  'search',
] as const satisfies readonly SourceConfig['type'][];
const authorityLevels = [
  'official',
  'trusted',
  'community',
] as const satisfies readonly SourceConfig['authorityLevel'][];
const sourcePlatforms = [
  'rss',
  'github',
  'hacker_news',
  'tavily',
  'x',
  'search_rss',
  'searxng',
  'duckduckgo_lite',
  'sogou_weixin',
  'bilibili',
  'weibo_hot',
] as const satisfies readonly SourceConfig['platform'][];
const sourceHealthFilters = [
  'error',
  'healthy',
  'never_success',
] as const satisfies readonly SourceHealthFilter[];
const sourceSorts = [
  'created',
  'name',
  'platform',
  'scanInterval',
  'lastSuccess',
  'errorCount',
  'enabled',
] as const satisfies readonly SourceListSort[];

function optionalJsonObject(value: unknown): Record<string, unknown> | undefined {
  if (value === undefined) return undefined;
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : undefined;
}

function isValidRssSourceUrlConfig(
  platform: SourceConfig['platform'],
  url: string,
  configJson: Record<string, unknown> | undefined,
): boolean {
  if (platform !== 'rss') {
    return true;
  }

  if (!isRssFeedUrlBasicallySafe(url)) {
    return false;
  }

  const feedUrl = configJson?.feedUrl;
  return typeof feedUrl === 'string' ? isRssFeedUrlBasicallySafe(feedUrl) : true;
}

export function createSourcesRoutes(db: AppDatabase) {
  const router = Router();
  const sources = createSourcesRepository(db);

  router.get('/', (req, res) => {
    res.json(
      sources.list({
        query: parseQueryText(req.query.q),
        platform: parseCsvEnum(req.query.platform, sourcePlatforms),
        type: parseCsvEnum(req.query.type, sourceTypes),
        authorityLevel: parseCsvEnum(req.query.authorityLevel, authorityLevels),
        enabled: parseBooleanQuery(req.query.enabled),
        health: parseCsvEnum(req.query.health, sourceHealthFilters)?.[0],
        sort: parseSort(req.query.sort, sourceSorts, 'created'),
        direction: req.query.direction === undefined
          ? undefined
          : parseDirection(req.query.direction),
      }),
    );
  });

  router.post('/', (req, res) => {
    const body = req.body ?? {};
    const name = requiredString(body.name);
    const rawType = requiredString(body.type);
    const url = requiredString(body.url);
    const rawAuthorityLevel = requiredString(body.authorityLevel);
    const platform = parseEnum(body.platform, sourcePlatforms, 'tavily');
    const type = parseEnum(rawType, sourceTypes);
    const authorityLevel = parseEnum(rawAuthorityLevel, authorityLevels);
    const scanIntervalMinutes =
      body.scanIntervalMinutes === null
        ? undefined
        : parsePositiveInteger(body.scanIntervalMinutes, 60);
    const configJson = optionalJsonObject(body.configJson);
    const enabled = body.enabled === undefined ? true : body.enabled;

    if (!name || !rawType || !url || !rawAuthorityLevel) {
      sendValidationError(res);
      return;
    }

    if (
      !type ||
      !platform ||
      !authorityLevel ||
      scanIntervalMinutes === undefined ||
      typeof enabled !== 'boolean' ||
      (body.configJson !== undefined && configJson === undefined)
    ) {
      sendValidationError(res, validationMessages.invalid);
      return;
    }

    if (
      !isValidRssSourceUrlConfig(
        platform as SourceConfig['platform'],
        url,
        configJson,
      )
    ) {
      sendValidationError(res, validationMessages.invalid);
      return;
    }

    const source = sources.create({
      name,
      type: type as SourceConfig['type'],
      platform: platform as SourceConfig['platform'],
      url,
      authorityLevel: authorityLevel as SourceConfig['authorityLevel'],
      scanIntervalMinutes,
      configJson,
      enabled,
    });

    res.status(201).json(source);
  });

  router.patch('/:id', (req, res) => {
    const body = req.body ?? {};
    const input: Parameters<typeof sources.update>[1] = {};

    if (body.name !== undefined) {
      const name = requiredString(body.name);
      if (!name) {
        sendValidationError(res);
        return;
      }
      input.name = name;
    }

    if (body.type !== undefined) {
      const type = parseEnum(body.type, sourceTypes);
      if (!type) {
        sendValidationError(res, validationMessages.invalid);
        return;
      }
      input.type = type;
    }

    if (body.platform !== undefined) {
      const platform = parseEnum(body.platform, sourcePlatforms);
      if (!platform) {
        sendValidationError(res, validationMessages.invalid);
        return;
      }
      input.platform = platform;
    }

    if (body.url !== undefined) {
      const url = requiredString(body.url);
      if (!url) {
        sendValidationError(res);
        return;
      }
      input.url = url;
    }

    if (body.authorityLevel !== undefined) {
      const authorityLevel = parseEnum(body.authorityLevel, authorityLevels);
      if (!authorityLevel) {
        sendValidationError(res, validationMessages.invalid);
        return;
      }
      input.authorityLevel = authorityLevel;
    }

    if (body.scanIntervalMinutes !== undefined) {
      const scanIntervalMinutes =
        body.scanIntervalMinutes === null
          ? undefined
          : parsePositiveInteger(body.scanIntervalMinutes, 60);
      if (scanIntervalMinutes === undefined) {
        sendValidationError(res, validationMessages.invalid);
        return;
      }
      input.scanIntervalMinutes = scanIntervalMinutes;
    }

    if (body.configJson !== undefined) {
      const configJson = optionalJsonObject(body.configJson);
      if (configJson === undefined) {
        sendValidationError(res, validationMessages.invalid);
        return;
      }
      input.configJson = configJson;
    }

    if (body.enabled !== undefined) {
      if (typeof body.enabled !== 'boolean') {
        sendValidationError(res, validationMessages.invalid);
        return;
      }
      input.enabled = body.enabled;
    }

    const existingSource = sources.list().find((source) => source.id === req.params.id);

    if (!existingSource) {
      res.status(404).json({
        error: { code: 'NOT_FOUND', message: '来源不存在' },
      });
      return;
    }

    if (
      !isValidRssSourceUrlConfig(
        input.platform ?? existingSource.platform,
        input.url ?? existingSource.url,
        input.configJson ?? existingSource.configJson,
      )
    ) {
      sendValidationError(res, validationMessages.invalid);
      return;
    }

    const source = sources.update(req.params.id, input);

    if (!source) {
      res.status(404).json({
        error: { code: 'NOT_FOUND', message: '来源不存在' },
      });
      return;
    }

    res.json(source);
  });

  return router;
}
