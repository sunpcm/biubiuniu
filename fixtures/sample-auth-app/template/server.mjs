import { createServer } from "node:http";
import next from "next";
import { databaseReady } from "./gate.mjs";
import { observationSnapshot, observeOperation } from "./src/observability.ts";

let app;
let server;
let stopping = false;
function publish(message) {
  if (!process.send) return Promise.resolve();
  return new Promise((resolve) => {
    process.send(message, () => resolve());
  });
}
async function close(code = 0) {
  if (stopping) return;
  stopping = true;
  try {
    await observeOperation("server.stop", "server_stop_failed", async () => {
      if (server) {
        server.closeAllConnections();
        await new Promise((resolve) => server.close(resolve));
      }
      await globalThis[Symbol.for("sample-auth.close")]?.();
      await app?.close();
    });
  } finally {
    await publish({ type: "shutdown-complete", snapshot: observationSnapshot() });
    process.exit(code);
  }
}
process.once("SIGINT", () => void close());
process.once("SIGTERM", () => void close());
process.on("message", (message) => {
  if (message?.type === "shutdown") void close();
  if (message?.type === "snapshot") publish({ type: "snapshot", snapshot: observationSnapshot() });
});

try {
  await observeOperation("server.start", "server_start_failed", async () => {
    // This public custom server checks before bind, independently of Next's Ready log.
    const config = await observeOperation(
      "startup.compatibility_check",
      "database_check_failed",
      databaseReady,
    );
    const port = Number(new URL(config.origin).port);
    app = next({ dev: false, hostname: "127.0.0.1", port });
    await app.prepare();
    server = createServer(app.getRequestHandler());
    await new Promise((resolve, reject) => {
      server.once("error", reject);
      server.listen(port, "127.0.0.1", resolve);
    });
  });
  publish({ type: "ready" });
  console.log("SAMPLE_AUTH_READY");
} catch {
  console.error("SAMPLE_AUTH_START_REFUSED");
  publish({ type: "startup-failed", snapshot: observationSnapshot() });
  await close(1);
}
