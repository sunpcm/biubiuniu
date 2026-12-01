import assert from "node:assert/strict";
import { fork } from "node:child_process";
import { once } from "node:events";
import { setTimeout as delay } from "node:timers/promises";
import { fileURLToPath } from "node:url";

const stdoutChildPath = fileURLToPath(new URL("./observability-stdout-child.mjs", import.meta.url));

async function waitFor(condition, message, timeoutMs = 5000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (condition()) return;
    await delay(25);
  }
  throw new Error(message);
}

function startStdoutChild() {
  const child = fork(stdoutChildPath, [], {
    stdio: ["ignore", "pipe", "pipe", "ipc"],
    execArgv: [],
  });
  assert.ok(child.stdout);
  assert.ok(child.stderr);
  let stdoutBuffer = "";
  let stderr = "";
  const records = [];
  child.stdout.setEncoding("utf8");
  child.stdout.on("data", (chunk) => {
    stdoutBuffer += chunk;
    const lines = stdoutBuffer.split("\n");
    stdoutBuffer = lines.pop() ?? "";
    for (const line of lines) {
      try {
        const record = JSON.parse(line);
        if (record?.kind === "sample-auth.observation") records.push(record);
      } catch {
        // Preserve diagnostics mixed into stdout without treating them as observations.
      }
    }
  });
  child.stderr.setEncoding("utf8");
  child.stderr.on("data", (chunk) => {
    stderr += chunk;
  });
  return {
    child,
    records,
    get stderr() {
      return stderr;
    },
  };
}

function waitForMessage(state, type, timeoutMs = 5000) {
  const { child } = state;
  return new Promise((resolve, reject) => {
    let timer;
    const cleanup = () => {
      clearTimeout(timer);
      child.off("message", onMessage);
      child.off("exit", onExit);
    };
    const onMessage = (message) => {
      if (message?.type === type) {
        cleanup();
        resolve(message);
        return;
      }
      if (message?.type === "failure") {
        cleanup();
        reject(new Error("stdout child reported an observation failure"));
      }
    };
    const onExit = (code, signal) => {
      cleanup();
      reject(
        new Error(
          `stdout child exited before ${type}: code=${code} signal=${signal} stderr=${state.stderr}`,
        ),
      );
    };
    timer = setTimeout(() => {
      cleanup();
      reject(new Error(`stdout child did not send ${type}`));
    }, timeoutMs);
    child.on("message", onMessage);
    child.on("exit", onExit);
  });
}

async function ensureChildExited(child) {
  if (child.exitCode !== null || child.signalCode !== null) return;
  const exited = once(child, "exit");
  child.kill("SIGKILL");
  await exited;
}

export async function exerciseStdoutChild({
  closeReadEnd = false,
  pauseReadEnd = false,
  iterations = 2,
} = {}) {
  assert.equal(closeReadEnd && pauseReadEnd, false, "stdout read end mode must be unambiguous");
  const state = startStdoutChild();
  const { child } = state;
  try {
    await waitForMessage(state, "ready");
    if (closeReadEnd) {
      child.stdout.destroy();
      await delay(25);
    } else if (pauseReadEnd) {
      child.stdout.pause();
    }
    child.send({ type: "run", iterations });
    const result = await waitForMessage(state, "result", pauseReadEnd ? 15000 : 5000);
    assert.equal(result.iterations, iterations);
    assert.equal(result.businessCount, iterations);
    assert.equal(result.value, 42);
    assert.equal(result.snapshotCount, iterations);
    assert.equal(result.errorListeners, result.initialErrorListeners + 1);
    assert.equal(result.drainListeners, result.initialDrainListeners + 1);
    if (pauseReadEnd) {
      const boundedWritableBytes = result.writableHighWaterMark * 2;
      assert.ok(
        result.maxWritableLength <= boundedWritableBytes,
        `stdout buffered ${result.maxWritableLength} bytes beyond ${boundedWritableBytes}`,
      );
      assert.ok(
        result.writableLength <= boundedWritableBytes,
        `stdout remains buffered at ${result.writableLength} bytes`,
      );
      child.stdout.resume();
      await waitFor(
        () =>
          state.records.some(
            (record) =>
              record.label === "server.start" &&
              record.kind === "sample-auth.observation" &&
              record.count === iterations,
          ),
        "default stdout sink did not flush the latest cumulative bucket after drain",
        10000,
      );
    } else if (!closeReadEnd) {
      await waitFor(
        () =>
          state.records.filter((record) => record.label === "server.start").length >= iterations,
        "default stdout sink did not emit the expected server.start JSON records",
      );
    }
    const exited = once(child, "exit");
    child.send({ type: "shutdown" });
    const outcome = await Promise.race([
      exited,
      delay(5000, undefined, { ref: false }).then(() => {
        throw new Error("stdout child did not exit after shutdown");
      }),
    ]);
    const [code, signal] = outcome;
    assert.equal(signal, null);
    assert.equal(code, 0, state.stderr);
    return state;
  } finally {
    await ensureChildExited(child);
  }
}
