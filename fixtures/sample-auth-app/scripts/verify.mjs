import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { cp, mkdir, mkdtemp, readFile, readdir, writeFile } from "node:fs/promises";
import { dirname, delimiter, join, resolve } from "node:path";
import { tmpdir } from "node:os";
import { fileURLToPath, pathToFileURL } from "node:url";
import { setTimeout as delay } from "node:timers/promises";
import { parse } from "yaml";
import { seedConsumerLock } from "../../../scripts/consumer-lock.mjs";
import { extractCompatibilityBundle } from "../../../scripts/compatibility-bundle.mjs";
import { loadAllowlist } from "../../../scripts/release/lib/allowlist.mjs";
import { inspectTgz, analyzeClosure } from "../../../scripts/release/lib/inspect.mjs";
import { buildManifest, serializeManifest } from "../../../scripts/release/lib/manifest.mjs";
import { assertLocalDockerEndpoint, assertZeroSkips } from "../../../scripts/test-pg-local.mjs";
import { authPeerDependencyRules } from "./peer-selectors.mjs";

const fixture = fileURLToPath(new URL("../", import.meta.url));
const root = resolve(fixture, "../..");
const image = "postgres:16-alpine";
const owner = randomUUID();
const container = `sample-auth-${owner}`;
const evidence = await mkdtemp(
  join(process.env.SAMPLE_AUTH_EVIDENCE_ROOT ?? tmpdir(), "sample-auth-"),
);
const consumer = join(evidence, "consumer");
const artifactsDir = join(evidence, "artifacts");
await writeFile(
  join(evidence, "owner.json"),
  JSON.stringify({ owner, kind: "sample-auth-verification", pid: process.pid }),
);
console.log(`[sample-auth] Evidence: ${evidence}`);
assert.equal(process.version, "v24.15.0");

const clean = {};
for (const name of ["HOME", "USER", "TMPDIR", "TEMP", "TMP", "LANG", "SystemRoot"])
  if (process.env[name]) clean[name] = process.env[name];
for (const name of ["SAMPLE_AUTH_PLAYWRIGHT_MODULE", "SAMPLE_AUTH_BROWSER_EXECUTABLE"]) {
  assert.ok(process.env[name], `${name}_REQUIRED`);
  clean[name] = process.env[name];
}
Object.assign(clean, {
  PATH: [dirname(process.execPath), process.env.PATH].join(delimiter),
  CI: "1",
  HUSKY: "0",
  NEXT_TELEMETRY_DISABLED: "1",
  TURBO_TELEMETRY_DISABLED: "1",
  NO_COLOR: "1",
});
const dockerEnv = { ...clean };
for (const key of ["DOCKER_HOST", "DOCKER_CONTEXT"])
  if (process.env[key]) dockerEnv[key] = process.env[key];
const commands = [];
async function templateAudit(directory, files = []) {
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    const file = join(directory, entry.name);
    assert.equal(entry.isSymbolicLink(), false, "Template cannot contain source links");
    assert.equal(entry.name.startsWith(".env"), false, "Template cannot load an environment file");
    if (entry.isDirectory()) await templateAudit(file, files);
    else {
      const contents = await readFile(file);
      for (const match of contents.toString().matchAll(/(?:from\s+|import\s*\()["']([^"']+)/g)) {
        const specifier = match[1];
        assert.doesNotMatch(specifier, /^(?:@\/|\/)/);
        if (specifier.startsWith("."))
          assert.ok(resolve(dirname(file), specifier).startsWith(join(fixture, "template") + "/"));
      }
      files.push({
        path: file.slice(fixture.length),
        sha256: createHash("sha256").update(contents).digest("hex"),
      });
    }
  }
  return files;
}
let active;
let interrupted = false;
function terminate(child, signal = "SIGTERM") {
  if (!child?.pid) return;
  try {
    if (process.platform === "win32") child.kill(signal);
    else process.kill(-child.pid, signal);
  } catch (error) {
    if (error.code !== "ESRCH") throw error;
  }
}
const stop = () => {
  interrupted = true;
  terminate(active);
};
process.once("SIGINT", stop);
process.once("SIGTERM", stop);

async function run(id, command, args, options = {}) {
  if (interrupted && !options.cleanup) throw new Error("Sample verification interrupted");
  const result = await new Promise((resolveRun, reject) => {
    const child = spawn(command, args, {
      cwd: options.cwd ?? root,
      env: options.env ?? clean,
      detached: process.platform !== "win32",
      stdio: ["ignore", "pipe", "pipe"],
    });
    active = child;
    let forceStop;
    const timeout = setTimeout(() => {
      terminate(child);
      forceStop = setTimeout(() => terminate(child, "SIGKILL"), 5000);
      forceStop.unref();
    }, options.timeout ?? 180000);
    timeout.unref();
    let stdout = "",
      stderr = "";
    child.stdout.on("data", (chunk) => {
      stdout += chunk;
    });
    child.stderr.on("data", (chunk) => {
      stderr += chunk;
    });
    child.on("error", reject);
    child.on("close", (code, signal) => {
      clearTimeout(timeout);
      clearTimeout(forceStop);
      if (code !== 0) terminate(child, "SIGKILL");
      if (active === child) active = undefined;
      resolveRun({ code, signal, stdout, stderr });
    });
  });
  if (!options.quiet) {
    await writeFile(join(evidence, `${id}.log`), result.stdout + result.stderr);
    console.log(`[sample-auth] ${id}: ${result.code ?? result.signal}`);
  }
  commands.push({
    id,
    command: options.quiet ? "local resource lifecycle" : [command, ...args],
    exitCode: result.code,
  });
  if (result.code !== 0)
    throw new Error(`${id} failed (${result.code ?? result.signal}); see ${evidence}`);
  return result.stdout.trim();
}

const transientIdentityCodes = new Set(["CONNECT_TIMEOUT", "ECONNREFUSED", "57P03"]);
const safeGateMessages = new Set([
  "SAMPLE_AUTH_DATABASE_REQUIRED",
  "SAMPLE_AUTH_IDENTITY_REFUSED",
  "SAMPLE_AUTH_ORIGIN_REFUSED",
  "SAMPLE_AUTH_REQUIRES_PG16",
  "SAMPLE_AUTH_SECRET_REQUIRED",
]);

function collectErrorCodes(error) {
  const codes = new Set();
  const seen = new Set();
  const pending = [error];
  while (pending.length) {
    const current = pending.shift();
    if (!current || typeof current !== "object" || seen.has(current)) continue;
    seen.add(current);
    if (typeof current.code === "string" && /^[A-Z0-9_]+$/.test(current.code))
      codes.add(current.code);
    if (current.cause) pending.push(current.cause);
    if (Array.isArray(current.errors)) pending.push(...current.errors);
  }
  return [...codes].sort();
}

function hostIdentityFailure(error) {
  const codes = collectErrorCodes(error);
  if (codes.length === 1)
    return { causeCode: codes[0], transient: transientIdentityCodes.has(codes[0]) };
  if (codes.length > 1) return { causeCode: codes[0], transient: false };
  if (error instanceof Error && safeGateMessages.has(error.message))
    return { causeCode: error.message, transient: false };
  return { causeCode: "UNKNOWN", transient: false };
}

async function writeHostIdentityEvidence(
  attempts,
  operations = ["configuration", "assertIdentity"],
) {
  await writeFile(
    join(evidence, "host-identity-preflight.json"),
    JSON.stringify(
      {
        schemaVersion: 1,
        readOnly: true,
        operations,
        ddl: false,
        migration: false,
        attempts,
      },
      null,
      2,
    ) + "\n",
  );
}

async function assertHostIdentity(gate, env) {
  const attempts = [];
  let attempt = 0;
  const record = (operation, status, causeCode) => {
    attempts.push({ attempt: ++attempt, operation, status, causeCode });
    console.log(
      `[sample-auth] host-identity attempt=${attempt} operation=${operation} status=${status} cause=${causeCode}`,
    );
  };
  try {
    let config;
    try {
      config = gate.configuration(env);
      record("configuration", "passed", "OK");
    } catch (error) {
      const failure = hostIdentityFailure(error);
      record("configuration", "rejected", failure.causeCode);
      throw new Error(`Sample host identity preflight refused (cause=${failure.causeCode})`);
    }

    const deadline = Date.now() + 20000;
    let identityAttempts = 0;
    for (;;) {
      if (interrupted) {
        record("assertIdentity", "interrupted", "INTERRUPTED");
        throw new Error("Sample host identity preflight interrupted");
      }
      if (deadline - Date.now() < 3000) {
        record("assertIdentity", "exhausted", "PREFLIGHT_DEADLINE");
        throw new Error("Sample host identity preflight failed (cause=PREFLIGHT_DEADLINE)");
      }
      identityAttempts += 1;
      try {
        await gate.assertIdentity(config);
        record("assertIdentity", "passed", "OK");
        return;
      } catch (error) {
        const failure = hostIdentityFailure(error);
        const exhausted = !failure.transient || identityAttempts >= 5 || Date.now() >= deadline;
        if (exhausted) {
          record("assertIdentity", failure.transient ? "exhausted" : "rejected", failure.causeCode);
          throw new Error(`Sample host identity preflight failed (cause=${failure.causeCode})`);
        }
        const retryWindow = deadline - Date.now() - 3000;
        if (retryWindow <= 0) {
          record("assertIdentity", "exhausted", "PREFLIGHT_DEADLINE");
          throw new Error("Sample host identity preflight failed (cause=PREFLIGHT_DEADLINE)");
        }
        record("assertIdentity", "retry", failure.causeCode);
        await delay(Math.min(500 * identityAttempts, retryWindow));
      }
    }
  } finally {
    await writeHostIdentityEvidence(attempts);
  }
}

let attempted = false;
try {
  assert.equal(await run("pnpm-version", "pnpm", ["--version"]), "10.26.0");
  const endpoint =
    dockerEnv.DOCKER_HOST ??
    (await run(
      "docker-context",
      "docker",
      ["context", "inspect", "--format", "{{.Endpoints.docker.Host}}"],
      { env: dockerEnv, quiet: true },
    ));
  assertLocalDockerEndpoint(endpoint);
  const imageId = await run("image", "docker", ["image", "inspect", image, "--format", "{{.Id}}"], {
    env: dockerEnv,
    quiet: true,
  });
  const packageDiff = await run("package-diff", "git", ["diff", "HEAD", "--", "packages"]);
  await writeFile(
    join(evidence, "package-diff.sha256"),
    createHash("sha256").update(packageDiff).digest("hex"),
  );
  const packageFiles = [];
  async function auditPackages(directory) {
    for (const entry of await readdir(directory, { withFileTypes: true })) {
      if (["dist", "node_modules", ".turbo"].includes(entry.name)) continue;
      assert.ok(!entry.name.startsWith(".env"), "Package sources must not include env files");
      assert.equal(entry.isSymbolicLink(), false);
      const file = join(directory, entry.name);
      if (entry.isDirectory()) await auditPackages(file);
      else
        packageFiles.push({
          path: file.slice(root.length + 1),
          sha256: createHash("sha256")
            .update(await readFile(file))
            .digest("hex"),
        });
    }
  }
  await auditPackages(join(root, "packages"));
  await writeFile(
    join(evidence, "package-source-audit.json"),
    JSON.stringify(packageFiles, null, 2),
  );
  await run("build-packages", "pnpm", ["build:packages"]);
  await mkdir(consumer);
  await mkdir(artifactsDir);
  const sourceFiles = await templateAudit(join(fixture, "template"));
  await writeFile(
    join(evidence, "source-audit.json"),
    JSON.stringify(
      {
        source: "fixtures/sample-auth-app/template",
        files: sourceFiles,
        copiedFromReferenceApp: false,
      },
      null,
      2,
    ),
  );
  const allowlist = loadAllowlist(join(root, "release/packages.json"));
  const entries = JSON.parse(await readFile(join(root, "release/packages.json"), "utf8")).packages;
  const records = [];
  for (const entry of entries) {
    await run(`pack-${entry.name.split("/")[1]}`, "pnpm", [
      "--filter",
      entry.name,
      "pack",
      "--pack-destination",
      artifactsDir,
    ]);
    const file = (await readdir(artifactsDir)).find((name) =>
      name.startsWith(entry.name.slice(1).replace("/", "-") + "-"),
    );
    assert.ok(file);
    const tgzPath = join(artifactsDir, file);
    const inspection = inspectTgz(tgzPath, { allowlist, packagePath: entry.path });
    assert.equal(inspection.ok, true, JSON.stringify(inspection.violations));
    records.push({
      name: inspection.artifact.name,
      version: inspection.artifact.version,
      tgzPath,
      artifact: inspection.artifact,
    });
  }
  assert.equal(analyzeClosure(records.map((record) => record.artifact)).ok, true);
  const sourceCommit = await run("head", "git", ["rev-parse", "HEAD"]);
  const manifest = buildManifest({
    scope: "@sunpcm",
    sourceCommit,
    artifacts: records,
    notes: {
      changes:
        "Phase 3 WIP consumer; sourceCommit is base only. Package/fixture changes are uncommitted and bound by source audit, dirty status and artifact payload hashes.",
    },
  });
  await writeFile(join(evidence, "release-manifest.json"), serializeManifest(manifest));
  const selected = new Set([
    "@sunpcm/niu-auth",
    "@sunpcm/niu-next",
    "@sunpcm/niu-db",
    "@sunpcm/niu-persistence-pg",
    "@sunpcm/niu-runtime",
  ]);
  for (const name of selected) {
    const record = records.find((item) => item.name === name);
    for (const dependency of Object.keys(record.artifact.dependencies))
      if (dependency.startsWith("@sunpcm/niu-")) selected.add(dependency);
  }
  const lock = parse(await readFile(join(root, "pnpm-lock.yaml"), "utf8"));
  const version = (name) => {
    for (const item of Object.values(lock.importers))
      for (const kind of ["dependencies", "devDependencies"])
        if (item[kind]?.[name] && /^\d/.test(item[kind][name].version))
          return item[kind][name].version.split("(")[0];
    throw new Error(`Missing peer pin ${name}`);
  };
  const dependencies = Object.fromEntries(
    ["next", "react", "react-dom", "better-auth", "drizzle-orm", "postgres"].map((name) => [
      name,
      version(name),
    ]),
  );
  const overrides = {};
  for (const record of records.filter((item) => selected.has(item.name)))
    overrides[record.name] = `file:../artifacts/${record.tgzPath.split("/").at(-1)}`;
  for (const name of [
    "@sunpcm/niu-auth",
    "@sunpcm/niu-next",
    "@sunpcm/niu-db",
    "@sunpcm/niu-persistence-pg",
    "@sunpcm/niu-runtime",
  ])
    dependencies[name] = overrides[name];
  const consumerManifest = {
    name: "sample-auth-independent-consumer",
    version: "0.0.0",
    private: true,
    type: "module",
    scripts: {
      build: "next build --webpack",
      start: "node server.mjs",
      "db:migrate": "node gate.mjs migrate",
      typecheck: "tsc --noEmit",
      lint: "eslint src gate.mjs server.mjs",
    },
    dependencies,
    devDependencies: Object.fromEntries(
      [
        "typescript",
        "@types/node",
        "@types/react",
        "@types/react-dom",
        "eslint",
        "eslint-config-next",
      ].map((name) => [name, version(name)]),
    ),
    pnpm: {
      overrides,
      peerDependencyRules: {
        allowedVersions: authPeerDependencyRules(dependencies),
      },
    },
  };
  const authArtifact = records.find((record) => record.name === "@sunpcm/niu-auth");
  assert.ok(authArtifact, "Auth compatibility producer was not packed");
  const compatibilityRoot = join(evidence, "compatibility");
  const compatibility = await extractCompatibilityBundle({
    tarball: authArtifact.tgzPath,
    releaseManifest: manifest,
    destination: compatibilityRoot,
  });
  const consumerPatches = Object.fromEntries(
    compatibility.manifest.patches.map((patch) => [
      patch.selector,
      `patches/${patch.path.slice("patches/".length)}`,
    ]),
  );
  consumerManifest.pnpm.patchedDependencies = consumerPatches;
  await cp(join(fixture, "template"), consumer, { recursive: true });
  await cp(join(compatibilityRoot, "patches"), join(consumer, "patches"), {
    recursive: true,
  });
  await writeFile(join(consumer, "package.json"), JSON.stringify(consumerManifest, null, 2) + "\n");
  await seedConsumerLock(root, consumer, consumerManifest);
  const store =
    process.env.SAMPLE_AUTH_PNPM_STORE_DIR ??
    parse(await readFile(join(root, "node_modules/.modules.yaml"), "utf8")).storeDir;
  assert.ok(store);
  await run(
    "install-offline",
    "pnpm",
    [
      "install",
      "--ignore-workspace",
      "--offline",
      "--frozen-lockfile",
      "--ignore-scripts",
      "--store-dir",
      store,
    ],
    { cwd: consumer },
  );
  const imports = [
    "@sunpcm/niu-auth",
    "@sunpcm/niu-auth/client",
    "@sunpcm/niu-next",
    "@sunpcm/niu-db",
    "@sunpcm/niu-persistence-pg/migrations",
    "@sunpcm/niu-persistence-pg/schema/auth",
    "@sunpcm/niu-persistence-pg/auth",
    "@sunpcm/niu-persistence-pg/composition",
    "@sunpcm/niu-runtime",
  ];
  await writeFile(
    join(consumer, "exports-check.mjs"),
    `import assert from 'node:assert/strict';
import {realpathSync} from 'node:fs'; import {fileURLToPath} from 'node:url';
for(const name of ${JSON.stringify(imports)}) {
 const path=realpathSync(fileURLToPath(import.meta.resolve(name)));
 assert.ok(path.startsWith(${JSON.stringify(consumer + "/node_modules/")})); await import(name);
}
for(const name of ['@sunpcm/niu-auth/src/factory.js','@sunpcm/niu-persistence-pg/dist/auth/index.js'])
 await assert.rejects(import(name),{code:'ERR_PACKAGE_PATH_NOT_EXPORTED'});
console.log('9 public exports loaded; 2 private paths refused; all inside independent consumer');`,
  );
  await run("exports", process.execPath, ["exports-check.mjs"], { cwd: consumer });
  const installedInternal = (await readdir(join(consumer, "node_modules/.pnpm"))).filter((name) =>
    name.startsWith("@sunpcm+niu-"),
  );
  assert.ok(
    !installedInternal.some((name) => /niu-(commerce|feature-nano)@/.test(name)),
    "Auth-only consumer must not install Commerce or Nano",
  );
  const negative = join(evidence, "without-auth-peer");
  await mkdir(negative);
  const negativeManifest = structuredClone(consumerManifest);
  negativeManifest.name = "sample-missing-auth-peer";
  delete negativeManifest.dependencies["@sunpcm/niu-auth"];
  delete negativeManifest.dependencies["@sunpcm/niu-next"];
  delete negativeManifest.pnpm.overrides["@sunpcm/niu-auth"];
  delete negativeManifest.pnpm.overrides["@sunpcm/niu-next"];
  delete negativeManifest.devDependencies;
  await cp(join(consumer, "patches"), join(negative, "patches"), { recursive: true });
  await writeFile(join(negative, "package.json"), JSON.stringify(negativeManifest, null, 2));
  await seedConsumerLock(root, negative, negativeManifest);
  const negativeLock = parse(await readFile(join(negative, "pnpm-lock.yaml"), "utf8"));
  assert.deepEqual(
    Object.keys(negativeLock.patchedDependencies ?? {}).sort(),
    Object.keys(consumerPatches).sort(),
  );
  for (const selector of Object.keys(consumerPatches)) {
    const separator = selector.lastIndexOf("@");
    const name = selector.slice(0, separator);
    assert.ok(
      Object.keys(negativeLock.packages ?? {}).some((key) => key.startsWith(`${name}@`)),
      `without-auth-peer lost patched registry package ${name}`,
    );
  }
  assert.deepEqual(
    (await readdir(join(negative, "patches"))).sort(),
    (await readdir(join(consumer, "patches"))).sort(),
  );
  await run(
    "missing-peer-install",
    "pnpm",
    [
      "install",
      "--ignore-workspace",
      "--offline",
      "--frozen-lockfile",
      "--ignore-scripts",
      "--store-dir",
      store,
    ],
    { cwd: negative },
  );
  await writeFile(
    join(negative, "check.mjs"),
    `import assert from 'node:assert/strict';
await import('@sunpcm/niu-persistence-pg/migrations');
await assert.rejects(import('@sunpcm/niu-persistence-pg/composition'),
 error=>error.code==='ERR_MODULE_NOT_FOUND'&&error.message.includes('@sunpcm/niu-auth'));
console.log('Migration-only import succeeds; selected Auth composition refuses its missing peer');`,
  );
  await run("missing-peer", process.execPath, ["check.mjs"], { cwd: negative });
  const nodeEnv = {
    ...clean,
    NODE_OPTIONS: `--require=${join(fixture, "scripts/network-guard.cjs")}`,
  };
  await run("build", "pnpm", ["build"], { cwd: consumer, env: nodeEnv });
  await run("typecheck", "pnpm", ["typecheck"], { cwd: consumer, env: nodeEnv });
  await run("public-types", process.execPath, ["test/public-types.mjs"], {
    cwd: consumer,
    env: nodeEnv,
  });
  await run("lint", "pnpm", ["lint"], { cwd: consumer, env: nodeEnv });
  const database = `nexty_sample_auth_${randomBytes(8).toString("hex")}`;
  const role = "sample_auth_test";
  const generatedPassword = randomBytes(24).toString("hex");
  attempted = true;
  await run(
    "create",
    "docker",
    [
      "run",
      "--rm",
      "-d",
      "--pull=never",
      "--name",
      container,
      "--label",
      `sample-auth.owner=${owner}`,
      "--tmpfs",
      "/var/lib/postgresql/data:rw",
      "-e",
      `POSTGRES_USER=${role}`,
      "-e",
      ["POSTGRES", "PASSWORD"].join("_") + "=" + generatedPassword,
      "-e",
      `POSTGRES_DB=${database}`,
      "-p",
      "127.0.0.1::5432",
      image,
    ],
    { env: dockerEnv, quiet: true },
  );
  let ready = false;
  for (let i = 0; i < 120; i++) {
    try {
      await run(
        "ready",
        "docker",
        ["exec", container, "pg_isready", "-h", "127.0.0.1", "-U", role],
        { env: dockerEnv, quiet: true },
      );
      ready = true;
      break;
    } catch {
      await delay(250);
    }
  }
  assert.ok(ready);
  const binding = await run("binding", "docker", ["port", container, "5432/tcp"], {
    env: dockerEnv,
    quiet: true,
  });
  assert.match(binding, /^127\.0\.0\.1:\d+$/);
  const port = binding.split(":")[1];
  const postgresVersion = await run(
    "postgres-version",
    "docker",
    ["exec", container, "psql", "-U", role, "-d", database, "-Atc", "show server_version"],
    { env: dockerEnv, quiet: true },
  );
  const testEnv = {
    ...nodeEnv,
    SAMPLE_AUTH_DATABASE_URL: `postgresql://${role}:${generatedPassword}@127.0.0.1:${port}/${database}`,
    SAMPLE_AUTH_EXPECTED_DATABASE: database,
    SAMPLE_AUTH_EXPECTED_ROLE: role,
    SAMPLE_AUTH_EXPECTED_PORT: port,
    SAMPLE_AUTH_ORIGIN: "http://127.0.0.1:3199",
    SAMPLE_AUTH_SECRET: randomBytes(48).toString("base64url"),
    SAMPLE_AUTH_EVIDENCE: evidence,
  };
  let consumerGate;
  try {
    consumerGate = await import(pathToFileURL(join(consumer, "gate.mjs")).href);
  } catch {
    await writeHostIdentityEvidence(
      [
        {
          attempt: 1,
          operation: "import",
          status: "rejected",
          causeCode: "CONSUMER_GATE_IMPORT_FAILED",
        },
      ],
      ["import"],
    );
    throw new Error("Sample host identity preflight refused (cause=CONSUMER_GATE_IMPORT_FAILED)");
  }
  await assertHostIdentity(consumerGate, testEnv);
  const tap = await run(
    "acceptance",
    process.execPath,
    ["--test", "--test-concurrency=1", "--test-reporter=tap", "test/acceptance.test.mjs"],
    { cwd: consumer, env: testEnv },
  );
  assertZeroSkips(tap);
  const browserTap = await run(
    "browser",
    process.execPath,
    ["--test", "--test-concurrency=1", "--test-reporter=tap", "test/browser.test.mjs"],
    { cwd: consumer, env: testEnv, timeout: 180000 },
  );
  assertZeroSkips(browserTap);
  const installed = (await readdir(join(consumer, "node_modules/.pnpm"))).filter(
    (name) => !name.startsWith("node_modules") && !name.endsWith(".yaml"),
  );
  await writeFile(
    join(evidence, "dependency-inventory.json"),
    JSON.stringify(
      { installed, internalClosure: [...selected], direct: Object.keys(dependencies) },
      null,
      2,
    ),
  );
  const proof = {
    schemaVersion: 1,
    id: "auth",
    kind: "profile",
    result: "passed",
    exitCode: 0,
    manifestHash: manifest.manifestHash,
    packages: Object.fromEntries(
      records
        .filter((item) => selected.has(item.name))
        .map((item) => [
          item.name,
          { version: item.version, payloadHash: item.artifact.payloadHash },
        ]),
    ),
    commands,
    sourceCommit,
    sourceStatus: await run("status", "git", ["status", "--short"]),
    sourceAuditSha256: createHash("sha256")
      .update(await readFile(join(evidence, "source-audit.json")))
      .digest("hex"),
    packageSourceAuditSha256: createHash("sha256")
      .update(await readFile(join(evidence, "package-source-audit.json")))
      .digest("hex"),
    syntheticDatabase: { major: 16, version: postgresVersion, imageId, host: "127.0.0.1" },
    fullReleaseGate: false,
  };
  await writeFile(join(evidence, "auth-evidence.json"), JSON.stringify(proof, null, 2));
  console.log(
    "[sample-auth] Auth profile, exports, build, typecheck, lint, HTTP and real-browser acceptance passed; zero skips",
  );
} finally {
  try {
    if (attempted) {
      const existing = await run(
        "exists",
        "docker",
        ["ps", "-aq", "--filter", `name=^/${container}$`],
        { env: dockerEnv, quiet: true, cleanup: true },
      );
      if (existing) {
        const label = await run(
          "owner",
          "docker",
          ["inspect", "--format", '{{index .Config.Labels "sample-auth.owner"}}', container],
          { env: dockerEnv, quiet: true, cleanup: true },
        );
        assert.equal(label, owner);
        await run("stop", "docker", ["stop", "--timeout", "5", container], {
          env: dockerEnv,
          quiet: true,
          cleanup: true,
        });
        for (let i = 0; i < 100; i++) {
          const ids = await run(
            "removed",
            "docker",
            ["ps", "-aq", "--filter", `name=^/${container}$`],
            { env: dockerEnv, quiet: true, cleanup: true },
          );
          if (!ids) {
            attempted = false;
            break;
          }
          await delay(100);
        }
        assert.equal(attempted, false, "owned temporary container must be removed");
        console.log("[sample-auth] Owned temporary PG16 removed");
      }
    }
  } finally {
    await writeFile(join(evidence, "commands.json"), JSON.stringify(commands, null, 2));
    process.off("SIGINT", stop);
    process.off("SIGTERM", stop);
  }
}
