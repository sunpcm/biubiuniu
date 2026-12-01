import assert from "node:assert/strict";
import test from "node:test";
import {
  createCapability,
  createRuntime,
  definePlugin,
} from "../../packages/runtime/dist/index.js";
import {
  createPgDatabasePlugin,
  createStaticPgAuthPlugin,
} from "../../packages/persistence-pg/dist/composition/index.js";

test("Auth selected config preflight rejects before the DB gate or resource setup", async () => {
  const database = createCapability("test.db"),
    auth = createCapability("test.auth");
  let checks = 0;
  const dbPlugin = createPgDatabasePlugin({
    provides: database,
    database: { connectionString: "postgresql://synthetic:synthetic@127.0.0.1:1/synthetic" },
    check: async () => {
      checks++;
    },
  });
  for (const configuration of [
    { secret: "", seats: 5, capabilities: {} },
    { secret: "synthetic-only", seats: 0, capabilities: {} },
    { secret: "synthetic-only", seats: 5, capabilities: { emailOTP: true }, mail: {} },
    { secret: "synthetic-only", seats: 5, capabilities: { oneTap: true }, mail: {} },
  ])
    await assert.rejects(
      createRuntime([
        dbPlugin,
        createStaticPgAuthPlugin({ provides: auth, database, auth: configuration }),
      ]),
    );
  assert.equal(checks, 0);
});

test("a rejected read-only gate prevents subsequent setup", async () => {
  const database = createCapability("test.db"),
    downstream = createCapability("test.consumer");
  let initialized = false;
  const error = new Error("incompatible startup");
  await assert.rejects(
    createRuntime([
      createPgDatabasePlugin({
        provides: database,
        database: { connectionString: "postgresql://synthetic:synthetic@127.0.0.1:1/synthetic" },
        check: async () => {
          throw error;
        },
      }),
      definePlugin({
        provides: downstream,
        requires: [database],
        setup: () => {
          initialized = true;
          return { value: 1 };
        },
      }),
    ]),
    (actual) => actual === error,
  );
  assert.equal(initialized, false);
});
