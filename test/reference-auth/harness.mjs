/**
 * Reusable setup/close entry for the real reference-app Auth P1 acceptance.
 *
 * The harness owns one temporary PG16 container, one in-memory mail sink, one
 * prebuilt Next server, and one Playwright browser. It exposes live objects to
 * optional, caller-supplied cases; cookies, OTPs, session tokens, invitation
 * tokens, and database URLs are never written to the evidence directory.
 */

import { spawn } from "node:child_process";
import { randomBytes, randomUUID } from "node:crypto";
import { access, mkdir, rename, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import { createServer as createNetServer } from "node:net";
import { basename, delimiter, dirname, join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { fileURLToPath, pathToFileURL } from "node:url";

const root = fileURLToPath(new URL("../../", import.meta.url));
const nextBin = join(root, "node_modules/next/dist/bin/next");
const hookPath = join(root, "test/reference-auth/next-email-hook.mjs");
const webRoot = join(root, "apps/web");
const nextBuildDir = join(webRoot, ".next");
const image = "postgres:16-alpine";
const pgRole = "nexty_reference_auth_test";
const maxMailBodyBytes = 1_000_000;
const failurePhases = new Set(["setup", "core", "extra", "cleanup", "evidence", "run"]);
const safeErrorTypePattern = /^[A-Za-z_$][A-Za-z0-9_$.-]{0,80}$/;
const safeCaseNamePattern = /^[\p{L}\p{N}][\p{L}\p{N} .:_()+/'-]{0,179}$/u;

const sandboxExec =
  process.env.REFERENCE_AUTH_SANDBOX_EXEC ||
  (process.platform === "darwin" ? "/usr/bin/sandbox-exec" : "");
const loopbackOnlyProfile =
  '(version 1)(allow default)(deny network-outbound)(allow network-outbound (remote ip "localhost:*"))';

function safeFailureField(value, fallback) {
  if (typeof value !== "string") return fallback;
  const text = value.trim();
  return safeCaseNamePattern.test(text) ? text : fallback;
}

function safeFailureErrorType(value) {
  if (typeof value !== "string" || !safeErrorTypePattern.test(value)) return "Error";
  return value;
}

function safeProcessToken(value, fallback, pattern) {
  if (typeof value !== "string" || !pattern.test(value)) return fallback;
  return value;
}

function findProcessFailure(error, depth = 0) {
  if (!error || depth > 4) return null;
  if (error.referenceAuthProcessFailure) return error.referenceAuthProcessFailure;
  if (!Array.isArray(error.errors)) return null;
  for (const cause of error.errors) {
    const found = findProcessFailure(cause, depth + 1);
    if (found) return found;
  }
  return null;
}

function processFailureDetails(error) {
  const raw = findProcessFailure(error);
  if (!raw) return null;
  return {
    operation: safeProcessToken(raw.operation, "external-process", /^[a-z][a-z0-9-]{0,63}$/),
    command: safeProcessToken(raw.command, "command", /^[A-Za-z0-9._+-]{1,80}$/),
    exitCode: Number.isInteger(raw.exitCode) ? raw.exitCode : null,
    exitSignal: safeProcessToken(raw.exitSignal, null, /^[A-Z0-9+.-]{1,24}$/),
    failureKind: safeProcessToken(raw.failureKind, "process-failure", /^[a-z][a-z0-9-]{0,40}$/),
  };
}

function attachProcessFailure(error, details) {
  const normalized = {
    operation: safeProcessToken(details?.operation, "external-process", /^[a-z][a-z0-9-]{0,63}$/),
    command: safeProcessToken(details?.command, "command", /^[A-Za-z0-9._+-]{1,80}$/),
    exitCode: Number.isInteger(details?.exitCode) ? details.exitCode : null,
    exitSignal: safeProcessToken(details?.exitSignal, null, /^[A-Z0-9+.-]{1,24}$/),
    failureKind: safeProcessToken(
      details?.failureKind,
      "process-failure",
      /^[a-z][a-z0-9-]{0,40}$/,
    ),
  };
  Object.defineProperty(error, "referenceAuthProcessFailure", {
    value: normalized,
    configurable: true,
  });
  return error;
}

function processFailureError(message, details) {
  return attachProcessFailure(new Error(message), details);
}

function safeCleanupFailures(error) {
  if (!Array.isArray(error?.cleanupFailures)) return [];
  return error.cleanupFailures.flatMap((failure) => {
    const resourceName =
      typeof failure?.resourceName === "string" &&
      /^[A-Za-z][A-Za-z0-9]{0,40}$/.test(failure.resourceName)
        ? failure.resourceName
        : null;
    return resourceName
      ? [
          {
            resourceName,
            errorType: safeFailureErrorType(failure.errorType),
          },
        ]
      : [];
  });
}

function normalizeFailure(error, fallback = {}) {
  const raw = error?.referenceAuthFailure;
  const requestedPhase = typeof raw?.phase === "string" ? raw.phase : fallback.phase;
  return {
    phase: failurePhases.has(requestedPhase) ? requestedPhase : "run",
    caseName: safeFailureField(raw?.caseName ?? fallback.caseName, "acceptance"),
    errorType: safeFailureErrorType(raw?.errorType ?? fallback.errorType ?? error?.name),
  };
}

function normalizeResult(result, index) {
  const status = result?.status === "pass" ? "pass" : "fail";
  const normalized = {
    name: safeFailureField(result?.name, `case-${index + 1}`),
    status,
    durationMs: Math.max(0, Math.round(Number(result?.durationMs) || 0)),
  };
  if (status === "fail") normalized.errorType = safeFailureErrorType(result?.errorType);
  return normalized;
}

function attachFailure(error, fallback) {
  const failure = normalizeFailure(error, fallback);
  const target =
    error && (typeof error === "object" || typeof error === "function")
      ? error
      : new Error("Reference-auth acceptance failed");
  try {
    Object.defineProperty(target, "referenceAuthFailure", {
      value: failure,
      configurable: true,
    });
  } catch {
    const wrapped = new Error("Reference-auth acceptance failed");
    Object.defineProperty(wrapped, "referenceAuthFailure", {
      value: failure,
      configurable: true,
    });
    return wrapped;
  }
  return target;
}

function attachSafeResults(error, results) {
  const safeResults = results.map(normalizeResult);
  try {
    Object.defineProperty(error, "referenceAuthResults", {
      value: safeResults,
      configurable: true,
    });
  } catch {
    // The summary is still written; CLI output can fall back to a generic type.
  }
}

export function referenceAuthFailureDetails(error, fallback = {}) {
  return {
    failure: normalizeFailure(error, fallback),
    results: Array.isArray(error?.referenceAuthResults)
      ? error.referenceAuthResults.map(normalizeResult)
      : [],
    cleanupFailures: safeCleanupFailures(error),
    processFailure: processFailureDetails(error),
  };
}

function cleanEnvironment(source = process.env) {
  const env = {};
  for (const key of [
    "HOME",
    "USERPROFILE",
    "TMPDIR",
    "TEMP",
    "TMP",
    "SystemRoot",
    "SYSTEMROOT",
    "ComSpec",
    "COMSPEC",
    "PATHEXT",
  ]) {
    if (source[key]) env[key] = source[key];
  }
  env.PATH = [dirname(process.execPath), source.PATH].filter(Boolean).join(delimiter);
  const nullConfig = process.platform === "win32" ? "NUL" : "/dev/null";
  env.NPM_CONFIG_USERCONFIG = nullConfig;
  env.npm_config_userconfig = nullConfig;
  env.NPM_CONFIG_GLOBALCONFIG = nullConfig;
  env.NPM_CONFIG_OFFLINE = "true";
  env.COREPACK_ENABLE_NETWORK = "0";
  return env;
}

function assertLocalDockerEndpoint(endpoint) {
  if (!/^(unix:\/\/\/|npipe:\/\/)/.test(endpoint)) {
    throw new Error("Only a local Docker socket is allowed; remote Docker daemons are refused");
  }
}

function throwIfAborted(signal) {
  if (signal?.aborted) {
    throw new DOMException("Reference-auth acceptance was aborted", "AbortError");
  }
}

export async function runProcess(
  command,
  args,
  {
    cwd = root,
    env = cleanEnvironment(),
    quiet = false,
    allowFailure = false,
    operation = "external-process",
    commandName = basename(command),
    signal,
  } = {},
) {
  throwIfAborted(signal);
  return await new Promise((resolve, reject) => {
    const child = spawn(command, args, {
      cwd,
      env,
      stdio: ["ignore", "pipe", "pipe"],
    });
    const onAbort = () => {
      if (child.exitCode === null && !child.signalCode) child.kill("SIGTERM");
    };
    signal?.addEventListener("abort", onAbort, { once: true });
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (chunk) => {
      const text = String(chunk);
      stdout += text;
      if (!quiet) process.stdout.write(text);
    });
    child.stderr.on("data", (chunk) => {
      const text = String(chunk);
      stderr += text;
      if (!quiet) process.stderr.write(text);
    });
    child.on("error", () => {
      signal?.removeEventListener("abort", onAbort);
      reject(
        attachProcessFailure(new Error("Reference-auth child process could not start"), {
          operation,
          command: commandName,
          exitCode: null,
          exitSignal: null,
          failureKind: "spawn-error",
        }),
      );
    });
    child.on("close", (exitCode, exitSignal) => {
      signal?.removeEventListener("abort", onAbort);
      if (signal?.aborted) {
        reject(new DOMException("Reference-auth acceptance was aborted", "AbortError"));
        return;
      }
      if (exitCode === 0 || allowFailure) {
        resolve({
          code: exitCode,
          signal: exitSignal,
          stdout: stdout.trim(),
          stderr: stderr.trim(),
        });
      } else {
        // Child output can contain request data or connection URLs. Keep it in
        // memory for the immediate caller, but never echo it through errors
        // that may be persisted by the acceptance runner.
        reject(
          attachProcessFailure(new Error("Reference-auth child process failed"), {
            operation,
            command: commandName,
            exitCode,
            exitSignal,
            failureKind: "non-zero-exit",
          }),
        );
      }
    });
  });
}

async function assertRuntime(signal) {
  if (process.version !== "v24.15.0") {
    throw new Error(`Node v24.15.0 is required; found ${process.version}`);
  }
  if (!sandboxExec) {
    throw new Error("An OS-level loopback-only sandbox executable is required");
  }
  await access(sandboxExec);
  await access("/usr/bin/true");
  await runProcess(sandboxExec, ["-p", loopbackOnlyProfile, "/usr/bin/true"], {
    quiet: true,
    operation: "sandbox-profile-check",
    commandName: "true",
    signal,
  });
  const { stdout } = await runProcess("pnpm", ["--version"], {
    quiet: true,
    operation: "runtime-pnpm-version",
    commandName: "pnpm",
    signal,
  });
  if (stdout !== "10.26.0") {
    throw new Error(`pnpm 10.26.0 is required; found ${stdout}`);
  }
  await access(process.execPath);
}

function sandboxed(command, args) {
  return {
    command: sandboxExec,
    args: ["-p", loopbackOnlyProfile, command, ...args],
  };
}

async function pathExists(path) {
  try {
    await access(path);
    return true;
  } catch {
    return false;
  }
}

function requiredPath(value, name) {
  if (!value?.trim()) {
    throw new Error(`${name} is required and must point to an existing local asset`);
  }
  return value.trim();
}

async function requiredExistingPath(value, name) {
  const path = requiredPath(value, name);
  try {
    await access(path);
  } catch {
    throw new Error(`${name} must point to an existing local asset`);
  }
  return path;
}

async function chooseNextOrigin() {
  const configured = process.env.REFERENCE_AUTH_ORIGIN || "http://127.0.0.1:31337";
  const url = new URL(configured);
  if (url.protocol !== "http:" || url.hostname !== "127.0.0.1") {
    throw new Error("REFERENCE_AUTH_ORIGIN must be an explicit loopback http origin");
  }
  if (url.pathname !== "/" || url.search || url.hash) {
    throw new Error("REFERENCE_AUTH_ORIGIN must contain only scheme, host, and port");
  }
  const port = Number(url.port);
  if (!Number.isInteger(port) || port < 1024 || port > 65535) {
    throw new Error("REFERENCE_AUTH_ORIGIN must use an explicit non-privileged port");
  }

  const probe = createNetServer();
  await new Promise((resolve, reject) => {
    probe.once("error", reject);
    probe.listen(port, "127.0.0.1", resolve);
  });
  await new Promise((resolve) => probe.close(resolve));
  return { url: `http://127.0.0.1:${port}`, port };
}

async function createMailSink() {
  const token = `re_${randomBytes(32).toString("base64url")}`;
  const mails = [];
  let sequence = 0;

  const server = createServer(async (request, response) => {
    if (request.method !== "POST") {
      response.writeHead(405).end();
      return;
    }
    if (request.headers.authorization !== `Bearer ${token}`) {
      response.writeHead(401, { "content-type": "application/json" });
      response.end(JSON.stringify({ name: "unauthorized", message: "Synthetic sink only" }));
      return;
    }

    const declaredLength = Number(request.headers["content-length"] || 0);
    if (
      !Number.isFinite(declaredLength) ||
      declaredLength < 0 ||
      declaredLength > maxMailBodyBytes
    ) {
      response.writeHead(413, { "content-type": "application/json" });
      response.end(JSON.stringify({ name: "payload_too_large", message: "Synthetic sink only" }));
      return;
    }

    let raw = "";
    for await (const chunk of request) {
      raw += chunk;
      if (Buffer.byteLength(raw, "utf8") > maxMailBodyBytes) {
        response.writeHead(413, { "content-type": "application/json" });
        response.end(JSON.stringify({ name: "payload_too_large", message: "Synthetic sink only" }));
        return;
      }
    }

    let payload = {};
    try {
      payload = raw ? JSON.parse(raw) : {};
    } catch {
      response.writeHead(400, { "content-type": "application/json" });
      response.end(JSON.stringify({ name: "invalid_json", message: "Invalid synthetic mail" }));
      return;
    }

    const subject = String(payload.subject ?? "");
    const body = `${payload.html ?? ""}\n${payload.text ?? ""}`;
    const recipients = (Array.isArray(payload.to) ? payload.to : [payload.to])
      .flatMap((entry) =>
        typeof entry === "string"
          ? [entry]
          : entry && typeof entry === "object" && typeof entry.email === "string"
            ? [entry.email]
            : [],
      )
      .map((email) => email.toLowerCase());
    const otp = subject.match(/verification code:\s*(\d{6})/i)?.[1] ?? null;
    const invitationId =
      body.match(/\/accept-invitation\/([0-9a-f-]{36})/i)?.[1] ??
      body.match(/\/accept-invitation\/([a-z0-9-]+)/i)?.[1] ??
      null;

    sequence += 1;
    mails.push({
      id: randomUUID(),
      sequence,
      recipients,
      subject,
      otp,
      invitationId,
      createdAt: new Date(),
    });

    response.writeHead(200, { "content-type": "application/json" });
    response.end(JSON.stringify({ id: randomUUID() }));
  });

  try {
    await new Promise((resolve, reject) => {
      server.once("error", reject);
      server.listen(0, "127.0.0.1", resolve);
    });
  } catch (error) {
    await new Promise((resolve) => server.close(resolve));
    throw error;
  }
  const address = server.address();
  if (!address || typeof address === "string") {
    throw new Error("Synthetic mail sink did not bind a loopback port");
  }
  const url = `http://127.0.0.1:${address.port}`;

  return {
    token,
    url,
    get sequence() {
      return sequence;
    },
    async waitFor({ to, kind, after = 0, timeoutMs = 20_000 }) {
      const email = String(to).toLowerCase();
      const deadline = Date.now() + timeoutMs;
      while (Date.now() < deadline) {
        const match = mails.find(
          (mail) =>
            mail.sequence > after &&
            mail.recipients.includes(email) &&
            (kind === "otp" ? !!mail.otp : kind === "invitation" ? !!mail.invitationId : true),
        );
        if (match) {
          return {
            id: match.id,
            sequence: match.sequence,
            to: email,
            subject: match.subject,
            otp: match.otp,
            invitationId: match.invitationId,
            invitationPath: match.invitationId ? `/accept-invitation/${match.invitationId}` : null,
          };
        }
        await delay(100);
      }
      throw new Error(`Synthetic ${kind ?? "mail"} was not delivered to the requested recipient`);
    },
    async close() {
      server.closeAllConnections?.();
      await new Promise((resolve) => server.close(resolve));
    },
  };
}

async function startPostgres(hostEnv, { signal } = {}) {
  throwIfAborted(signal);
  const endpoint =
    hostEnv.DOCKER_HOST ||
    (
      await runProcess("docker", ["context", "inspect", "--format", "{{.Endpoints.docker.Host}}"], {
        env: hostEnv,
        quiet: true,
        operation: "docker-context-inspect",
        signal,
      })
    ).stdout;
  assertLocalDockerEndpoint(endpoint);
  await runProcess("docker", ["image", "inspect", image], {
    env: hostEnv,
    quiet: true,
    operation: "docker-image-inspect",
    signal,
  });

  const owner = randomUUID();
  const container = `nexty-reference-auth-pg-${owner}`;
  const password = randomBytes(24).toString("hex");
  let created = false;

  async function closeOwnedContainer() {
    if (!created) return;
    let label;
    try {
      label = (
        await runProcess(
          "docker",
          [
            "inspect",
            "--format",
            '{{index .Config.Labels "nexty.reference-auth.owner"}}',
            container,
          ],
          {
            env: hostEnv,
            quiet: true,
            allowFailure: true,
            operation: "docker-container-label",
          },
        )
      ).stdout;
    } catch {
      label = "";
    }
    if (!label) return;
    if (label !== owner) {
      throw new Error("Refusing to stop a PostgreSQL container owned by another run");
    }
    await runProcess("docker", ["stop", "--timeout", "5", container], {
      env: hostEnv,
      quiet: true,
      operation: "docker-container-stop",
    });
    for (let attempt = 0; attempt < 100; attempt += 1) {
      const ids = (
        await runProcess("docker", ["ps", "-aq", "--filter", `name=^/${container}$`], {
          env: hostEnv,
          quiet: true,
          operation: "docker-container-lookup",
        })
      ).stdout;
      if (!ids) return;
      await delay(100);
    }
    throw new Error("Synthetic PostgreSQL container did not finish removing");
  }

  try {
    // The unique container name is safe to probe if the CLI is interrupted
    // after Docker accepted `run` but before this process receives its exit.
    created = true;
    await runProcess(
      "docker",
      [
        "run",
        "--rm",
        "-d",
        "--pull=never",
        "--name",
        container,
        "--label",
        `nexty.reference-auth.owner=${owner}`,
        "--tmpfs",
        "/var/lib/postgresql/data:rw",
        "-e",
        `POSTGRES_USER=${pgRole}`,
        "-e",
        `POSTGRES_PASSWORD=${password}`,
        "-p",
        "127.0.0.1::5432",
        image,
      ],
      {
        env: hostEnv,
        quiet: true,
        operation: "docker-container-start",
        signal,
      },
    );
    let ready = false;
    for (let attempt = 0; attempt < 160; attempt += 1) {
      throwIfAborted(signal);
      try {
        await runProcess(
          "docker",
          ["exec", container, "pg_isready", "-h", "127.0.0.1", "-U", pgRole],
          {
            env: hostEnv,
            quiet: true,
            operation: "docker-pg-ready",
            signal,
          },
        );
        ready = true;
        break;
      } catch {
        await delay(250);
      }
    }
    if (!ready) throw new Error("Synthetic PostgreSQL did not become ready");

    const binding = (
      await runProcess("docker", ["port", container, "5432/tcp"], {
        env: hostEnv,
        quiet: true,
        operation: "docker-container-port",
        signal,
      })
    ).stdout;
    if (!/^127\.0\.0\.1:\d+$/.test(binding)) {
      throw new Error("Synthetic PostgreSQL is not exclusively bound to 127.0.0.1");
    }
    const port = Number(binding.split(":")[1]);
    const connectionString = `postgresql://${pgRole}:${encodeURIComponent(password)}@127.0.0.1:${port}/nexty_reference_auth`;
    const database = "nexty_reference_auth";
    await runProcess("docker", ["exec", container, "createdb", "-U", pgRole, database], {
      env: hostEnv,
      quiet: true,
      operation: "docker-createdb",
      signal,
    });

    return {
      owner,
      container,
      database,
      connectionString,
      close: closeOwnedContainer,
    };
  } catch (error) {
    try {
      await closeOwnedContainer();
    } catch (cleanupError) {
      throw new AggregateError(
        [error, cleanupError],
        "Synthetic PostgreSQL startup and cleanup failed",
      );
    }
    throw error;
  }
}

async function migrateAppDatabase(env, { signal } = {}) {
  const command = sandboxed("pnpm", ["--filter", "@niu/web", "db:migrate"]);
  await runProcess(command.command, command.args, {
    cwd: root,
    env,
    quiet: true,
    operation: "product-db-migrate",
    commandName: "pnpm",
    signal,
  });
}

async function buildNextCold(env, { signal, backupRoot } = {}) {
  throwIfAborted(signal);
  const backupDirectory =
    typeof backupRoot === "string" && backupRoot.trim() ? backupRoot : dirname(nextBuildDir);
  await mkdir(backupDirectory, { recursive: true });
  const backup = join(backupDirectory, `.next.reference-auth-backup-${randomUUID()}`);
  const state = {
    directory: nextBuildDir,
    backup: null,
    built: false,
  };

  try {
    if (await pathExists(nextBuildDir)) {
      await rename(nextBuildDir, backup);
      state.backup = backup;
    }
    const command = sandboxed("pnpm", ["--filter", "@niu/web", "build"]);
    await runProcess(command.command, command.args, {
      cwd: root,
      env,
      quiet: true,
      operation: "next-build",
      commandName: "pnpm",
      signal,
    });
    if (!(await pathExists(nextBuildDir))) {
      throw new Error("The reference app build did not produce .next");
    }
    state.built = true;
    return state;
  } catch (error) {
    try {
      await restoreNextBuild(state);
    } catch (cleanupError) {
      throw new AggregateError(
        [error, cleanupError],
        "Reference app build and .next restoration failed",
      );
    }
    throw error;
  }
}

async function restoreNextBuild(state) {
  if (!state) return;
  if (await pathExists(state.directory)) {
    await rm(state.directory, { recursive: true, force: true });
  }
  if (state.backup && (await pathExists(state.backup))) {
    await rename(state.backup, state.directory);
    state.backup = null;
  }
  state.built = false;
}

function startNext({ env, port, logs, signal }) {
  throwIfAborted(signal);
  const command = sandboxed(process.execPath, [
    nextBin,
    "start",
    "-H",
    "127.0.0.1",
    "-p",
    String(port),
  ]);
  const child = spawn(command.command, command.args, {
    cwd: join(root, "apps/web"),
    env,
    stdio: ["ignore", "pipe", "pipe"],
  });
  child.__referenceAuthSpawnFailed = false;
  child.once("error", () => {
    child.__referenceAuthSpawnFailed = true;
  });
  const append = (chunk) => {
    for (const line of String(chunk).split("\n")) {
      if (!line.trim()) continue;
      logs.push(line);
      if (logs.length > 120) logs.shift();
    }
  };
  child.stdout.on("data", append);
  child.stderr.on("data", append);
  return child;
}

async function waitForNext(baseUrl, child, signal) {
  const deadline = Date.now() + 45_000;
  while (Date.now() < deadline) {
    throwIfAborted(signal);
    if (child.__referenceAuthSpawnFailed) {
      throw processFailureError("Next could not start", {
        operation: "next-start",
        command: "next",
        exitCode: null,
        exitSignal: null,
        failureKind: "spawn-error",
      });
    }
    if (child.exitCode !== null || child.signalCode) {
      throw processFailureError("Next exited before readiness", {
        operation: "next-start",
        command: "next",
        exitCode: child.exitCode,
        exitSignal: child.signalCode,
        failureKind: "exited-before-ready",
      });
    }
    try {
      const response = await fetch(`${baseUrl}/login`, { redirect: "manual" });
      if (response.status < 500) return;
    } catch {
      // The server is still binding.
    }
    await delay(250);
  }
  throw processFailureError("Next server did not become ready", {
    operation: "next-start",
    command: "next",
    exitCode: child.exitCode,
    exitSignal: child.signalCode,
    failureKind: "readiness-timeout",
  });
}

async function stopChild(child) {
  if (!child || child.exitCode !== null || child.signalCode) return;
  const exited = new Promise((resolve) => child.once("exit", () => resolve(true)));
  if (!child.kill("SIGTERM")) {
    if (child.exitCode !== null || child.signalCode) return;
    throw processFailureError("Failed to terminate the reference-auth Next process", {
      operation: "next-stop",
      command: "next",
      exitCode: child.exitCode,
      exitSignal: child.signalCode,
      failureKind: "sigterm-failed",
    });
  }
  if (await Promise.race([exited, delay(8_000, false)])) return;
  if (!child.kill("SIGKILL") && child.exitCode === null && !child.signalCode) {
    throw processFailureError("Failed to force-stop the reference-auth Next process", {
      operation: "next-stop",
      command: "next",
      exitCode: child.exitCode,
      exitSignal: child.signalCode,
      failureKind: "sigkill-failed",
    });
  }
  if (await Promise.race([exited, delay(2_000, false)])) return;
  throw processFailureError("The reference-auth Next process is still running after SIGKILL", {
    operation: "next-stop",
    command: "next",
    exitCode: child.exitCode,
    exitSignal: child.signalCode,
    failureKind: "sigkill-timeout",
  });
}

const cleanupBindings = new WeakMap();

function bindCleanupOwner(owner, binding) {
  cleanupBindings.set(owner, binding);
  return owner;
}

function cleanupBindingForOwner(owner) {
  const binding =
    owner && (typeof owner === "object" || typeof owner === "function")
      ? cleanupBindings.get(owner)
      : null;
  if (!binding) {
    throw new TypeError("Reference-auth cleanup owner is not registered");
  }
  return binding;
}

function remainingCleanupResources(resources) {
  const remaining = [];
  for (const key of ["next", "pg", "mail", "db", "browser", "nextBuild"]) {
    if (resources[key]) remaining.push(key);
  }
  if (resources.browserContexts?.size > 0) remaining.push("browserContexts");
  return remaining;
}

async function releaseReferenceAuthResources(resources) {
  const failures = [];

  async function attempt(resourceName, release, clear) {
    try {
      await release();
      clear?.();
      return true;
    } catch (error) {
      failures.push({ resourceName, error });
      return false;
    }
  }

  let browserContextsClosed = true;
  if (resources.browserContexts?.size > 0) {
    browserContextsClosed = await attempt("browserContexts", () =>
      resources.closeBrowserContexts(),
    );
  }
  if (resources.browser && browserContextsClosed) {
    await attempt(
      "browser",
      () => resources.browser.close(),
      () => {
        resources.browser = null;
      },
    );
  }
  if (resources.next) {
    const nextStopped = await attempt(
      "next",
      () => stopChild(resources.next),
      () => {
        resources.next = null;
      },
    );
    if (!nextStopped) {
      resources.closed = false;
      const error = new AggregateError(
        failures.map((failure) => failure.error),
        "Reference-auth acceptance cleanup failed",
      );
      Object.defineProperty(error, "cleanupFailures", {
        value: failures.map((failure) => ({
          resourceName: failure.resourceName,
          errorType: safeFailureErrorType(failure.error?.name),
        })),
        configurable: true,
      });
      throw error;
    }
  }
  if (resources.db) {
    await attempt(
      "db",
      () => resources.db.end({ timeout: 5 }),
      () => {
        resources.db = null;
      },
    );
  }
  if (resources.mail) {
    await attempt(
      "mail",
      () => resources.mail.close(),
      () => {
        resources.mail = null;
      },
    );
  }
  if (resources.pg) {
    await attempt(
      "pg",
      () => resources.pg.close(),
      () => {
        resources.pg = null;
      },
    );
  }
  if (resources.nextBuild) {
    await attempt(
      "nextBuild",
      () => restoreNextBuild(resources.nextBuild),
      () => {
        resources.nextBuild = null;
      },
    );
  }

  resources.closed = remainingCleanupResources(resources).length === 0;
  if (failures.length > 0) {
    const error = new AggregateError(
      failures.map((failure) => failure.error),
      "Reference-auth acceptance cleanup failed",
    );
    Object.defineProperty(error, "cleanupFailures", {
      value: failures.map((failure) => ({
        resourceName: failure.resourceName,
        errorType: safeFailureErrorType(failure.error?.name),
      })),
      configurable: true,
    });
    throw error;
  }
}

function browserOriginAllowed(raw, baseUrl) {
  const url = new URL(raw);
  if (!["http:", "https:", "ws:", "wss:"].includes(url.protocol)) return true;
  if (url.protocol === "ws:") url.protocol = "http:";
  if (url.protocol === "wss:") url.protocol = "https:";
  return url.origin === new URL(baseUrl).origin;
}

function browserWebSocketAllowed(raw, baseUrl) {
  try {
    const url = new URL(raw);
    if (!["ws:", "wss:"].includes(url.protocol)) return false;
    url.protocol = url.protocol === "wss:" ? "https:" : "http:";
    return url.origin === new URL(baseUrl).origin;
  } catch {
    return false;
  }
}

export async function setupReferenceAuthAcceptance(options = {}) {
  const signal = options.signal;
  await assertRuntime(signal);
  const evidenceDir = requiredPath(
    options.evidenceDir || process.env.REFERENCE_AUTH_EVIDENCE_DIR,
    "REFERENCE_AUTH_EVIDENCE_DIR",
  );
  const playwrightPath = await requiredExistingPath(
    options.playwrightModule || process.env.REFERENCE_AUTH_PLAYWRIGHT_MODULE,
    "REFERENCE_AUTH_PLAYWRIGHT_MODULE",
  );
  const chromiumPath = await requiredExistingPath(
    options.chromiumExecutable || process.env.REFERENCE_AUTH_CHROMIUM_EXECUTABLE,
    "REFERENCE_AUTH_CHROMIUM_EXECUTABLE",
  );
  await mkdir(evidenceDir, { recursive: true });

  const hostEnv = cleanEnvironment();
  if (process.env.DOCKER_HOST) hostEnv.DOCKER_HOST = process.env.DOCKER_HOST;
  if (process.env.DOCKER_CONTEXT) hostEnv.DOCKER_CONTEXT = process.env.DOCKER_CONTEXT;

  const browserContexts = new Set();
  const resources = {
    pg: null,
    mail: null,
    db: null,
    next: null,
    nextBuild: null,
    browser: null,
    browserContexts,
    closed: false,
    closeBrowserContexts: async () => {
      const contexts = [...browserContexts];
      const settled = await Promise.allSettled(
        contexts.map((browserContext) => browserContext.close()),
      );
      const failures = [];
      settled.forEach((result, index) => {
        if (result.status === "fulfilled") {
          browserContexts.delete(contexts[index]);
        } else {
          failures.push(result.reason);
        }
      });
      if (failures.length > 0) {
        throw new AggregateError(failures, "Failed to close reference-auth browser contexts");
      }
    },
  };
  const cleanupBinding = {
    resources,
    promise: null,
  };
  bindCleanupOwner(resources, cleanupBinding);
  options.onState?.(resources);

  try {
    throwIfAborted(signal);
    const origin = await chooseNextOrigin();
    resources.mail = await createMailSink();
    resources.pg = await startPostgres(hostEnv, { signal });

    const nextLogs = [];
    const authSecret = randomBytes(48).toString("base64url");
    const nextEnv = {
      ...hostEnv,
      NODE_ENV: "production",
      CI: "1",
      NEXT_TELEMETRY_DISABLED: "1",
      NODE_OPTIONS: `--import=${pathToFileURL(hookPath).href}`,
      DATABASE_URL: resources.pg.connectionString,
      BETTER_AUTH_SECRET: authSecret,
      NEXT_PUBLIC_SITE_URL: origin.url,
      NEXT_PUBLIC_BETTER_AUTH_URL: origin.url,
      DEFAULT_ADMIN_EMAIL: "reference-auth-admin@example.invalid",
      DEFAULT_ADMIN_NAME: "Synthetic Admin",
      DEFAULT_EMAIL_PROVIDER: "resend",
      RESEND_API_KEY: resources.mail.token,
      RESEND_BASE_URL: resources.mail.url,
      DISABLE_AI: "true",
      DISABLE_NANO: "true",
      DISABLE_PURCHASE: "true",
      NEXT_PUBLIC_RATE_LIMIT_ENABLED: "false",
    };
    await migrateAppDatabase(nextEnv, { signal });

    const postgres = (await import("postgres")).default;
    resources.db = postgres(resources.pg.connectionString, { max: 12 });

    resources.nextBuild = await buildNextCold(nextEnv, {
      signal,
      backupRoot: evidenceDir,
    });
    throwIfAborted(signal);
    resources.next = startNext({
      env: nextEnv,
      port: origin.port,
      logs: nextLogs,
      signal,
    });
    await waitForNext(origin.url, resources.next, signal);

    const { chromium } = await import(pathToFileURL(playwrightPath).href);
    throwIfAborted(signal);
    resources.browser = await chromium.launch({
      executablePath: chromiumPath,
      headless: true,
      args: [
        "--disable-background-networking",
        "--disable-component-update",
        "--disable-domain-reliability",
        "--disable-sync",
        "--no-pings",
        "--no-first-run",
      ],
    });

    async function newBrowserContext({ label = "case", mobile = false } = {}) {
      throwIfAborted(signal);
      const context = await resources.browser.newContext({
        baseURL: origin.url,
        locale: "zh-CN",
        timezoneId: "Asia/Singapore",
        viewport: mobile ? { width: 390, height: 844 } : { width: 1440, height: 1000 },
        isMobile: mobile,
        hasTouch: mobile,
        deviceScaleFactor: mobile ? 2 : 1,
        serviceWorkers: "block",
      });
      browserContexts.add(context);
      await context.route("**/*", async (route) => {
        if (browserOriginAllowed(route.request().url(), origin.url)) {
          await route.continue();
        } else {
          await route.abort("blockedbyclient");
        }
      });
      await context.routeWebSocket(
        () => true,
        async (webSocketRoute) => {
          if (!browserWebSocketAllowed(webSocketRoute.url(), origin.url)) {
            await webSocketRoute.close({
              code: 1008,
              reason: "External WebSocket blocked by local reference-auth acceptance",
            });
            return;
          }
          webSocketRoute.connectToServer();
        },
      );
      context.__referenceAuthLabel = label;
      return context;
    }

    async function openPage(browserContext) {
      const page = await browserContext.newPage();
      page.__referenceAuthErrors = [];
      page.on("pageerror", (error) => {
        page.__referenceAuthErrors.push(error.message.slice(0, 300));
      });
      return page;
    }

    async function getUserByEmail(email) {
      const [row] = await resources.db`
        select id, email, banned, ban_expires
        from "user"
        where lower(email) = ${email.toLowerCase()}
        limit 1
      `;
      return row ?? null;
    }

    async function queryTeamState(organizationId) {
      const [members, invitations, sessions] = await Promise.all([
        resources.db`
          select id, user_id, role
          from member
          where organization_id = ${organizationId}
          order by id
        `,
        resources.db`
          select id, email, role, status, expires_at
          from invitation
          where organization_id = ${organizationId}
          order by id
        `,
        resources.db`
          select id, user_id, active_organization_id
          from session
          where user_id in (
            select user_id from member where organization_id = ${organizationId}
          )
          order by id
        `,
      ]);
      return {
        members: members.map((row) => ({
          id: row.id,
          userId: row.user_id,
          role: row.role,
        })),
        invitations: invitations.map((row) => ({
          id: row.id,
          email: row.email,
          role: row.role,
          status: row.status,
          expiresAt: row.expires_at,
        })),
        sessions: sessions.map((row) => ({
          id: row.id,
          userId: row.user_id,
          activeOrganizationId: row.active_organization_id,
        })),
      };
    }

    async function createTeamSubscription({ organizationId, userId, planId = "team-monthly" }) {
      const now = new Date();
      const end = new Date(now.getTime() + 30 * 24 * 60 * 60 * 1000);
      const [row] = await resources.db`
        insert into subscriptions (
          user_id,
          organization_id,
          plan_id,
          provider,
          provider_subscription_id,
          status,
          interval,
          current_period_start,
          current_period_end,
          monthly_credits
        ) values (
          ${userId},
          ${organizationId},
          ${planId},
          'stripe',
          ${`sub_synthetic_${randomUUID()}`},
          'active',
          'month',
          ${now},
          ${end},
          10000
        )
        returning id, plan_id, status
      `;
      await resources.db`
        insert into organization_credit_balances (
          organization_id,
          subscription_credits,
          purchased_credits
        ) values (${organizationId}, 10000, 0)
        on conflict (organization_id) do nothing
      `;
      return row;
    }

    async function insertInvitation({
      organizationId,
      inviterId,
      email,
      role = "member",
      expiresAt = new Date(Date.now() + 48 * 60 * 60 * 1000),
      status = "pending",
    }) {
      const [row] = await resources.db`
        insert into invitation (
          organization_id,
          email,
          role,
          status,
          expires_at,
          inviter_id
        ) values (
          ${organizationId},
          ${email.toLowerCase()},
          ${role},
          ${status},
          ${expiresAt},
          ${inviterId}
        )
        returning id, email, role, status, expires_at
      `;
      return row;
    }

    async function apiRequest(browserContext, path, { method = "POST", body } = {}) {
      const response = await browserContext.request.fetch(`${origin.url}${path}`, {
        method,
        headers: {
          origin: origin.url,
          ...(body === undefined ? {} : { "content-type": "application/json" }),
        },
        data: body,
        failOnStatusCode: false,
      });
      const text = await response.text();
      let json = null;
      try {
        json = text ? JSON.parse(text) : null;
      } catch {
        json = null;
      }
      return { status: response.status(), json, text };
    }

    const context = {
      root,
      evidenceDir,
      baseUrl: origin.url,
      db: resources.db,
      sql: resources.db,
      inbox: resources.mail,
      browser: resources.browser,
      nextLogs,
      newBrowserContext,
      openPage,
      getUserByEmail,
      queryTeamState,
      createTeamSubscription,
      insertInvitation,
      apiRequest,
      cleanupState: () => ({
        nextPid: resources.next?.pid ?? null,
        browserConnected: !!resources.browser?.isConnected(),
        pgContainer: resources.pg?.container ?? null,
        cleanupPending: !!cleanupBinding.promise,
        remainingResources: remainingCleanupResources(resources),
      }),
      close() {
        return closeReferenceAuthAcceptance(context);
      },
      async closeBrowserContexts() {
        await resources.closeBrowserContexts();
      },
    };
    bindCleanupOwner(context, cleanupBinding);
    return context;
  } catch (error) {
    try {
      await closeReferenceAuthAcceptance(resources);
    } catch (cleanupError) {
      const aggregate = new AggregateError(
        [error, cleanupError],
        "Reference-auth setup and cleanup failed",
      );
      const cleanupFailures = safeCleanupFailures(cleanupError);
      if (cleanupFailures.length > 0) {
        Object.defineProperty(aggregate, "cleanupFailures", {
          value: cleanupFailures,
          configurable: true,
        });
      }
      throw aggregate;
    }
    throw error;
  }
}

export function closeReferenceAuthAcceptance(owner) {
  const binding = cleanupBindingForOwner(owner);
  if (binding.promise) return binding.promise;

  const promise = releaseReferenceAuthResources(binding.resources).finally(() => {
    if (binding.promise === promise) binding.promise = null;
  });
  binding.promise = promise;
  return promise;
}

async function writeSetupFailureSummary(evidenceDir, startedAt, error) {
  const requestedDir = evidenceDir || process.env.REFERENCE_AUTH_EVIDENCE_DIR;
  if (typeof requestedDir !== "string" || !requestedDir.trim()) return;
  const failure = normalizeFailure(error, { phase: "setup", caseName: "setup" });
  const cleanupFailures = safeCleanupFailures(error);
  const processFailure = processFailureDetails(error);
  const summary = {
    startedAt,
    finishedAt: new Date().toISOString(),
    status: "fail",
    results: [],
    failure,
    ...(cleanupFailures.length > 0 ? { cleanupFailures } : {}),
    ...(processFailure ? { processFailure } : {}),
    implementation: {
      coldBuild: false,
      serviceWorkers: "block",
      websocketRoutes: "block-external",
    },
  };
  try {
    await mkdir(requestedDir, { recursive: true });
    await writeFile(
      join(requestedDir, "reference-auth-summary.json"),
      `${JSON.stringify(summary, null, 2)}\n`,
      { mode: 0o600 },
    );
  } catch {
    // The original, already-normalized failure remains available to the CLI.
  }
}

export async function runReferenceAuthAcceptance({
  extraCases = [],
  skipCore = false,
  evidenceDir,
  setupOptions = {},
  signal,
  onContext,
} = {}) {
  const startedAt = new Date().toISOString();
  const results = [];
  let context = null;
  let primaryError = null;
  let closeError = null;
  try {
    try {
      context = await setupReferenceAuthAcceptance({
        evidenceDir,
        signal,
        ...setupOptions,
      });
    } catch (error) {
      const failure = attachFailure(error, { phase: "setup", caseName: "setup" });
      await writeSetupFailureSummary(evidenceDir, startedAt, failure);
      throw failure;
    }
    onContext?.(context);

    if (!skipCore) {
      try {
        const { runCoreReferenceAuthCases } = await import("./core-cases.mjs");
        const coreResults = await runCoreReferenceAuthCases(context);
        results.push(...coreResults.map(normalizeResult));
      } catch (error) {
        if (Array.isArray(error?.coreResults)) {
          results.push(...error.coreResults.map(normalizeResult));
        }
        throw attachFailure(error, { phase: "core", caseName: "core-case" });
      }
    }
    for (const [index, extraCase] of extraCases.entries()) {
      const requestedName =
        typeof extraCase === "function"
          ? extraCase.name || `extra-case-${index + 1}`
          : extraCase.name || `extra-case-${index + 1}`;
      const name = safeFailureField(requestedName, `extra-case-${index + 1}`);
      const run = typeof extraCase === "function" ? extraCase : extraCase.run;
      if (typeof run !== "function") {
        throw attachFailure(new TypeError(`${name} does not provide a test function`), {
          phase: "extra",
          caseName: name,
        });
      }
      const started = Date.now();
      try {
        await run(context);
        results.push({ name, status: "pass", durationMs: Date.now() - started });
      } catch (error) {
        results.push({
          name,
          status: "fail",
          durationMs: Date.now() - started,
          errorType: safeFailureErrorType(error?.name),
        });
        throw attachFailure(error, { phase: "extra", caseName: name });
      }
    }
    return { results };
  } catch (error) {
    primaryError = attachFailure(error, { phase: "run", caseName: "acceptance" });
    attachSafeResults(primaryError, results);
    throw primaryError;
  } finally {
    if (context) {
      const cleanupState = (() => {
        try {
          return context.cleanupState();
        } catch {
          return {};
        }
      })();
      try {
        await closeReferenceAuthAcceptance(context);
      } catch (error) {
        closeError = attachFailure(error, { phase: "cleanup", caseName: "cleanup" });
        attachSafeResults(closeError, results);
      }

      const cleanupAfterState = (() => {
        try {
          return context.cleanupState();
        } catch {
          return {};
        }
      })();
      const finishedAt = new Date().toISOString();
      const summaryError = primaryError || closeError;
      const cleanupFailures = safeCleanupFailures(closeError);
      const processFailure = processFailureDetails(summaryError);
      const summary = {
        startedAt,
        finishedAt,
        status: summaryError ? "fail" : "pass",
        results,
        ...(summaryError
          ? {
              failure: normalizeFailure(summaryError, {
                phase: primaryError ? "run" : "cleanup",
                caseName: primaryError ? "acceptance" : "cleanup",
              }),
            }
          : {}),
        ...(cleanupFailures.length > 0 ? { cleanupFailures } : {}),
        ...(processFailure ? { processFailure } : {}),
        implementation: {
          baseUrl: context.baseUrl,
          coldBuild: true,
          serviceWorkers: "block",
          websocketRoutes: "block-external",
          nextPidBeforeCleanup: cleanupState.nextPid ?? null,
          remainingResourcesAfterCleanup: cleanupAfterState.remainingResources ?? [],
        },
        ...(closeError
          ? {
              cleanupErrorType: safeFailureErrorType(closeError?.name),
            }
          : {}),
      };
      try {
        await writeFile(
          join(context.evidenceDir, "reference-auth-summary.json"),
          `${JSON.stringify(summary, null, 2)}\n`,
          { mode: 0o600 },
        );
      } catch (error) {
        if (!primaryError) {
          const aggregate = attachFailure(
            new AggregateError(
              [error, ...(closeError ? [closeError] : [])],
              "Reference-auth evidence write and cleanup failed",
            ),
            { phase: "evidence", caseName: "evidence-write" },
          );
          if (cleanupFailures.length > 0) {
            Object.defineProperty(aggregate, "cleanupFailures", {
              value: cleanupFailures,
              configurable: true,
            });
          }
          attachSafeResults(aggregate, results);
          throw aggregate;
        }
        const aggregate = attachFailure(
          new AggregateError(
            [primaryError, error, ...(closeError ? [closeError] : [])],
            "Reference-auth acceptance, evidence write, and cleanup failed",
          ),
          { phase: "evidence", caseName: "evidence-write" },
        );
        if (cleanupFailures.length > 0) {
          Object.defineProperty(aggregate, "cleanupFailures", {
            value: cleanupFailures,
            configurable: true,
          });
        }
        attachSafeResults(aggregate, results);
        throw aggregate;
      }
      if (primaryError && closeError) {
        const aggregate = attachFailure(
          new AggregateError(
            [primaryError, closeError],
            "Reference-auth acceptance and cleanup failed",
          ),
          normalizeFailure(primaryError),
        );
        if (cleanupFailures.length > 0) {
          Object.defineProperty(aggregate, "cleanupFailures", {
            value: cleanupFailures,
            configurable: true,
          });
        }
        attachSafeResults(aggregate, results);
        throw aggregate;
      }
      if (!primaryError && closeError) throw closeError;
    }
  }
}
