import { Router } from 'express';
import type { Keyword } from '../../shared/types.js';
import type { AppDatabase } from '../storage/database.js';
import { createKeywordsRepository } from '../storage/keywordsRepository.js';
import {
  parseEnum,
  requiredString,
  sendValidationError,
  validationMessages,
} from './validation.js';

const matchModes = [
  'exact',
  'semantic',
] as const satisfies readonly Keyword['matchMode'][];

export function createKeywordsRoutes(db: AppDatabase) {
  const router = Router();
  const keywords = createKeywordsRepository(db);

  router.get('/', (req, res) => {
    const topicId =
      typeof req.query.topicId === 'string' ? req.query.topicId.trim() : '';

    if (!topicId) {
      sendValidationError(res);
      return;
    }

    res.json(keywords.listByTopic(topicId));
  });

  router.post('/', (req, res) => {
    const body = req.body ?? {};
    const topicId = requiredString(body.topicId);
    const value = requiredString(body.value);
    const matchMode = parseEnum(body.matchMode, matchModes, 'semantic');

    if (!topicId || !value) {
      sendValidationError(res);
      return;
    }

    if (!matchMode) {
      sendValidationError(res, validationMessages.invalid);
      return;
    }

    const keyword = keywords.create({
      topicId,
      value,
      matchMode,
      enabled: body.enabled !== false,
    });

    res.status(201).json(keyword);
  });

  return router;
}
