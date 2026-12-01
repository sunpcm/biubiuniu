import assert from "node:assert/strict";
import test from "node:test";
import { exerciseStdoutChild } from "../../fixtures/sample-auth-app/template/test/observability-stdout-harness.mjs";
import {
  observationSnapshot,
  observeHttpRequest,
  observeOperation,
  observeRuntime,
  setObservationSink,
} from "../../fixtures/sample-auth-app/template/src/observability.ts";

test("default stdout sink stays bounded, resumes after drain and drops a closed transport", async () => {
  const readable = await exerciseStdoutChild();
  assert.equal(readable.records.filter((record) => record.label === "server.start").length, 2);

  const paused = await exerciseStdoutChild({ pauseReadEnd: true, iterations: 20000 });
  assert.ok(
    paused.records.some((record) => record.label === "server.start" && record.count === 20000),
  );

  const closed = await exerciseStdoutChild({ closeReadEnd: true });
  assert.equal(closed.records.length, 0);
});

test("sample Auth observation keeps fixed aggregate buckets and stable codes", async () => {
  const emitted = [];
  const restoreSink = setObservationSink({
    write(record) {
      emitted.push(record);
    },
  });
  try {
    observeRuntime({
      phase: "setup",
      plugin: "sample-auth.database",
      status: "success",
      durationMs: 7,
    });
    observeRuntime({
      phase: "start",
      plugin: "not-registered",
      status: "error",
      durationMs: 3,
      code: "secret_plugin_error",
    });
    await observeHttpRequest("request.workspace", "workspace_request_failed", async () => {
      return Response.json({ code: "UNAUTHENTICATED" }, { status: 401 });
    });
    await assert.rejects(
      observeOperation("startup.compatibility_check", "database_check_failed", async () => {
        throw new Error("postgresql://user:secret@example.invalid/database");
      }),
      /postgresql:/,
    );
    for (let index = 0; index < 100; index++)
      observeRuntime({
        phase: "validate",
        plugin: "sample-auth.authentication",
        status: "success",
        durationMs: index,
      });

    const snapshot = observationSnapshot();
    const serialized = JSON.stringify(snapshot);
    assert.equal(snapshot.schemaVersion, 1);
    assert.ok(snapshot.observed.length < 20, "labels stay bounded");
    assert.doesNotMatch(serialized, /postgresql|secret_plugin_error|example\.invalid/);
    assert.deepEqual(
      snapshot.observed.find((item) => item.label === "runtime.database.setup"),
      {
        label: "runtime.database.setup",
        count: 1,
        errorCount: 0,
        totalDurationMs: 7,
        maxDurationMs: 7,
      },
    );
    assert.deepEqual(
      snapshot.observed.find((item) => item.label === "request.workspace"),
      {
        label: "request.workspace",
        count: 1,
        errorCount: 1,
        totalDurationMs: snapshot.observed.find((item) => item.label === "request.workspace")
          .totalDurationMs,
        maxDurationMs: snapshot.observed.find((item) => item.label === "request.workspace")
          .maxDurationMs,
        lastErrorCode: "http_401",
      },
    );
    assert.deepEqual(
      snapshot.observed.find((item) => item.label === "startup.compatibility_check"),
      {
        label: "startup.compatibility_check",
        count: 1,
        errorCount: 1,
        totalDurationMs: snapshot.observed.find(
          (item) => item.label === "startup.compatibility_check",
        ).totalDurationMs,
        maxDurationMs: snapshot.observed.find(
          (item) => item.label === "startup.compatibility_check",
        ).maxDurationMs,
        lastErrorCode: "database_check_failed",
      },
    );
    assert.equal(
      snapshot.observed.find((item) => item.label === "runtime.authentication.validate").count,
      100,
    );
    assert.equal(
      snapshot.observed.some((item) => item.label.includes("not-registered")),
      false,
    );
    assert.ok(emitted.length > 100);
    assert.equal(
      emitted.every((record) =>
        Object.keys(record).every((key) =>
          [
            "schemaVersion",
            "kind",
            "label",
            "count",
            "errorCount",
            "totalDurationMs",
            "maxDurationMs",
            "lastErrorCode",
          ].includes(key),
        ),
      ),
      true,
    );
    assert.equal(
      JSON.stringify(emitted).match(/postgresql|secret_plugin_error|example\.invalid/),
      null,
    );
  } finally {
    restoreSink();
  }
});

test("consumer sink failures are isolated from fixture work", async () => {
  let unhandled = 0;
  const onUnhandled = () => {
    unhandled++;
  };
  process.on("unhandledRejection", onUnhandled);
  let restoreSink;
  try {
    restoreSink = setObservationSink({
      write() {
        throw new Error("consumer sink failure");
      },
    });
    assert.equal(await observeOperation("server.start", "server_start_failed", async () => 42), 42);

    restoreSink();
    restoreSink = setObservationSink({
      write() {
        return Promise.reject(new Error("consumer async failure"));
      },
    });
    assert.equal(
      await observeOperation("server.stop", "server_stop_failed", async () => "closed"),
      "closed",
    );
    await new Promise((resolve) => setImmediate(resolve));
    assert.equal(unhandled, 0);
  } finally {
    restoreSink?.();
    process.off("unhandledRejection", onUnhandled);
  }
});
