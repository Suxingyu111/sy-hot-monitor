import { Router } from 'express';
import { createTopicsRepository } from '../storage/topicsRepository.js';
import type { AppDatabase } from '../storage/database.js';
import {
  parsePositiveInteger,
  requiredString,
  sendValidationError,
  validationMessages,
} from './validation.js';

export function createTopicsRoutes(db: AppDatabase) {
  const router = Router();
  const topics = createTopicsRepository(db);

  router.get('/', (_req, res) => {
    res.json(topics.list());
  });

  router.post('/', (req, res) => {
    const body = req.body ?? {};
    const name = requiredString(body.name);
    const scanIntervalMinutes = parsePositiveInteger(
      body.scanIntervalMinutes,
      120,
    );

    if (!name) {
      sendValidationError(res);
      return;
    }

    if (scanIntervalMinutes === undefined) {
      sendValidationError(res, validationMessages.invalid);
      return;
    }

    const topic = topics.create({
      name,
      description: requiredString(body.description),
      scanIntervalMinutes,
      enabled: body.enabled !== false,
    });

    res.status(201).json(topic);
  });

  return router;
}
