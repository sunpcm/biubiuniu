/** Anonymous readiness acceptance against the harness's isolated loopback app. */
import assert from "node:assert/strict";
import { Buffer } from "node:buffer";
import { performance } from "node:perf_hooks";
import { URL } from "node:url";

// Failure/skipped/timeout evaluation is already covered by the pure-function test
// "health evaluation separates skipped, healthy and failed dependencies" in
// test/domain/application-runtime.test.ts. Do not stop PG or simulate outages here.
const REQUEST_TIMEOUT_MS = 10_000;
const MAX_RESPONSE_BYTES = 1024;

function exactKeys(object, keys, label) {
  assert.ok(object && typeof object === "object" && !Array.isArray(object), `${label} object`);
  // Check only the public allowlist; never include unexpected response values in errors.
  const actual = Object.keys(object);
  assert.ok(
    actual.length === keys.length && keys.every((key) => actual.includes(key)),
    `${label} must contain only the documented public fields`,
  );
}

function checkDependency(check, expected, label) {
  exactKeys(check, ["status", "latencyMs"], label);
  assert.ok(check.status === expected, `${label} status must be ${expected}`);
  assert.ok(
    Number.isInteger(check.latencyMs) &&
      check.latencyMs >= 0 &&
      check.latencyMs <= REQUEST_TIMEOUT_MS,
    `${label} latency must be bounded`,
  );
  if (expected === "skipped") assert.equal(check.latencyMs, 0);
}

async function run(context) {
  const origin = new URL(context.baseUrl);
  assert.ok(
    origin.protocol === "http:" &&
      origin.hostname === "127.0.0.1" &&
      origin.origin === context.baseUrl &&
      origin.port,
    "Expected harness loopback origin",
  );
  const url = new URL("/api/health", origin);
  const startedAt = Date.now();
  const started = performance.now();
  const response = await globalThis.fetch(url, {
    method: "GET",
    credentials: "omit",
    redirect: "error",
    signal: globalThis.AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  });
  assert.equal(response.status, 200, "Anonymous health GET must return HTTP 200");
  assert.ok(
    /^application\/json\b/i.test(response.headers.get("content-type") ?? ""),
    "Health content type must be JSON",
  );
  assert.ok(
    /(?:^|,\s*)no-store(?:,|$)/i.test(response.headers.get("cache-control") ?? ""),
    "Public health response must not be cached",
  );
  const raw = await response.text();
  const endedAt = Date.now();
  assert.ok(
    performance.now() - started <= REQUEST_TIMEOUT_MS,
    "Health response exceeded request budget",
  );
  assert.ok(Buffer.byteLength(raw, "utf8") <= MAX_RESPONSE_BYTES, "Health response is not compact");
  let data;
  try {
    data = JSON.parse(raw);
  } catch {
    assert.fail("Health response is not valid JSON");
  }
  exactKeys(data, ["status", "at", "uptimeSec", "checks"], "health");
  assert.ok(data.status === "ok", "Overall health must be ok");
  assert.ok(
    typeof data.at === "string" && Number.isFinite(Date.parse(data.at)),
    "Health timestamp must be valid",
  );
  const at = Date.parse(data.at);
  assert.ok(
    new Date(at).toISOString() === data.at && at >= startedAt && at <= endedAt,
    "Health timestamp must be canonical ISO and generated for this request",
  );
  assert.ok(
    Number.isSafeInteger(data.uptimeSec) && data.uptimeSec >= 0,
    "Health uptime must be nonnegative seconds",
  );
  exactKeys(data.checks, ["database", "redis"], "health checks");
  checkDependency(data.checks.database, "ok", "PostgreSQL");
  // The harness allowlists its environment and supplies PG only; Redis is unconfigured.
  checkDependency(data.checks.redis, "skipped", "Redis");
}

export const extraCases = [{ name: "health", run }];
