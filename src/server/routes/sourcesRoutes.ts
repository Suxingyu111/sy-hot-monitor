import { Router } from 'express';
import type { SourceConfig } from '../../shared/types.js';
import type { AppDatabase } from '../storage/database.js';
import { createSourcesRepository } from '../storage/sourcesRepository.js';

const validationError = {
  error: { code: 'VALIDATION_ERROR', message: '字段不能为空' },
};

function requiredString(value: unknown): string {
  return String(value ?? '').trim();
}

export function createSourcesRoutes(db: AppDatabase) {
  const router = Router();
  const sources = createSourcesRepository(db);

  router.get('/', (_req, res) => {
    res.json(sources.list());
  });

  router.post('/', (req, res) => {
    const body = req.body ?? {};
    const name = requiredString(body.name);
    const type = requiredString(body.type);
    const url = requiredString(body.url);
    const authorityLevel = requiredString(body.authorityLevel);

    if (!name || !type || !url || !authorityLevel) {
      res.status(400).json(validationError);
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
