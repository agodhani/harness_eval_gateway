import type { Actor, RiskTier } from '../common';
import type * as e from '../entities/index';
import type { PolicyFile } from '../policy-file';
import type { ReportCostBody, ReportProgressBody } from '../api/runs';
import type { ContextExportFormat } from '../api/context';
import type { GetOutcomesQuery, GetOutcomesResponse } from '../api/metrics';

export interface ReadinessScorer {
  score(
    ticket: e.Ticket,
    areas: e.ServiceArea[],
    policy: PolicyFile,
  ): e.Readiness;
}
export interface OverlapContext {
  tickets: e.Ticket[];
  symbolDependencies: { symbol: string; dependentTargets: string[] }[];
}
export interface OverlapDetector {
  detect(
    newClaims: e.Claim[],
    activeClaims: e.Claim[],
    ctx: OverlapContext,
  ): e.Overlap[];
}
export interface RunStateMachine {
  transition(
    runId: string,
    to: e.RunState,
    actor: Actor,
    reason?: string,
  ): Promise<e.Run>;
}
export interface RiskInput {
  changeSet: e.ChangeSet;
  areas: e.ServiceArea[];
  taint: e.Taint;
  overlaps: e.Overlap[];
  agentStats: { acceptanceRate30d: number; runs: number };
  authorType: e.AuthorType;
  policy: PolicyFile;
}
export interface RiskScorer {
  assess(input: RiskInput): e.RiskAssessment;
}
export interface ReviewCostModel {
  estimate(
    tier: RiskTier,
    changeSet: e.ChangeSet,
    distinctAreas: number,
    repoCorrection: number,
  ): number;
}
export interface ArrivalGateInput {
  changeSet: e.ChangeSet;
  evidence: e.Evidence;
  risk: e.RiskAssessment;
  policy: PolicyFile;
}
export interface ArrivalGate {
  evaluate(input: ArrivalGateInput): {
    gate: e.GateResult;
    evidenceMissing: e.EvidenceKind[];
  };
}
export interface ReviewRoutingInput {
  changeSet: e.ChangeSet;
  risk: e.RiskAssessment;
  gate: e.GateResult;
  run?: e.Run;
  areas: e.ServiceArea[];
  reviewers: e.RunwayReviewer[];
}
export interface LaneRouter {
  assign(input: ReviewRoutingInput): e.ReviewAssignment[];
}
export interface ReviewerRouter {
  assign(input: ReviewRoutingInput): e.ReviewAssignment[];
}
export interface CapacityService {
  runway(teamId: string): Promise<e.Runway>;
  admit(
    run: e.Run,
    estMinutes: number,
  ): Promise<{ admitted: boolean; position?: number }>;
  release(runId: string): Promise<void>;
}
export interface CostEventInput extends ReportCostBody {
  runId: string;
  vendor: e.AgentVendor;
  at: string;
}
export interface BreakerResult {
  budget: e.Budget;
  paused: boolean;
  reason?: string;
}
export interface CostRates {
  llm_tokens: number;
  acu: number;
  premium_request: number;
  ci_minutes: number;
  seat_amortized: number;
}
export interface CostService {
  normalize(evt: CostEventInput, rates: CostRates): number;
  recordCost(evt: CostEventInput): Promise<BreakerResult>;
  recordProgress(
    runId: string,
    evt: ReportProgressBody,
  ): Promise<BreakerResult>;
}
export interface CommentClassifier {
  classify(body: string): e.ReviewCommentCategory | undefined;
}
export interface RuleProposer {
  propose(
    comments: e.ReviewComment[],
    rules: e.ContextRule[],
    policy: PolicyFile,
  ): Promise<e.ContextRule[]>;
}
export interface ContextExporter {
  export(
    rules: e.ContextRule[],
    format: ContextExportFormat,
  ): { filename: string; content: string };
}
export interface MetricsService {
  outcomes(query: GetOutcomesQuery): Promise<GetOutcomesResponse>;
}
