import { IncomingMessage, ServerResponse } from 'node:http';
import { Readable, Writable } from 'node:stream';
import type { Express } from 'express';
import { vi } from 'vitest';

type HeaderValue = string | number | readonly string[];

interface TestResponse {
  body: unknown;
  headers: Record<string, string | string[] | undefined>;
  status: number;
  text: string;
}

class MemorySocket extends Writable {
  readonly chunks: Buffer[] = [];

  _write(
    chunk: Buffer | string,
    _encoding: BufferEncoding,
    callback: (error?: Error | null) => void,
  ) {
    this.chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
    callback();
  }
}

class MemoryRequest implements PromiseLike<TestResponse> {
  private body: unknown;
  private readonly headers: Record<string, string> = {};
  private queryParams = new URLSearchParams();

  constructor(
    private readonly app: Express,
    private readonly method: string,
    private readonly path: string,
  ) {}

  send(body: unknown): this {
    this.body = body;
    return this;
  }

  set(name: string, value: HeaderValue): this {
    this.headers[name.toLowerCase()] = Array.isArray(value)
      ? value.join(', ')
      : String(value);
    return this;
  }

  query(params: Record<string, unknown>): this {
    for (const [key, value] of Object.entries(params)) {
      if (value === undefined) continue;
      this.queryParams.set(key, String(value));
    }
    return this;
  }

  then<TResult1 = TestResponse, TResult2 = never>(
    onfulfilled?: ((value: TestResponse) => TResult1 | PromiseLike<TResult1>) | null,
    onrejected?: ((reason: unknown) => TResult2 | PromiseLike<TResult2>) | null,
  ): PromiseLike<TResult1 | TResult2> {
    return this.execute().then(onfulfilled, onrejected);
  }

  catch<TResult = never>(
    onrejected?: ((reason: unknown) => TResult | PromiseLike<TResult>) | null,
  ): PromiseLike<TestResponse | TResult> {
    return this.execute().catch(onrejected);
  }

  private execute(): Promise<TestResponse> {
    return new Promise((resolve, reject) => {
      const serializedBody = this.body === undefined ? undefined : JSON.stringify(this.body);
      const requestUrl = this.urlWithQuery();
      const requestHeaders = {
        host: '127.0.0.1',
        ...this.headers,
      };

      if (serializedBody !== undefined) {
        requestHeaders['content-type'] ??= 'application/json';
        requestHeaders['content-length'] = String(Buffer.byteLength(serializedBody));
      }

      const req = Readable.from(
        serializedBody === undefined ? [] : [Buffer.from(serializedBody)],
      ) as
        IncomingMessage & Readable;
      req.method = this.method;
      req.url = requestUrl;
      req.headers = requestHeaders;
      req.socket = { encrypted: false } as IncomingMessage['socket'];

      const res = new ServerResponse(req);
      const socket = new MemorySocket();
      res.assignSocket(socket);

      res.on('finish', () => {
        try {
          const rawResponse = Buffer.concat(socket.chunks).toString('utf8');
          const [, rawBody = ''] = rawResponse.split(/\r?\n\r?\n/, 2);
          const contentType = String(res.getHeader('content-type') ?? '');
          const text = rawBody;
          const body = contentType.includes('application/json') && text
            ? JSON.parse(text) as unknown
            : text;

          resolve({
            body,
            headers: normalizeHeaders(res.getHeaders()),
            status: res.statusCode,
            text,
          });
        } catch (error) {
          reject(error);
        }
      });
      res.on('error', reject);

      this.app(req, res);
    });
  }

  private urlWithQuery(): string {
    const query = this.queryParams.toString();
    if (!query) return this.path;
    return this.path.includes('?') ? `${this.path}&${query}` : `${this.path}?${query}`;
  }
}

function normalizeHeaders(
  headers: ReturnType<ServerResponse['getHeaders']>,
): Record<string, string | string[] | undefined> {
  const normalized: Record<string, string | string[] | undefined> = {};
  for (const [key, value] of Object.entries(headers)) {
    if (Array.isArray(value)) {
      normalized[key.toLowerCase()] = value.map(String);
    } else if (value !== undefined) {
      normalized[key.toLowerCase()] = String(value);
    }
  }
  return normalized;
}

function request(app: Express) {
  return {
    get: (path: string) => new MemoryRequest(app, 'GET', path),
    options: (path: string) => new MemoryRequest(app, 'OPTIONS', path),
    patch: (path: string) => new MemoryRequest(app, 'PATCH', path),
    post: (path: string) => new MemoryRequest(app, 'POST', path),
  };
}

vi.mock('supertest', () => ({
  default: request,
}));
