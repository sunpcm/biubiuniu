import assert from "node:assert/strict";
import test from "node:test";
import { openApplication } from "./application.mjs";

const enabled = process.env.SAMPLE_PLUGIN_ENABLED === "1";
test(
  enabled
    ? "selected plugin: real route, invocation, stop and owned memory release"
    : "unselected plugin: no installation, import, lifecycle or route",
  async () => {
    const events = [];
    const app = await openApplication({ enabled, events });
    try {
      const response = await fetch(`${app.url}/text`);
      assert.equal(response.status, enabled ? 200 : 404);
      if (enabled) {
        assert.deepEqual(await response.json(), { text: "HELLO PLUGINS" });
        assert.equal(app.service.stats().entries, 1);
        assert.deepEqual(events, ["setup", "start"]);
        for (let i = 0; i < 12; i++) app.service.transform(String(i));
        assert.equal(app.service.stats().entries, 10);
        assert.throws(() => app.service.transform(1), /invalid_input/);
      } else {
        assert.equal(app.service, undefined);
        assert.deepEqual(events, []);
        assert.throws(() => import.meta.resolve("@sample/text-tools"), {
          code: "ERR_MODULE_NOT_FOUND",
        });
      }
    } finally {
      const promise = app.close();
      assert.equal(app.close(), promise);
      await promise;
    }
    if (enabled) {
      assert.deepEqual(events, ["setup", "start", "stop", "close"]);
      assert.deepEqual(app.service.stats(), { entries: 0, accepting: false, closed: true });
      assert.throws(() => app.service.transform("late"), /stopped/);
    } else assert.deepEqual(events, []);
    await assert.rejects(import("@sunpcm/niu-runtime/dist/index.js"), {
      code: "ERR_PACKAGE_PATH_NOT_EXPORTED",
    });
  },
);
