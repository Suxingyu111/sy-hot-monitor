import { Router } from 'express';
import { createTopicsRepository } from '../storage/topicsRepository.js';
import type { AppDatabase } from '../storage/database.js';

const validationError = {
  error: { code: 'VALIDATION_ERROR', message: '字段不能为空' },
};

function requiredString(value: unknown): string {
  return String(value ?? '').trim();
}

export function createTopicsRoutes(db: AppDatabase) {
  const router = Router();
  const topics = createTopicsRepository(db);

  router.get('/', (_req, res) => {
    res.json(topics.list());
  });

  router.post('/', (req, res) => {
    const body = req.body ?? {};
    const name = requiredString(body.name);

    if (!name) {
      res.status(400).json(validationError);
      return;
    }

    const topic = topics.create({
      name,
      description: requiredString(body.description),
      scanIntervalMinutes: Number(body.scanIntervalMinutes ?? 120),
      enabled: body.enabled !== false,
    });

    res.status(201).json(topic);
  });

  return router;
}
