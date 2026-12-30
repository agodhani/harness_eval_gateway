import type * as e from '../entities/index';
import type { CostEventInput } from './core';
export interface TrackerAdapter {
  listTickets(): Promise<e.Ticket[]>;
  getTicket(key: string): Promise<e.Ticket | undefined>;
  comment(key: string, body: string): Promise<void>;
}
export interface ScmAdapter {
  getChangeSet(ref: string): Promise<e.ChangeSet | undefined>;
  postCheck(
    changeSetId: string,
    check: { status: e.CiStatus; summary: string },
  ): Promise<void>;
  comment(changeSetId: string, body: string): Promise<void>;
  merge(changeSetId: string): Promise<void>;
  revert(changeSetId: string): Promise<{ prUrl?: string }>;
}
export interface CiAdapter {
  status(changeSetId: string): Promise<e.CiStatus>;
  minutes(changeSetId: string): Promise<number>;
  previewUrl?(changeSetId: string): Promise<string | undefined>;
}
export interface RegistryAdapter {
  lookup(
    name: string,
    version?: string,
  ): Promise<{
    exists: boolean;
    versions: { version: string; publishedAt: string }[];
    ageDays?: number;
  }>;
}
export interface CostSource {
  events(
    since: string,
  ): AsyncIterable<CostEventInput> | Promise<CostEventInput[]>;
}
export interface Notifier {
  notify(notification: {
    to: string[];
    title: string;
    body: string;
    link?: string;
    alertId?: string;
  }): Promise<void>;
}
export interface TextModel {
  complete(
    prompt: string,
    opts?: { temperature?: number; maxTokens?: number },
  ): Promise<string>;
  readonly kind: 'ollama' | 'template';
}
