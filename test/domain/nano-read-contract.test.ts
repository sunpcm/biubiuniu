/** OPS-04: pure DTO and public client contracts, no DB/network. */
import assert from "node:assert/strict";
import { test } from "node:test";
import { renderToString } from "react-dom/server";
import { createElement } from "react";
import { NanoHttpError, useNanoTask, type UseNanoTaskApi } from "../../packages/feature-nano/src/react";
import { decodeCursor, encodeCursor } from "@/lib/nano/dto";

const id = "10000000-0000-4000-8000-000000000003";
const instant = "2026-01-01T00:00:00.123Z";
const exact = "2026-01-01T00:00:00.123789Z";

test("new opaque page cursor round-trips microseconds; legacy Date-only cursor still decodes", () => {
  const legacy = { id, createdAt: new Date(instant) };
  assert.deepEqual(decodeCursor(encodeCursor(legacy)), legacy);
  const precise = { ...legacy, createdAtExact: exact };
  assert.deepEqual(decodeCursor(encodeCursor(precise)), precise);
  assert.equal(decodeCursor(encodeCursor({ ...legacy, createdAtExact: "2026-01-01T00:00:00.124999Z" })), null);
});

test("cancel keeps original success DTO; 204 is a non-retried accepted receipt", async (t) => {
  let api!: UseNanoTaskApi;
  function Consumer() {
    api = useNanoTask("/api/nano");
    return null;
  }
  renderToString(createElement(Consumer));
  const success = { taskId: id, status: "canceled" as const, refunded: true };
  const fetchMock = t.mock.method(globalThis, "fetch", async (_input: RequestInfo | URL, _init?: RequestInit) =>
    Response.json({ success: true, data: success }),
  );
  // Compile-time compatibility: no nullable result required of callers.
  const result: typeof success | { taskId: string; status: string; refunded: boolean } = await api.cancel(id);
  assert.deepEqual(result, success);
  assert.equal(fetchMock.mock.callCount(), 1);
  assert.equal(fetchMock.mock.calls[0].arguments[1]?.cache, "no-store");
  fetchMock.mock.mockImplementation(async () => new Response(null, { status: 204 }));
  await assert.rejects(api.cancel(id), (error: unknown) => {
    assert.ok(error instanceof NanoHttpError);
    assert.equal(error.status, 204);
    assert.equal(error.code, "NO_READABLE_RESULT");
    return true;
  });
  assert.equal(fetchMock.mock.callCount(), 2);
});
