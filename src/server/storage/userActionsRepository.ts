import type {
  UserActionKind,
  UserActionState,
  UserActionTargetType,
} from '../../shared/types.js';
import { createId, nowIso, type AppDatabase } from './database.js';

export interface SetUserActionInput {
  targetType: UserActionTargetType;
  targetId: string;
  action: UserActionKind;
  enabled: boolean;
}

interface UserActionRow {
  target_id: string;
  action: UserActionKind;
}

function defaultState(): UserActionState {
  return {
    read: false,
    saved: false,
    ignored: false,
  };
}

function addTargetIdFilter(
  params: Record<string, unknown>,
  targetIds: readonly string[],
): string {
  return targetIds
    .map((targetId, index) => {
      const key = `targetId${index}`;
      params[key] = targetId;
      return `@${key}`;
    })
    .join(', ');
}

export function createUserActionsRepository(db: AppDatabase) {
  const upsertAction = db.prepare(
    `INSERT INTO item_user_actions (
      id,
      target_type,
      target_id,
      action,
      created_at,
      updated_at
    ) VALUES (
      @id,
      @targetType,
      @targetId,
      @action,
      @createdAt,
      @updatedAt
    )
    ON CONFLICT(target_type, target_id, action)
    DO UPDATE SET
      updated_at = excluded.updated_at`,
  );
  const deleteAction = db.prepare(
    `DELETE FROM item_user_actions
    WHERE target_type = @targetType
      AND target_id = @targetId
      AND action = @action`,
  );

  function statesForTargets(
    targetType: UserActionTargetType,
    targetIds: string[],
  ): Map<string, UserActionState> {
    if (targetIds.length === 0) {
      return new Map();
    }

    const states = new Map<string, UserActionState>(
      targetIds.map((targetId) => [targetId, defaultState()]),
    );
    const params: Record<string, unknown> = { targetType };
    const targetIdFilter = addTargetIdFilter(params, targetIds);
    const rows = db
      .prepare(
        `SELECT
          target_id,
          action
        FROM item_user_actions
        WHERE target_type = @targetType
          AND target_id IN (${targetIdFilter})`,
      )
      .all(params) as UserActionRow[];

    for (const row of rows) {
      const state = states.get(row.target_id);
      if (state) {
        state[row.action] = true;
      }
    }

    return states;
  }

  return {
    setAction(input: SetUserActionInput): UserActionState {
      if (input.enabled) {
        const timestamp = nowIso();
        upsertAction.run({
          id: createId('action'),
          targetType: input.targetType,
          targetId: input.targetId,
          action: input.action,
          createdAt: timestamp,
          updatedAt: timestamp,
        });
      } else {
        deleteAction.run(input);
      }

      const state = statesForTargets(input.targetType, [input.targetId]).get(input.targetId);
      if (!state) {
        throw new Error('User action state could not be loaded');
      }

      return state;
    },

    statesForTargets,
  };
}
