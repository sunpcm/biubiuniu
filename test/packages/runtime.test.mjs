import assert from "node:assert/strict";
import test from "node:test";
import {
  createCapability,
  definePlugin,
  createRuntime,
} from "../../packages/runtime/dist/index.js";

test("runtime initializes dependencies before consumers, starts after all init and stops before closing", async () => {
  const events = [];
  const number = createCapability("number");
  const text = createCapability("text");
  const runtime = await createRuntime([
    definePlugin({
      provides: text,
      requires: [number],
      setup: ({ get }) => {
        events.push("init:text");
        return {
          value: String(get(number)),
          start: () => events.push("start:text"),
          stop: () => events.push("stop:text"),
          close: () => events.push("close:text"),
        };
      },
    }),
    definePlugin({
      provides: number,
      setup: () => {
        events.push("init:number");
        return {
          value: 7,
          start: () => events.push("start:number"),
          stop: () => events.push("stop:number"),
          close: () => events.push("close:number"),
        };
      },
    }),
  ]);
  assert.equal(runtime.get(text), "7");
  assert.deepEqual(events, ["init:number", "init:text", "start:number", "start:text"]);
  const first = runtime.close();
  assert.equal(runtime.close(), first);
  assert.throws(() => runtime.get(text), { code: "runtime_closed" });
  await first;
  assert.deepEqual(events.slice(4), ["stop:text", "stop:number", "close:text", "close:number"]);
});

test("duplicate ids, missing dependencies, token collisions and cycles refuse before any setup", async () => {
  let effects = 0;
  const a = createCapability("a"),
    b = createCapability("b"),
    anotherA = createCapability("a");
  const plugin = (provides, requires = []) =>
    definePlugin({
      provides,
      requires,
      setup: () => {
        effects++;
        return { value: 1 };
      },
    });
  for (const [plugins, code] of [
    [[plugin(a), plugin(anotherA)], "runtime_duplicate_id"],
    [[plugin(a, [b])], "runtime_missing_dependency"],
    [[plugin(a, [b]), plugin(b, [a])], "runtime_dependency_cycle"],
    [[plugin(a), plugin(b, [anotherA])], "runtime_token_mismatch"],
  ])
    await assert.rejects(createRuntime(plugins), { code });
  assert.equal(effects, 0);
});

test("configuration validation runs for all selected plugins before setup", async () => {
  let created = false;
  await assert.rejects(
    createRuntime([
      definePlugin({
        provides: createCapability("first"),
        setup: () => {
          created = true;
          return { value: 1 };
        },
      }),
      definePlugin({
        provides: createCapability("bad"),
        validate: () => {
          throw new Error("missing config");
        },
        setup: () => ({ value: 0 }),
      }),
    ]),
    /missing config/,
  );
  assert.equal(created, false);
});

test("partial init closes only created resources and preserves both original and cleanup failures", async () => {
  const original = new Error("init failure"),
    cleanup = new Error("close failure");
  const a = createCapability("a"),
    b = createCapability("b");
  const events = [];
  await assert.rejects(
    createRuntime([
      definePlugin({
        provides: a,
        setup: () => ({
          value: 1,
          close: () => {
            events.push("closed");
            throw cleanup;
          },
        }),
      }),
      definePlugin({
        provides: b,
        requires: [a],
        setup: () => {
          throw original;
        },
      }),
    ]),
    (error) =>
      error.code === "runtime_initialization_failed" &&
      error.cause === original &&
      error.errors[0] === original &&
      error.errors[1] === cleanup,
  );
  assert.deepEqual(events, ["closed"]);
});

test("start failure stops every initialized plugin and releases every resource in reverse order", async () => {
  const events = [],
    a = createCapability("a"),
    b = createCapability("b");
  await assert.rejects(
    createRuntime([
      definePlugin({
        provides: a,
        setup: () => ({
          value: 1,
          stop: () => events.push("stop:a"),
          close: () => events.push("close:a"),
        }),
      }),
      definePlugin({
        provides: b,
        requires: [a],
        setup: () => ({
          value: 2,
          start: () => {
            throw new Error("start failure");
          },
          stop: () => events.push("stop:b"),
          close: () => events.push("close:b"),
        }),
      }),
    ]),
    /start failure/,
  );
  assert.deepEqual(events, ["stop:b", "stop:a", "close:b", "close:a"]);
});

test("unregistered and undeclared capabilities reject; separate hosts never share values", async () => {
  const a = createCapability("a"),
    b = createCapability("b");
  const one = await createRuntime([
    definePlugin({ provides: a, setup: () => ({ value: { count: 0 } }) }),
  ]);
  const two = await createRuntime([
    definePlugin({ provides: a, setup: () => ({ value: { count: 0 } }) }),
  ]);
  one.get(a).count++;
  assert.equal(two.get(a).count, 0);
  assert.throws(() => one.get(b), { code: "runtime_missing_capability" });
  await assert.rejects(
    createRuntime([
      definePlugin({ provides: a, setup: () => ({ value: 1 }) }),
      definePlugin({ provides: b, setup: ({ get }) => ({ value: get(a) }) }),
    ]),
    { code: "runtime_undeclared_dependency" },
  );
  await Promise.all([one.close(), two.close()]);
});

test("close continues through stop/close failures and repeated callers share the same rejection", async () => {
  const events = [];
  const runtime = await createRuntime([
    definePlugin({
      provides: createCapability("resource"),
      setup: () => ({
        value: null,
        stop: () => {
          events.push("stop");
          throw new Error("stop failed");
        },
        close: () => {
          events.push("close");
          throw new Error("close failed");
        },
      }),
    }),
  ]);
  const closed = runtime.close();
  assert.equal(closed, runtime.close());
  await assert.rejects(
    closed,
    (error) => error.code === "runtime_cleanup_failed" && error.errors.length === 2,
  );
  assert.deepEqual(events, ["stop", "close"]);
});

test("empty host and snapshot definitions create no unselected capability", async () => {
  const runtime = await createRuntime([]);
  assert.throws(() => runtime.get(createCapability("not-selected")), {
    code: "runtime_missing_capability",
  });
  await runtime.close();
  assert.throws(() => createCapability(""), { code: "runtime_invalid_id" });
});

test("factory-only runtime rejects raw and spread-copied plugin objects before effects", async () => {
  let effects = 0;
  const token = createCapability("factory-only");
  const branded = definePlugin({ provides: token, setup: () => ({ value: 1 }) });
  for (const plugins of [
    [
      {
        provides: token,
        requires: [],
        validate: () => {
          effects++;
        },
        setup: () => {
          effects++;
          return { value: 1 };
        },
      },
    ],
    [
      {
        ...branded,
        validate: () => {
          effects++;
        },
      },
    ],
  ])
    await assert.rejects(createRuntime(plugins), { code: "runtime_invalid_plugin" });
  assert.equal(effects, 0);
});

test("optional observer receives closed lifecycle events without changing ordering", async () => {
  const observed = [];
  const token = createCapability("observed");
  const runtime = await createRuntime(
    [
      definePlugin({
        provides: token,
        setup: () => ({ value: null }),
      }),
    ],
    {
      observer: {
        record(event) {
          observed.push(event);
        },
      },
    },
  );
  await runtime.close();
  assert.deepEqual(
    observed.map(({ phase, plugin, status }) => ({ phase, plugin, status })),
    [
      { phase: "validate", plugin: "observed", status: "success" },
      { phase: "setup", plugin: "observed", status: "success" },
      { phase: "start", plugin: "observed", status: "success" },
      { phase: "stop", plugin: "observed", status: "success" },
      { phase: "close", plugin: "observed", status: "success" },
    ],
  );
  for (const event of observed) {
    assert.equal(Object.isFrozen(event), true);
    assert.equal(typeof event.durationMs, "number");
    assert.ok(event.durationMs >= 0);
    assert.deepEqual(Object.keys(event).sort(), ["durationMs", "phase", "plugin", "status"]);
  }
});

test("observer failures never replace validation or lifecycle errors or alter cleanup order", async () => {
  const original = new Error("sensitive validation details");
  const events = [];
  const token = createCapability("observer-failure");
  await assert.rejects(
    createRuntime(
      [
        definePlugin({
          provides: token,
          validate() {
            throw original;
          },
          setup: () => ({ value: null }),
        }),
      ],
      {
        observer: {
          record(event) {
            events.push(event);
            throw new Error("observer failure");
          },
        },
      },
    ),
    (error) => error === original,
  );
  assert.deepEqual(events, [
    {
      phase: "validate",
      plugin: "observer-failure",
      status: "error",
      durationMs: events[0].durationMs,
      code: "validate_failed",
    },
  ]);
  assert.doesNotMatch(JSON.stringify(events), /sensitive|observer failure/);
});

test("async observer rejections are handled and leave host results intact", async () => {
  let unhandled = 0;
  const onUnhandled = () => {
    unhandled++;
  };
  process.on("unhandledRejection", onUnhandled);
  try {
    const events = [];
    const token = createCapability("async-observer");
    const runtime = await createRuntime(
      [
        definePlugin({
          provides: token,
          setup: () => ({ value: 42 }),
        }),
      ],
      {
        observer: {
          record(event) {
            events.push(event.phase);
            return Promise.reject(new Error("not forwarded"));
          },
        },
      },
    );
    assert.equal(runtime.get(token), 42);
    await runtime.close();
    assert.deepEqual(events, ["validate", "setup", "start", "stop", "close"]);
    await new Promise((resolve) => setImmediate(resolve));
    assert.equal(unhandled, 0);
  } finally {
    process.off("unhandledRejection", onUnhandled);
  }
});

test("observer reports setup, stop and close failures with stable codes and no error text", async () => {
  const observed = [];
  const database = createCapability("failed-database");
  const consumer = createCapability("failed-consumer");
  await assert.rejects(
    createRuntime(
      [
        definePlugin({
          provides: database,
          setup: () => ({
            value: null,
            stop() {
              throw new Error("sensitive stop failure");
            },
            close() {
              throw new Error("sensitive close failure");
            },
          }),
        }),
        definePlugin({
          provides: consumer,
          requires: [database],
          setup() {
            throw new Error("sensitive setup failure");
          },
        }),
      ],
      {
        observer: {
          record(event) {
            observed.push(event);
          },
        },
      },
    ),
    (error) =>
      error.code === "runtime_initialization_failed" &&
      error.errors.some((item) => item.message === "sensitive setup failure"),
  );
  assert.deepEqual(
    observed.map(({ phase, plugin, status, code }) => ({ phase, plugin, status, code })),
    [
      {
        phase: "validate",
        plugin: "failed-database",
        status: "success",
        code: undefined,
      },
      {
        phase: "validate",
        plugin: "failed-consumer",
        status: "success",
        code: undefined,
      },
      {
        phase: "setup",
        plugin: "failed-database",
        status: "success",
        code: undefined,
      },
      {
        phase: "setup",
        plugin: "failed-consumer",
        status: "error",
        code: "setup_failed",
      },
      {
        phase: "stop",
        plugin: "failed-database",
        status: "error",
        code: "stop_failed",
      },
      {
        phase: "close",
        plugin: "failed-database",
        status: "error",
        code: "close_failed",
      },
    ],
  );
  assert.doesNotMatch(JSON.stringify(observed), /sensitive|failure/);
});

test("observer marks start failure before reverse cleanup", async () => {
  const observed = [];
  const token = createCapability("start-observer");
  await assert.rejects(
    createRuntime(
      [
        definePlugin({
          provides: token,
          setup: () => ({
            value: null,
            start() {
              throw new Error("sensitive start failure");
            },
            stop() {},
            close() {},
          }),
        }),
      ],
      {
        observer: {
          record(event) {
            observed.push(event);
          },
        },
      },
    ),
    /sensitive start failure/,
  );
  assert.deepEqual(
    observed.map(({ phase, status, code }) => ({ phase, status, code })),
    [
      { phase: "validate", status: "success", code: undefined },
      { phase: "setup", status: "success", code: undefined },
      { phase: "start", status: "error", code: "start_failed" },
      { phase: "stop", status: "success", code: undefined },
      { phase: "close", status: "success", code: undefined },
    ],
  );
  assert.doesNotMatch(JSON.stringify(observed), /sensitive|failure/);
});

test("invalid observer configuration refuses before setup without exposing plugin errors", async () => {
  let effects = 0;
  const token = createCapability("invalid-observer");
  await assert.rejects(
    createRuntime(
      [
        definePlugin({
          provides: token,
          setup: () => {
            effects++;
            return { value: 1 };
          },
        }),
      ],
      { observer: {} },
    ),
    { code: "runtime_invalid_observer" },
  );
  assert.equal(effects, 0);
});
