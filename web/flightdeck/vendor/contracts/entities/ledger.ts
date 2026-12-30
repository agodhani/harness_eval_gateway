import { z } from 'zod';
import * as ids from '../ids';
import { ActorSchema } from '../common';
import { DecisionSchema } from './inflight';
export const LEDGER_SUBJECT_TYPES = [
  'run',
  'ticket',
  'approval',
  'changeset',
  'policy',
  'context_rule',
  'claim',
  'overlap',
  'deploy',
  'incident',
  'agent',
  'system',
] as const;
export const LedgerSubjectTypeSchema = z.enum(LEDGER_SUBJECT_TYPES);
export type LedgerSubjectType = z.infer<typeof LedgerSubjectTypeSchema>;
export const LedgerSubjectSchema = z.object({
  type: LedgerSubjectTypeSchema,
  id: z.string(),
});
export type LedgerSubject = z.infer<typeof LedgerSubjectSchema>;
export const LEDGER_EVENT_TYPES = [
  'run.created',
  'run.state_changed',
  'run.dispatched',
  'run.queued',
  'plan.submitted',
  'plan.approved',
  'action.decided',
  'action.reported',
  'action.protocol_violation',
  'taint.set',
  'approval.requested',
  'approval.granted',
  'approval.rejected',
  'cost.reported',
  'progress.reported',
  'breaker.tripped',
  'budget.extended',
  'budget.threshold_crossed',
  'budget.updated',
  'billing.imported',
  'claim.created',
  'claim.released',
  'overlap.detected',
  'overlap.resolved',
  'changeset.submitted',
  'gate.evaluated',
  'lane.assigned',
  'review.assigned',
  'review.submitted',
  'changeset.merged',
  'changeset.reverted',
  'deploy.recorded',
  'incident.opened',
  'context_rule.proposed',
  'context_rule.accepted',
  'policy.activated',
  'ticket.updated',
  'readiness.computed',
  'ledger.genesis',
] as const;
export const LedgerEntrySchema = z.object({
  seq: z.number().int().nonnegative(),
  at: ids.IsoDateTimeSchema,
  actor: ActorSchema,
  type: z.string(),
  subject: LedgerSubjectSchema,
  payload: z.record(z.unknown()),
  policyVersion: z.number(),
  prevHash: z.string().regex(/^[a-f0-9]{64}$/),
  hash: z.string().regex(/^[a-f0-9]{64}$/),
  sig: z.string(),
});
export type LedgerEntry = z.infer<typeof LedgerEntrySchema>;
export const RunTimelineItemSchema = z.object({
  seq: z.number().int().nonnegative(),
  at: ids.IsoDateTimeSchema,
  type: z.string(),
  actor: ActorSchema,
  summary: z.string(),
  decision: DecisionSchema.optional(),
  sigValid: z.boolean().optional(),
});
export type RunTimelineItem = z.infer<typeof RunTimelineItemSchema>;
export const ALERT_KINDS = [
  'budget',
  'taint_hold',
  'overlap',
  'breaker',
  'gate_bounce',
  'reviewer_overload',
  'incident',
  'rule_proposed',
  'error_spike',
  'latency_slo',
  'quota_exhaustion',
  'cost_anomaly',
  'compaction_storm',
] as const;
export const AlertKindSchema = z.enum(ALERT_KINDS);
export type AlertKind = z.infer<typeof AlertKindSchema>;
export const ALERT_SEVERITIES = ['info', 'warn', 'critical'] as const;
export const AlertSeveritySchema = z.enum(ALERT_SEVERITIES);
export type AlertSeverity = z.infer<typeof AlertSeveritySchema>;
export const AlertSchema = z.object({
  id: ids.AlertIdSchema,
  kind: AlertKindSchema,
  severity: AlertSeveritySchema,
  title: z.string(),
  runId: ids.RunIdSchema.optional(),
  subjectRef: LedgerSubjectSchema,
  createdAt: ids.IsoDateTimeSchema,
  resolvedAt: ids.IsoDateTimeSchema.optional(),
});
export type Alert = z.infer<typeof AlertSchema>;
