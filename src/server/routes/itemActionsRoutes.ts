import { Router, type Response } from 'express';
import type {
  UserActionKind,
  UserActionTargetType,
} from '../../shared/types.js';
import type { AppDatabase } from '../storage/database.js';
import { createUserActionsRepository } from '../storage/userActionsRepository.js';

const targetTypes = ['raw_item', 'event'] as const satisfies readonly UserActionTargetType[];
const actions = ['read', 'saved', 'ignored'] as const satisfies readonly UserActionKind[];

function isTargetType(value: string): value is UserActionTargetType {
  return targetTypes.includes(value as UserActionTargetType);
}

function isAction(value: string): value is UserActionKind {
  return actions.includes(value as UserActionKind);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function validationError(res: Response): void {
  res.status(400).json({
    error: { code: 'VALIDATION_ERROR', message: '动作参数无效' },
  });
}

export function createItemActionsRoutes(db: AppDatabase) {
  const router = Router();
  const userActions = createUserActionsRepository(db);

  router.patch('/:targetType/:targetId/:action', (req, res) => {
    const { targetType, targetId, action } = req.params;
    const enabled = isRecord(req.body) ? req.body.enabled : undefined;

    if (
      !isTargetType(targetType) ||
      !isAction(action) ||
      targetId.trim().length === 0 ||
      typeof enabled !== 'boolean'
    ) {
      validationError(res);
      return;
    }

    res.json({
      targetType,
      targetId,
      actionState: userActions.setAction({
        targetType,
        targetId,
        action,
        enabled,
      }),
    });
  });

  return router;
}
