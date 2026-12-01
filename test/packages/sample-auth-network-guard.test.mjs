import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { readFileSync } from "node:fs";
import { createServer } from "node:net";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../../", import.meta.url));
const guardPath = fileURLToPath(
  new URL("../../fixtures/sample-auth-app/scripts/network-guard.cjs", import.meta.url),
);

function runGuardedChild(source, port) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, ["-e", source], {
      cwd: root,
      env: {
        SAMPLE_AUTH_TEST_PORT: String(port),
        NODE_OPTIONS: `--require=${guardPath}`,
      },
      stdio: ["ignore", "pipe", "pipe"],
    });
    let stdout = "";
    let stderr = "";
    const timer = setTimeout(() => {
      child.kill("SIGKILL");
      reject(new Error("Guarded TCP child timed out (label=child, kind=timeout)"));
    }, 20_000);
    child.stdout.setEncoding("utf8");
    child.stderr.setEncoding("utf8");
    child.stdout.on("data", (chunk) => {
      stdout += chunk;
    });
    child.stderr.on("data", (chunk) => {
      stderr += chunk;
    });
    child.on("error", (error) => {
      clearTimeout(timer);
      reject(error);
    });
    child.on("exit", (code, signal) => {
      clearTimeout(timer);
      if (code !== 0) {
        reject(new Error(`Guarded TCP child failed (code=${code}, signal=${signal}) ${stderr}`));
        return;
      }
      resolve(stdout);
    });
  });
}

test("sample-auth network guard preserves real loopback TCP semantics", async (t) => {
  const received = [];
  const server = createServer((socket) => {
    socket.on("data", (chunk) => {
      received.push(chunk.toString("utf8"));
      setImmediate(() => {
        if (!socket.destroyed) socket.write(chunk);
      });
    });
  });
  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen({ host: "127.0.0.1", port: 0, exclusive: true }, resolve);
  });
  t.after(
    () =>
      new Promise((resolve, reject) => {
        server.close((error) => (error ? reject(error) : resolve()));
      }),
  );
  const address = server.address();
  assert(address && typeof address === "object");

  const childSource = `
    const net = require("node:net");
    const port = Number(process.env.SAMPLE_AUTH_TEST_PORT);

    function roundTrip(label, createSocket) {
      return new Promise((resolve, reject) => {
        let socket;
        let callbackCount = 0;
        let callbackThisIsSocket = false;
        let response = "";
        let settled = false;
        const finish = (error, value) => {
          if (settled) return;
          settled = true;
          socket.destroy();
          if (error) reject(error);
          else resolve(value);
        };
        const callback = function () {
          callbackCount += 1;
          callbackThisIsSocket = this === socket;
          if (callbackCount === 1) socket.write(label);
        };
        socket = createSocket(callback);
        socket.setEncoding("utf8");
        socket.setTimeout(10_000, () => {
          const error = new Error("TCP timeout");
          error.code = response
            ? "TCP_PARTIAL_RESPONSE"
            : callbackCount
              ? "TCP_NO_ECHO"
              : "TCP_NO_CONNECT";
          finish(error);
        });
        socket.on("data", (chunk) => {
          response += chunk;
          if (response === label) {
            finish(null, { label, callbackCount, callbackThisIsSocket, response });
          }
        });
        socket.on("error", (error) => finish(error));
      });
    }

    function roundTripWithoutCallback(label) {
      return new Promise((resolve, reject) => {
        const socket = new net.Socket();
        let response = "";
        let settled = false;
        const finish = (error, value) => {
          if (settled) return;
          settled = true;
          socket.destroy();
          if (error) reject(error);
          else resolve(value);
        };
        socket.setEncoding("utf8");
        socket.setTimeout(10_000, () => {
          const error = new Error("TCP timeout");
          error.code = response ? "TCP_PARTIAL_RESPONSE" : "TCP_NO_ECHO";
          finish(error);
        });
        socket.once("connect", () => socket.write(label));
        socket.on("data", (chunk) => {
          response += chunk;
          if (response === label) finish(null, { label, response });
        });
        socket.on("error", (error) => finish(error));
        socket.connect(String(port), "127.0.0.1");
      });
    }

    let label = "child-start";
    const fixedKind = (error, fallback) => {
      const value = error && (error.code || error.name);
      return typeof value === "string" && /^[A-Za-z0-9_]+$/.test(value)
        ? value
        : fallback;
    };

    (async () => {
      const results = [];
      label = "direct-options";
      results.push(await roundTrip("direct-options", (callback) => {
        const socket = new net.Socket();
        socket.connect(
          {
            host: "127.0.0.1",
            port,
            family: 4,
            lookup() {
              const error = new Error("DNS lookup must not run for a literal IP");
              error.code = "SAMPLE_AUTH_UNEXPECTED_DNS";
              throw error;
            },
          },
          callback,
        );
        return socket;
      }));
      label = "hostname-alias";
      results.push(await roundTrip("normalized-options", (callback) =>
        net.connect(
          {
            hostname: "127.0.0.1",
            port: String(port),
            family: 4,
            lookup() {
              const error = new Error("DNS lookup must not run for a hostname alias");
              error.code = "SAMPLE_AUTH_UNEXPECTED_DNS";
              throw error;
            },
          },
          callback,
        ),
      ));
      label = "port-host";
      results.push(await roundTrip("port-host", (callback) =>
        net.connect(port, "127.0.0.1", callback),
      ));
      label = "string-port-host";
      results.push(await roundTrip("string-port-host", (callback) =>
        net.connect(String(port), "127.0.0.1", callback),
      ));
      label = "string-port-host-no-callback";
      results.push(await roundTripWithoutCallback("string-port-host-no-callback"));
      process.stdout.write(JSON.stringify(results));
    })().catch((error) => {
      process.stderr.write(
        \`SAMPLE_AUTH_NETWORK_GUARD_CHILD_FAILED label=\${label} kind=\${fixedKind(error, "unknown")}\`,
      );
      process.exitCode = 1;
    });
  `;

  const output = await runGuardedChild(childSource, address.port);
  const results = JSON.parse(output);
  assert.deepEqual(
    results.map(({ label }) => label),
    [
      "direct-options",
      "normalized-options",
      "port-host",
      "string-port-host",
      "string-port-host-no-callback",
    ],
  );
  for (const result of results) {
    if (result.label !== "string-port-host-no-callback") {
      assert.equal(result.callbackCount, 1);
      assert.equal(result.callbackThisIsSocket, true);
    }
    assert.equal(result.response, result.label);
  }
  assert.deepEqual(received.sort(), [
    "direct-options",
    "normalized-options",
    "port-host",
    "string-port-host",
    "string-port-host-no-callback",
  ]);
});

test("sample-auth network guard refuses unselected targets before lower-level connect", () => {
  const source = readFileSync(guardPath, "utf8");
  const lowerConnectCalls = [];
  class FakeSocket {}
  FakeSocket.prototype.connect = function connect(...args) {
    lowerConnectCalls.push({ args, socket: this });
    return { args };
  };
  const module = { exports: {} };
  const guardedRequire = (id) => {
    if (id === "node:net") return { Socket: FakeSocket };
    throw new Error("Unexpected module");
  };
  new Function("require", "module", "exports", "__filename", "__dirname", source)(
    guardedRequire,
    module,
    module.exports,
    guardPath,
    fileURLToPath(new URL("../../fixtures/sample-auth-app/scripts/", import.meta.url)),
  );

  const socket = new FakeSocket();
  assert.equal(typeof socket.connect, "function");
  const normalizedMarker = Symbol("normalizedArgs");
  const normalizedCallback = () => {};
  const normalizedArgs = [{ hostname: "127.0.0.1", port: 5432 }, normalizedCallback];
  normalizedArgs[normalizedMarker] = true;
  socket.connect(normalizedArgs);

  const directOptions = { hostname: "127.0.0.1", port: 5432 };
  const directCallback = () => {};
  socket.connect(directOptions, directCallback);

  const portHostCallback = () => {};
  socket.connect(5432, "127.0.0.1", portHostCallback);
  const stringPortCallback = () => {};
  socket.connect("5432", "127.0.0.1", stringPortCallback);
  socket.connect(String(5432), "127.0.0.1");
  assert.equal(lowerConnectCalls.length, 5);
  assert.equal(lowerConnectCalls[0].socket, socket);
  assert.equal(lowerConnectCalls[0].args[0][0].host, "127.0.0.1");
  assert.equal(lowerConnectCalls[0].args[0][1], normalizedCallback);
  assert.equal(lowerConnectCalls[0].args[0][normalizedMarker], true);
  assert.equal(normalizedArgs[0].host, undefined);
  assert.equal(lowerConnectCalls[1].socket, socket);
  assert.equal(lowerConnectCalls[1].args[0].host, "127.0.0.1");
  assert.equal(lowerConnectCalls[1].args[1], directCallback);
  assert.equal(directOptions.host, undefined);
  assert.deepEqual(lowerConnectCalls[2].args, [5432, "127.0.0.1", portHostCallback]);
  assert.deepEqual(lowerConnectCalls[3].args, ["5432", "127.0.0.1", stringPortCallback]);
  assert.deepEqual(lowerConnectCalls[4].args, ["5432", "127.0.0.1"]);

  lowerConnectCalls.length = 0;
  let callbackCalls = 0;
  for (const attempt of [
    () => socket.connect({ host: "203.0.113.7", port: 5432 }, () => (callbackCalls += 1)),
    () => socket.connect({ host: "example.invalid", port: 5432 }, () => (callbackCalls += 1)),
    () => socket.connect({ host: "::1", port: 5432 }, () => (callbackCalls += 1)),
    () => socket.connect({ hostname: "example.invalid", port: 5432 }, () => (callbackCalls += 1)),
    () => socket.connect({ hostname: "::1", port: 5432 }, () => (callbackCalls += 1)),
    () => socket.connect({ path: "/tmp/sample-auth.sock" }, () => (callbackCalls += 1)),
    () => socket.connect(5432, "192.0.2.9", () => (callbackCalls += 1)),
    () => socket.connect("0", "127.0.0.1", () => (callbackCalls += 1)),
    () => socket.connect("65536", "127.0.0.1", () => (callbackCalls += 1)),
    () => socket.connect("sample-auth.sock", "127.0.0.1", () => (callbackCalls += 1)),
    () =>
      socket.connect(
        { host: "127.0.0.1", hostname: "203.0.113.8", port: 5432 },
        () => (callbackCalls += 1),
      ),
  ]) {
    assert.throws(attempt, /SAMPLE_AUTH_NETWORK_REFUSED/);
  }
  assert.equal(lowerConnectCalls.length, 0);
  assert.equal(callbackCalls, 0);
});
