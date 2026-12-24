/**
 * Unit tests for the Flightdeck bridge presentation helpers.
 *   cd web && npm test
 */
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import type { FlightdeckPolicyReport } from "./api.ts";
import { effectLabel, isFlightdeckRunId, policyVerdict } from "./flightdeck.ts";

function policy(over: Partial<FlightdeckPolicyReport>): FlightdeckPolicyReport {
  return {
    replayed: 6,
    allow: 6,
    deny: 0,
    require_approval: 0,
    skipped: 0,
    compliance_pct: 100,
    taint: "clean",
    findings: [],
    ...over,
  };
}

describe("policyVerdict", () => {
  test("worst effect wins", () => {
    assert.deepEqual(policyVerdict(policy({ allow: 3, deny: 2, require_approval: 1 })), {
      tone: "red",
      label: "2 of 6 actions blocked",
    });
    assert.deepEqual(policyVerdict(policy({ allow: 5, require_approval: 1 })), {
      tone: "amber",
      label: "1 of 6 actions need approval",
    });
    assert.deepEqual(policyVerdict(policy({})), { tone: "green", label: "All 6 actions allowed" });
  });

  test("nothing replayed is neutral", () => {
    assert.equal(policyVerdict(null).tone, "gray");
    assert.equal(policyVerdict(policy({ replayed: 0, allow: 0 })).label, "No actions to check");
  });
});

describe("isFlightdeckRunId", () => {
  test("accepts Flightdeck run ids only", () => {
    assert.equal(isFlightdeckRunId(" run_01M6ZRM5704A8C65BZETKCXCSV "), true);
    assert.equal(isFlightdeckRunId("run_123"), false);
    assert.equal(isFlightdeckRunId("tkt_01M6ZRM5704A8C65BZETKCXCSV"), false);
    assert.equal(isFlightdeckRunId("3f2c9c1e-5d0b-4d5e-9a57-2f1d8f0f7a11"), false);
  });
});

test("effectLabel names the two blocking effects", () => {
  assert.equal(effectLabel("deny"), "Blocked");
  assert.equal(effectLabel("require_approval"), "Needs approval");
});
