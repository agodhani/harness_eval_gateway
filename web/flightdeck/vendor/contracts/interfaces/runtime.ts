import type { IdPrefix } from '../ids';
export interface Clock {
  now(): Date;
}
export interface IdGenerator {
  next(prefix: IdPrefix): string;
}
export interface Logger {
  debug(message: string, meta?: Record<string, unknown>): void;
  info(message: string, meta?: Record<string, unknown>): void;
  warn(message: string, meta?: Record<string, unknown>): void;
  error(message: string, meta?: Record<string, unknown>): void;
}
