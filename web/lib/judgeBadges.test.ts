/**
 * Unit tests for the results-column judge badges (lib/judgeBadges.ts).
 *   cd web && npm test
 */
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { capBadge, capBadgeFor, modeBadge, scoredEventsFor } from "./judgeBadges.ts";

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

describe("capBadgeFor", () => {
  const lowered = { ceiling: 0.3, reason: "0% passed", verified: true, capped: ["overall"] };
  const untouched = { ceiling: 0.3, reason: "0% passed", verified: true, capped: [] };

  test("a panel judge that scored under the ceiling does not hide another judge's cap", () => {
    assert.equal(capBadgeFor([lowered, untouched])?.label, "capped at 30%");
    assert.equal(capBadgeFor([lowered, null])?.label, "capped at 30%");
  });

  test("an unverified panel reports the judge that was actually capped", () => {
    const base = { ceiling: 0.5, reason: "no tests ran", verified: false };
    const b = capBadgeFor([{ ...base, capped: [] }, { ...base, capped: ["overall"] }]);
    assert.equal(b?.label, "unverified");
    assert.match(b?.note ?? "", /were capped/);
  });

  test("one judge without tests does not label a cell another judge verified", () => {
    const unverified = { ceiling: 0.5, reason: "no tests ran", verified: false, capped: [] };
    assert.equal(capBadgeFor([unverified, untouched]), null);
    assert.equal(capBadgeFor([unverified, unverified])?.label, "unverified");
  });

  test("no pass lowered anything: nothing to explain", () => {
    assert.equal(capBadgeFor([untouched, null]), null);
    assert.equal(capBadgeFor([]), null);
  });
});
