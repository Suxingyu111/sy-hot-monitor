export type SortDirection = 'asc' | 'desc';

export function parseBooleanQuery(value: unknown): boolean | undefined {
  if (value === 'true') return true;
  if (value === 'false') return false;
  return undefined;
}

export function parseCsvEnum<T extends string>(
  value: unknown,
  allowed: readonly T[],
): T[] | undefined {
  if (typeof value !== 'string') {
    return undefined;
  }

  const allowedSet = new Set<string>(allowed);
  const values = value
    .split(',')
    .map((item) => item.trim())
    .filter((item): item is T => allowedSet.has(item));

  return values.length > 0 ? values : undefined;
}

export function parseDirection(value: unknown): SortDirection {
  return value === 'asc' ? 'asc' : 'desc';
}

export function parseFiniteNumber(value: unknown): number | undefined {
  if (typeof value !== 'string' || !value.trim()) {
    return undefined;
  }

  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : undefined;
}

export function parseIntegerLimit(
  value: unknown,
  { fallback, max }: { fallback: number; max: number },
): number {
  const parsed = Number(value ?? fallback);

  if (!Number.isFinite(parsed) || !Number.isInteger(parsed) || parsed < 1) {
    return fallback;
  }

  return Math.min(parsed, max);
}

export function parseIntegerOffset(value: unknown): number {
  const parsed = Number(value ?? 0);

  if (!Number.isFinite(parsed) || !Number.isInteger(parsed) || parsed < 0) {
    return 0;
  }

  return parsed;
}

export function parseIsoDateQuery(value: unknown): string | undefined {
  if (typeof value !== 'string' || !value.trim()) {
    return undefined;
  }

  return Number.isFinite(Date.parse(value)) ? value : undefined;
}

export function parseQueryText(value: unknown): string | undefined {
  if (typeof value !== 'string') {
    return undefined;
  }

  const trimmed = value.trim();
  return trimmed ? trimmed : undefined;
}

export function parseSort<T extends string>(
  value: unknown,
  allowed: readonly T[],
  fallback: T,
): T {
  if (typeof value !== 'string') {
    return fallback;
  }

  return allowed.includes(value as T) ? (value as T) : fallback;
}
