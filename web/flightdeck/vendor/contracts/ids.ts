import { z } from 'zod';
import { monotonicFactory } from 'ulid';

export const ID_PREFIX = {
  Org: 'org',
  Team: 'team',
  Person: 'person',
  Repo: 'repo',
  ServiceArea: 'area',
  Agent: 'agent',
  Ticket: 'tkt',
  Run: 'run',
  TelemetrySpan: 'span',
  Plan: 'plan',
  Claim: 'claim',
  Overlap: 'ovl',
  Action: 'act',
  Approval: 'apr',
  CostEvent: 'cost',
  ProgressEvent: 'prog',
  ChangeSet: 'cs',
  ReviewAssignment: 'rev',
  ReviewComment: 'cmt',
  Deploy: 'dep',
  Incident: 'inc',
  ContextRule: 'ctx',
  PolicyBundle: 'pol',
  Alert: 'alert',
} as const;
export type IdPrefix = (typeof ID_PREFIX)[keyof typeof ID_PREFIX];
export function idSchema(prefix: IdPrefix) {
  return z.string().regex(new RegExp(`^${prefix}_[0-9A-HJKMNP-TV-Z]{26}$`));
}
export function newId(
  prefix: IdPrefix,
  opts: { now?: number; random?: () => number } = {},
): string {
  return `${prefix}_${monotonicFactory(opts.random)(opts.now)}`;
}
export const OrgIdSchema = idSchema('org');
export type OrgId = z.infer<typeof OrgIdSchema>;
export const TeamIdSchema = idSchema('team');
export type TeamId = z.infer<typeof TeamIdSchema>;
export const PersonIdSchema = idSchema('person');
export type PersonId = z.infer<typeof PersonIdSchema>;
export const RepoIdSchema = idSchema('repo');
export type RepoId = z.infer<typeof RepoIdSchema>;
export const ServiceAreaIdSchema = idSchema('area');
export type ServiceAreaId = z.infer<typeof ServiceAreaIdSchema>;
export const AgentIdSchema = idSchema('agent');
export type AgentId = z.infer<typeof AgentIdSchema>;
export const TicketIdSchema = idSchema('tkt');
export type TicketId = z.infer<typeof TicketIdSchema>;
export const RunIdSchema = idSchema('run');
export const TelemetrySpanIdSchema = idSchema('span');
export type TelemetrySpanId = z.infer<typeof TelemetrySpanIdSchema>;
export type RunId = z.infer<typeof RunIdSchema>;
export const PlanIdSchema = idSchema('plan');
export type PlanId = z.infer<typeof PlanIdSchema>;
export const ClaimIdSchema = idSchema('claim');
export type ClaimId = z.infer<typeof ClaimIdSchema>;
export const OverlapIdSchema = idSchema('ovl');
export type OverlapId = z.infer<typeof OverlapIdSchema>;
export const ActionIdSchema = idSchema('act');
export type ActionId = z.infer<typeof ActionIdSchema>;
export const ApprovalIdSchema = idSchema('apr');
export type ApprovalId = z.infer<typeof ApprovalIdSchema>;
export const CostEventIdSchema = idSchema('cost');
export type CostEventId = z.infer<typeof CostEventIdSchema>;
export const ProgressEventIdSchema = idSchema('prog');
export type ProgressEventId = z.infer<typeof ProgressEventIdSchema>;
export const ChangeSetIdSchema = idSchema('cs');
export type ChangeSetId = z.infer<typeof ChangeSetIdSchema>;
export const ReviewAssignmentIdSchema = idSchema('rev');
export type ReviewAssignmentId = z.infer<typeof ReviewAssignmentIdSchema>;
export const ReviewCommentIdSchema = idSchema('cmt');
export type ReviewCommentId = z.infer<typeof ReviewCommentIdSchema>;
export const DeployIdSchema = idSchema('dep');
export type DeployId = z.infer<typeof DeployIdSchema>;
export const IncidentIdSchema = idSchema('inc');
export type IncidentId = z.infer<typeof IncidentIdSchema>;
export const ContextRuleIdSchema = idSchema('ctx');
export type ContextRuleId = z.infer<typeof ContextRuleIdSchema>;
export const PolicyBundleIdSchema = idSchema('pol');
export type PolicyBundleId = z.infer<typeof PolicyBundleIdSchema>;
export const AlertIdSchema = idSchema('alert');
export type AlertId = z.infer<typeof AlertIdSchema>;
export const IsoDateTimeSchema = z.string().datetime({ offset: true });
export type IsoDateTime = z.infer<typeof IsoDateTimeSchema>;
