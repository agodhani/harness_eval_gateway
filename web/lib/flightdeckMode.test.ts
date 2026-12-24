/**
 * Unit tests for the Flightdeck tab's mode selection and proxy guards.
 *   cd web && npm test
 */
import assert from "node:assert/strict";
import { test } from "node:test";
import {
  modeSetting,
  resolveMode,
  sameOriginRequest,
  upstreamUrl,
} from "./flightdeckMode.ts";

test("modeSetting accepts only live/demo, everything else is auto", () => {
  assert.equal(modeSetting("live"), "live");
  assert.equal(modeSetting("demo"), "demo");
  assert.equal(modeSetting(undefined), "auto");
  assert.equal(modeSetting(""), "auto");
  assert.equal(modeSetting("LIVE"), "auto");
});

test("resolveMode: a pinned mode never probes", async () => {
  const probe = async () => {
    throw new Error("probed");
  };
  assert.equal(await resolveMode("live", probe), "live");
  assert.equal(await resolveMode("demo", probe), "demo");
});

test("resolveMode: auto follows the probe and falls back to demo", async () => {
  assert.equal(await resolveMode("auto", async () => true), "live");
  assert.equal(await resolveMode("auto", async () => false), "demo");
  assert.equal(
    await resolveMode("auto", async () => {
      throw new Error("down");
    }),
    "demo",
  );
});

test("upstreamUrl joins segments under the base and keeps the query", () => {
  assert.equal(
    upstreamUrl("http://127.0.0.1:4000", ["api", "v1", "runs"], "?limit=5"),
    "http://127.0.0.1:4000/api/v1/runs?limit=5",
  );
  assert.equal(
    upstreamUrl("http://fd.internal/base/", ["healthz"], ""),
    "http://fd.internal/base/healthz",
  );
  assert.equal(
    upstreamUrl("http://h", ["api", "a b?c#d"], ""),
    "http://h/api/a%20b%3Fc%23d",
  );
});

test("upstreamUrl rejects paths that could leave the upstream root", () => {
  assert.equal(upstreamUrl("http://h", [], ""), null);
  assert.equal(upstreamUrl("http://h", ["api", ".."], ""), null);
  assert.equal(upstreamUrl("http://h", [".", "x"], ""), null);
  assert.equal(upstreamUrl("http://h", ["a/b"], ""), null);
  assert.equal(upstreamUrl("http://h", ["a\\b"], ""), null);
  assert.equal(upstreamUrl("http://h", ["a", ""], ""), null);
});

test("sameOriginRequest: Origin must match this app's host", () => {
  const base = { method: "POST", fetchSite: null };
  assert.equal(
    sameOriginRequest({ ...base, origin: "http://localhost:3000", host: "localhost:3000" }),
    true,
  );
  assert.equal(
    sameOriginRequest({ ...base, origin: "http://evil.example", host: "localhost:3000" }),
    false,
  );
  assert.equal(
    sameOriginRequest({ ...base, origin: "http://localhost:3001", host: "localhost:3000" }),
    false,
  );
  assert.equal(sameOriginRequest({ ...base, origin: "null", host: "localhost:3000" }), false);
  assert.equal(sameOriginRequest({ ...base, origin: "http://localhost:3000", host: null }), false);
  // a cross-origin read is refused too: the proxy carries the session cookie
  assert.equal(
    sameOriginRequest({ method: "GET", fetchSite: null, origin: "http://evil.example", host: "localhost:3000" }),
    false,
  );
});

test("sameOriginRequest: without Origin, reads pass and mutations need a same-origin fetch site", () => {
  const none = { origin: null, host: "localhost:3000" };
  assert.equal(sameOriginRequest({ ...none, method: "GET", fetchSite: "cross-site" }), true);
  assert.equal(sameOriginRequest({ ...none, method: "POST", fetchSite: "cross-site" }), false);
  assert.equal(sameOriginRequest({ ...none, method: "POST", fetchSite: "same-site" }), false);
  assert.equal(sameOriginRequest({ ...none, method: "POST", fetchSite: "same-origin" }), true);
  assert.equal(sameOriginRequest({ ...none, method: "post", fetchSite: null }), true);
});
