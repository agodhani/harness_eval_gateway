import type { RunState } from './entities/work';
export const RUN_INITIAL_STATE = 'preflight' as const;
export const TERMINAL_RUN_STATES = ['abandoned', 'reverted'] as const;
export const RUN_TRANSITIONS: Record<RunState, readonly RunState[]> = {
  preflight: ['queued_for_runway', 'blocked', 'dispatched', 'abandoned'],
  queued_for_runway: ['dispatched', 'blocked', 'abandoned'],
  blocked: ['preflight', 'abandoned'],
  dispatched: ['planning', 'paused', 'abandoned'],
  planning: ['awaiting_plan_approval', 'executing', 'paused', 'abandoned'],
  awaiting_plan_approval: ['executing', 'planning', 'abandoned'],
  executing: ['paused', 'submitted', 'abandoned'],
  paused: ['executing', 'abandoned'],
  submitted: ['landing'],
  landing: ['bounced', 'in_review', 'auto_merge_pending'],
  bounced: ['executing', 'abandoned'],
  in_review: ['merged', 'executing', 'abandoned'],
  auto_merge_pending: ['merged', 'in_review'],
  merged: ['deployed', 'reverted'],
  deployed: ['reverted'],
  abandoned: [],
  reverted: [],
};
export function canTransition(from: RunState, to: RunState): boolean {
  return RUN_TRANSITIONS[from].includes(to);
}
