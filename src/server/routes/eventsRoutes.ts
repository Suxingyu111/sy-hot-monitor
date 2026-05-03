import { Router } from 'express';
import type { AppDatabase } from '../storage/database.js';
import { createEventsRepository } from '../storage/eventsRepository.js';

function parseLimit(value: unknown): number {
  const parsed = Number(value ?? 50);

  if (!Number.isFinite(parsed) || !Number.isInteger(parsed) || parsed < 1) {
    return 50;
  }

  return Math.min(parsed, 100);
}

export function createEventsRoutes(db: AppDatabase) {
  const router = Router();
  const events = createEventsRepository(db);

  router.get('/', (req, res) => {
    const limit = parseLimit(req.query.limit);
    res.json({ items: events.list({ limit }) });
  });

  router.get('/:id', (req, res) => {
    const event = events.getById(req.params.id);

    if (!event) {
      res
        .status(404)
        .json({ error: { code: 'EVENT_NOT_FOUND', message: '热点事件不存在' } });
      return;
    }

    res.json(event);
  });

  return router;
}
