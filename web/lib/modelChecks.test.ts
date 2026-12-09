import assert from "node:assert/strict";
import test from "node:test";
import { checkExamples, formatModelChecks, parseModelChecks } from "./modelChecks.ts";

test("model grading examples round-trip through the editor", () => {
  const examples = Object.values(checkExamples);
  assert.deepEqual(parseModelChecks(formatModelChecks(examples)), examples);
});

test("an intentionally empty editor overrides preset defaults", () => {
  assert.deepEqual(parseModelChecks(""), []);
  assert.deepEqual(parseModelChecks("[]"), []);
});

test("the editor rejects malformed arrays and unknown check types", () => {
  assert.throws(() => parseModelChecks("["), /valid JSON/);
  assert.throws(() => parseModelChecks('{"check":"json"}'), /JSON array/);
  assert.throws(() => parseModelChecks('[{"name":"incomplete","check":"other"}]'), /Check 1/);
});
