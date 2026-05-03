import type { Response } from 'express';

export const validationMessages = {
  required: '字段不能为空',
  invalid: '字段不合法',
} as const;

export function requiredString(value: unknown): string {
  return String(value ?? '').trim();
}

export function validationError(message: string = validationMessages.required) {
  return {
    error: { code: 'VALIDATION_ERROR', message },
  };
}

export function sendValidationError(
  res: Response,
  message: string = validationMessages.required,
) {
  res.status(400).json(validationError(message));
}

export function parsePositiveInteger(
  value: unknown,
  fallback: number,
): number | undefined {
  const parsed = Number(value ?? fallback);

  if (!Number.isFinite(parsed) || !Number.isInteger(parsed) || parsed <= 0) {
    return undefined;
  }

  return parsed;
}

export function parseEnum<T extends string>(
  value: unknown,
  allowedValues: readonly T[],
  fallback?: T,
): T | undefined {
  const raw = requiredString(value);

  if (!raw) {
    return fallback;
  }

  return allowedValues.includes(raw as T) ? (raw as T) : undefined;
}
