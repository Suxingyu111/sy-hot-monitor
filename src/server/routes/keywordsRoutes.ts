import { Router } from 'express';
import type { Keyword } from '../../shared/types.js';
import type { AppDatabase } from '../storage/database.js';
import { createKeywordsRepository } from '../storage/keywordsRepository.js';

const validationError = {
  error: { code: 'VALIDATION_ERROR', message: '字段不能为空' },
};

function requiredString(value: unknown): string {
  return String(value ?? '').trim();
}

export function createKeywordsRoutes(db: AppDatabase) {
  const router = Router();
  const keywords = createKeywordsRepository(db);

  router.get('/', (req, res) => {
    const topicId =
      typeof req.query.topicId === 'string' ? req.query.topicId.trim() : '';

    if (!topicId) {
      res.status(400).json(validationError);
      return;
    }

    res.json(keywords.listByTopic(topicId));
  });

  router.post('/', (req, res) => {
    const body = req.body ?? {};
    const topicId = requiredString(body.topicId);
    const value = requiredString(body.value);
    const rawMatchMode = requiredString(body.matchMode);
    const matchMode = (rawMatchMode || 'semantic') as Keyword['matchMode'];

    if (!topicId || !value) {
      res.status(400).json(validationError);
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
