import { Router } from 'express';
import type { AppDatabase } from '../storage/database.js';
import { createRawItemsRepository } from '../storage/rawItemsRepository.js';

function parseQuery(value: unknown): string | undefined {
  return typeof value === 'string' ? value : undefined;
}

export function createArticlesRoutes(db: AppDatabase) {
  const router = Router();
  const rawItems = createRawItemsRepository(db);

  router.get('/', (req, res) => {
    res.json({ items: rawItems.list({ query: parseQuery(req.query.q) }) });
  });

  return router;
}
