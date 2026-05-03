import { Router } from 'express';
import { getServerConfig } from '../config/env.js';

export function createConfigRoutes() {
  const router = Router();

  router.get('/status', (_req, res) => {
    res.json(getServerConfig().status);
  });

  return router;
}
