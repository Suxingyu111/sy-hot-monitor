import { Router } from 'express';
import type { SourceConfig } from '../../shared/types.js';
import type { AppDatabase } from '../storage/database.js';
import { createSourcesRepository } from '../storage/sourcesRepository.js';
import {
  parseEnum,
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

export function createSourcesRoutes(db: AppDatabase) {
  const router = Router();
  const sources = createSourcesRepository(db);

  router.get('/', (_req, res) => {
    res.json(sources.list());
  });

  router.post('/', (req, res) => {
    const body = req.body ?? {};
    const name = requiredString(body.name);
    const rawType = requiredString(body.type);
    const url = requiredString(body.url);
    const rawAuthorityLevel = requiredString(body.authorityLevel);
    const type = parseEnum(rawType, sourceTypes);
    const authorityLevel = parseEnum(rawAuthorityLevel, authorityLevels);

    if (!name || !rawType || !url || !rawAuthorityLevel) {
      sendValidationError(res);
      return;
    }

    if (!type || !authorityLevel) {
      sendValidationError(res, validationMessages.invalid);
      return;
    }

    const source = sources.create({
      name,
      type: type as SourceConfig['type'],
      url,
      authorityLevel: authorityLevel as SourceConfig['authorityLevel'],
      enabled: body.enabled !== false,
    });

    res.status(201).json(source);
  });

  return router;
}
