#!/usr/bin/env node

type HttpMethod = 'GET' | 'POST';

const DEFAULT_API_URL = 'http://127.0.0.1:3001';

function getApiBaseUrl(): string {
  return (process.env.AI_HOT_MONITOR_API_URL ?? DEFAULT_API_URL).replace(
    /\/+$/,
    '',
  );
}

function getRequest(command: string | undefined): {
  method: HttpMethod;
  path: string;
} {
  switch (command ?? 'latest') {
    case 'latest':
      return { method: 'GET', path: '/api/events' };
    case 'scan':
      return { method: 'POST', path: '/api/scans' };
    case 'report':
      return { method: 'GET', path: '/api/reports/latest' };
    case 'topics':
      return { method: 'GET', path: '/api/topics' };
    default:
      throw new Error(
        `未知命令：${command}。可用命令：latest、scan、report、topics。`,
      );
  }
}

async function readJson(response: Response): Promise<unknown> {
  const text = await response.text();

  if (!text) {
    return null;
  }

  return JSON.parse(text);
}

function getErrorMessage(status: number, payload: unknown): string {
  if (
    payload &&
    typeof payload === 'object' &&
    'error' in payload &&
    payload.error &&
    typeof payload.error === 'object' &&
    'message' in payload.error &&
    typeof payload.error.message === 'string'
  ) {
    return payload.error.message;
  }

  return `HTTP ${status}`;
}

async function main() {
  const request = getRequest(process.argv[2]);
  const response = await fetch(`${getApiBaseUrl()}${request.path}`, {
    method: request.method,
  });
  const payload = await readJson(response);

  if (!response.ok) {
    throw new Error(getErrorMessage(response.status, payload));
  }

  process.stdout.write(`${JSON.stringify(payload, null, 2)}\n`);
}

main().catch((error: unknown) => {
  const message = error instanceof Error ? error.message : String(error);
  process.stderr.write(`${message}\n`);
  process.exitCode = 1;
});
