import type { AreaTag, HttpMethod, RiskTier, Sensitivity } from '../common';
import type { ActionKind, Decision } from '../entities/inflight';
import type {
  AgentKind,
  AgentVendor,
  AutonomyLevel,
} from '../entities/agents';
import type { TaintLevel, TaintSourceKind } from '../entities/work';
import type { LedgerEntry } from '../entities/ledger';
import type { MatchedRule } from '../api/runs';
import type { PolicySimulationResult } from '../api/policy';
import type { PolicyFile } from '../policy-file';
export interface PolicyActionContext {
  action: {
    kind: ActionKind;
    target: string;
    method?: HttpMethod;
    meta: Record<string, unknown>;
    outsideWorktree: boolean;
    package?: {
      name: string;
      version?: string;
      exists: boolean;
      ageDays?: number;
    };
  };
  run: {
    id: string;
    taint: TaintLevel;
    claimedPaths: string[];
    repoId: string;
  };
  agent: {
    id: string;
    vendor: AgentVendor;
    kind: AgentKind;
    autonomyLevel: AutonomyLevel;
  };
  areas: { id: string; sensitivity: Sensitivity; tags: AreaTag[] }[];
  riskTier?: RiskTier;
  plan?: { approved: boolean; coversAction: boolean };
}
export interface PolicyEvaluation {
  decision: Decision;
  matched: MatchedRule[];
}
export interface PolicyEngine {
  evaluate(ctx: PolicyActionContext, policy: PolicyFile): PolicyEvaluation;
  taintEffect(
    ctx: PolicyActionContext,
    policy: PolicyFile,
  ): { taints: boolean; sourceKind?: TaintSourceKind };
}
export interface PolicySimulator {
  simulate(
    draft: PolicyFile,
    history: { entry: LedgerEntry; ctx: PolicyActionContext }[],
  ): PolicySimulationResult;
}
