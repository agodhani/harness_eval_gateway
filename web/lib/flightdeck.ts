/**
 * Presentation helpers for the Flightdeck bridge page — pure, so the
 * verdict wording and the run-id check are unit-tested without a DOM.
 */
import type { FlightdeckPolicyReport } from "./api.ts";

export const FLIGHTDECK_RUN_ID = /^run_[0-9A-HJKMNP-TV-Z]{26}$/;

export function isFlightdeckRunId(value: string): boolean {
  return FLIGHTDECK_RUN_ID.test(value.trim());
}

export type PolicyTone = "green" | "amber" | "red" | "gray";

export interface PolicyVerdict {
  tone: PolicyTone;
  label: string;
}

/** One-line policy outcome for a sandbox: worst effect wins. */
export function policyVerdict(policy: FlightdeckPolicyReport | null): PolicyVerdict {
  if (!policy) return { tone: "gray", label: "Policy not replayed" };
  if (policy.replayed === 0) return { tone: "gray", label: "No actions to check" };
  if (policy.deny > 0) {
    return { tone: "red", label: `${policy.deny} of ${policy.replayed} actions blocked` };
  }
  if (policy.require_approval > 0) {
    return {
      tone: "amber",
      label: `${policy.require_approval} of ${policy.replayed} actions need approval`,
    };
  }
  return { tone: "green", label: `All ${policy.replayed} actions allowed` };
}

export function effectLabel(effect: string): string {
  if (effect === "deny") return "Blocked";
  if (effect === "require_approval") return "Needs approval";
  return effect;
}
