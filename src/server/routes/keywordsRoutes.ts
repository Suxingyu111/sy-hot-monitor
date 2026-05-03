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

    res.json(topicId ? keywords.listByTopic(topicId) : keywords.list());
  });

  router.post('/', (req, res) => {
    const body = req.body ?? {};
    const topicId = requiredString(body.topicId) || undefined;
    const value = requiredString(body.value);
    const matchMode = parseEnum(body.matchMode, matchModes, 'semantic');
    const enabled = body.enabled === undefined ? true : body.enabled;

    if (!value) {
      sendValidationError(res);
      return;
    }

    if (!matchMode || typeof enabled !== 'boolean') {
      sendValidationError(res, validationMessages.invalid);
      return;
    }

    const keyword = keywords.create({
      topicId,
      value,
      matchMode,
      enabled,
    });

    res.status(201).json(keyword);
  });

  router.patch('/:id', (req, res) => {
    const enabled = req.body?.enabled;

    if (typeof enabled !== 'boolean') {
      sendValidationError(res, validationMessages.invalid);
      return;
    }

    const keyword = keywords.update(req.params.id, { enabled });

    if (!keyword) {
      res.status(404).json({
        error: { code: 'NOT_FOUND', message: '关键词不存在' },
      });
      return;
    }

    res.json(keyword);
  });

  return router;
}
