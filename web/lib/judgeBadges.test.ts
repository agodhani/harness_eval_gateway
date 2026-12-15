/**
 * Unit tests for the results-column judge badges (lib/judgeBadges.ts).
 *   cd web && npm test
 */
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { capBadge, modeBadge, scoredEventsFor } from "./judgeBadges.ts";

describe("modeBadge", () => {
  test("fallback explains itself in visible text, agentic needs no note", () => {
    assert.match(modeBadge("direct_fallback").note ?? "", /without exploring the workspace/);
    assert.equal(modeBadge("agentic").note, undefined);
    assert.equal(modeBadge("other").label, "other");
  });
});

describe("capBadge", () => {
  test("no payload or malformed payload shows nothing", () => {
    assert.equal(capBadge(null), null);
    assert.equal(capBadge({ reason: "x" }), null);
  });

  test("failing tests that lowered a score name the ceiling and reason", () => {
    const b = capBadge({
      ceiling: 0.3,
      reason: "0% of the generated tests passed",
      verified: true,
      capped: ["correctness", "overall"],
    });
    assert.equal(b?.label, "capped at 30%");
    assert.match(b?.note ?? "", /0% of the generated tests passed/);
  });

  test("a verified ceiling that lowered nothing stays quiet", () => {
    assert.equal(
      capBadge({ ceiling: 0.65, reason: "50% passed", verified: true, capped: [] }),
      null,
    );
  });

  test("no tests ran is flagged even when no score was lowered", () => {
    const b = capBadge({
      ceiling: 0.5,
      reason: "unverified: no tests ran against this submission",
      verified: false,
      capped: [],
    });
    assert.equal(b?.label, "unverified");
    assert.match(b?.note ?? "", /would have been capped/);
  });
});

describe("scoredEventsFor", () => {
  const v1 = { payload: { rubric_version: 1 } };
  const v2 = { payload: { rubric_version: 2 } };
  const legacy = { payload: {} };

  test("no pinned version uses every scoring pass", () => {
    assert.deepEqual(scoredEventsFor([v1, v2], null), [v1, v2]);
  });

  test("a pinned version that has not been scored yet shows no provenance", () => {
    assert.deepEqual(scoredEventsFor([v1], 2), []);
    assert.deepEqual(scoredEventsFor([v1, v2], 2), [v2]);
  });

  test("events without a version stamp still apply when none carry one", () => {
    assert.deepEqual(scoredEventsFor([legacy], 1), [legacy]);
    assert.deepEqual(scoredEventsFor([legacy, v1], 2), []);
  });
});
