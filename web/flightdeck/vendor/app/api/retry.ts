import { ApiError } from './client';

const unavailable = (error: unknown): error is ApiError =>
  error instanceof ApiError && error.status === 503;

export function retryPolicy(otherRetries: number) {
  return {
    retry: (failures: number, error: Error) =>
      unavailable(error)
        ? failures < 3 && (error.retryAfterMs ?? 0) <= 10_000
        : failures < otherRetries,
    retryDelay: (failures: number, error: Error) =>
      unavailable(error)
        ? Math.max(
            Math.min(4_000 * 2 ** failures, 10_000),
            error.retryAfterMs ?? 0,
          )
        : Math.min(1_000 * 2 ** failures, 30_000),
  };
}
