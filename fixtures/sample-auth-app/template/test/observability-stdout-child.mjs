import { observationSnapshot, observeOperation } from "../src/observability.ts";

if (typeof process.send !== "function") throw new Error("SYNTHETIC_IPC_NOT_ATTACHED");

process.send({ type: "ready" });

process.on("message", (message) => {
  if (message?.type === "run") {
    const iterations =
      Number.isSafeInteger(message.iterations) && message.iterations > 0 ? message.iterations : 1;
    const initialErrorListeners = process.stdout.listenerCount("error");
    const initialDrainListeners = process.stdout.listenerCount("drain");
    let businessCount = 0;
    let maxWritableLength = process.stdout.writableLength;
    let value;
    void (async () => {
      for (let index = 0; index < iterations; index++) {
        value = await observeOperation("server.start", "server_start_failed", async () => 42);
        businessCount++;
        maxWritableLength = Math.max(maxWritableLength, process.stdout.writableLength);
      }
      const snapshotCount =
        observationSnapshot().observed.find((item) => item.label === "server.start")?.count ?? 0;
      process.send?.({
        type: "result",
        iterations,
        businessCount,
        value,
        snapshotCount,
        writableLength: process.stdout.writableLength,
        writableHighWaterMark: process.stdout.writableHighWaterMark,
        maxWritableLength,
        initialErrorListeners,
        errorListeners: process.stdout.listenerCount("error"),
        initialDrainListeners,
        drainListeners: process.stdout.listenerCount("drain"),
      });
    })().catch(() => {
      process.exitCode = 1;
      process.send?.({ type: "failure" });
    });
    return;
  }
  if (message?.type === "shutdown") process.disconnect();
});
