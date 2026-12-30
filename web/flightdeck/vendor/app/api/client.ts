import {
  API_PREFIX,
  ErrorResponseSchema,
  type EndpointDefinition,
  type ErrorResponse,
} from '@flightdeck/contracts';
import type { z } from 'zod';

type Field<E, K extends string> =
  E extends Record<K, infer S extends z.ZodTypeAny>
    ? { [P in K]: z.input<S> }
    : { [P in K]?: never };
type Query<E> = E extends { query: infer S extends z.ZodTypeAny }
  ? z.input<S>
  : never;
export type ApiOptions<E extends EndpointDefinition> = Field<E, 'params'> &
  Field<E, 'body'> & {
    query?: Query<E>;
    headers?: HeadersInit;
    signal?: AbortSignal;
  };

export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly response: ErrorResponse,
    readonly retryAfterMs?: number,
  ) {
    super(response.error.message);
    this.name = 'ApiError';
  }
}

function retryAfterMs(value: string | null | undefined) {
  if (!value?.trim()) return undefined;
  const seconds = Number(value);
  if (Number.isFinite(seconds))
    return seconds >= 0 ? seconds * 1000 : undefined;
  const date = Date.parse(value);
  return Number.isFinite(date) ? Math.max(0, date - Date.now()) : undefined;
}

export async function apiCall<E extends EndpointDefinition>(
  endpoint: E,
  ...args: Record<never, never> extends ApiOptions<E>
    ? [options?: ApiOptions<E>]
    : [options: ApiOptions<E>]
): Promise<z.output<E['response']>> {
  const options = (args[0] ?? {}) as {
    params?: unknown;
    query?: unknown;
    body?: unknown;
    headers?: HeadersInit;
    signal?: AbortSignal;
  };
  const params = endpoint.params?.parse(options.params) as
    | Record<string, unknown>
    | undefined;
  const path = endpoint.path.replace(
    /:([A-Za-z_][A-Za-z0-9_]*)/g,
    (_match, key: string) => {
      if (params?.[key] === undefined)
        throw new Error(`Missing path parameter: ${key}`);
      return encodeURIComponent(String(params[key]));
    },
  );
  const query = endpoint.query?.parse(options.query ?? {}) as
    | Record<string, unknown>
    | undefined;
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(query ?? {})) {
    const supplied = (options.query as Record<string, unknown> | undefined)?.[
      key
    ];
    const wireValue = supplied === undefined ? value : supplied;
    if (wireValue === undefined) continue;
    for (const item of Array.isArray(wireValue) ? wireValue : [wireValue])
      search.append(key, String(item));
  }
  const body: unknown = endpoint.body?.parse(options.body);
  const headers = new Headers(options.headers);
  headers.set('Accept', 'application/json');
  if (body !== undefined) headers.set('Content-Type', 'application/json');
  const response = await fetch(
    `${API_PREFIX}${path}${search.size ? '?' + search.toString() : ''}`,
    {
      method: endpoint.method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: options.signal,
    },
  );
  const payload: unknown =
    response.ok && response.headers.get('content-type')?.includes('text/csv')
      ? await response.text()
      : await response.json().catch((error: unknown) => {
          if (response.status === 503) return undefined;
          throw error;
        });
  if (!response.ok) {
    const parsed = ErrorResponseSchema.safeParse(payload);
    const error = parsed.success
      ? parsed.data
      : response.status === 503
        ? {
            error: {
              code: 'internal' as const,
              message: 'Service is preparing. Please retry shortly.',
            },
          }
        : ErrorResponseSchema.parse(payload);
    throw new ApiError(
      response.status,
      error,
      retryAfterMs(response.headers?.get('Retry-After')),
    );
  }
  return endpoint.response.parse(payload) as z.output<E['response']>;
}
