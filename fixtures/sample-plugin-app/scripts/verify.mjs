import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { cp, mkdir, mkdtemp, readFile, readdir, writeFile } from "node:fs/promises";
import { delimiter, dirname, join, resolve } from "node:path";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";
import { parse } from "yaml";
import { seedConsumerLock } from "../../../scripts/consumer-lock.mjs";

const fixture = fileURLToPath(new URL("../", import.meta.url));
const root = resolve(fixture, "../..");
const evidence = await mkdtemp(
  join(process.env.SAMPLE_PLUGIN_EVIDENCE_ROOT ?? tmpdir(), "sample-plugin-"),
);
console.log(`[sample-plugin] Evidence: ${evidence}`);
assert.equal(process.version, "v24.15.0");
const env = {};
for (const key of ["HOME", "USER", "TMPDIR", "TEMP", "TMP", "LANG"])
  if (process.env[key]) env[key] = process.env[key];
Object.assign(env, {
  PATH: dirname(process.execPath) + delimiter + process.env.PATH,
  CI: "1",
  HUSKY: "0",
  NO_COLOR: "1",
});
const commands = [];
async function run(id, command, args, options = {}) {
  const result = await new Promise((resolveRun, reject) => {
    const child = spawn(command, args, {
      cwd: options.cwd ?? root,
      env: options.env ?? env,
      stdio: ["ignore", "pipe", "pipe"],
    });
    const timeout = setTimeout(() => child.kill("SIGKILL"), 120000);
    let output = "";
    child.stdout.on("data", (chunk) => {
      output += chunk;
    });
    child.stderr.on("data", (chunk) => {
      output += chunk;
    });
    child.on("error", reject);
    child.on("close", (code) => {
      clearTimeout(timeout);
      resolveRun({ code, output });
    });
  });
  await writeFile(join(evidence, `${id}.log`), result.output);
  commands.push({ id, command: [command, ...args], exitCode: result.code });
  console.log(`[sample-plugin] ${id}: ${result.code}`);
  assert.equal(result.code, 0, `${id}: ${result.output}`);
  return result.output;
}
assert.equal((await run("pnpm-version", "pnpm", ["--version"])).trim(), "10.26.0");
await run("runtime-build", "pnpm", ["--filter", "@sunpcm/niu-runtime", "build"]);
const artifacts = join(evidence, "artifacts");
await mkdir(artifacts);
await run("pack-runtime", "pnpm", [
  "--filter",
  "@sunpcm/niu-runtime",
  "pack",
  "--pack-destination",
  artifacts,
]);
await run("pack-plugin", "pnpm", ["pack", "--pack-destination", artifacts], {
  cwd: join(fixture, "plugin"),
});
const files = await readdir(artifacts);
const runtimeFile = files.find((file) => file.startsWith("sunpcm-niu-runtime-"));
const pluginFile = files.find((file) => file.startsWith("sample-text-tools-"));
assert.ok(runtimeFile && pluginFile);
const lock = parse(await readFile(join(root, "pnpm-lock.yaml"), "utf8"));
const typescript = lock.importers["packages/runtime"].devDependencies.typescript.version;
const store =
  process.env.SAMPLE_PLUGIN_PNPM_STORE_DIR ??
  parse(await readFile(join(root, "node_modules/.modules.yaml"), "utf8")).storeDir;
const scenarios = [];
for (const enabled of [false, true]) {
  const name = enabled ? "enabled" : "disabled";
  const consumer = join(evidence, name);
  await mkdir(consumer);
  for (const file of [
    "application.mjs",
    "acceptance.test.mjs",
    "types.ts",
    ...(enabled ? ["enabled-types.ts"] : []),
  ])
    await cp(join(fixture, "template", file), join(consumer, file));
  const manifest = {
    name: `sample-plugin-${name}`,
    version: "0.0.0",
    private: true,
    type: "module",
    dependencies: {
      "@sunpcm/niu-runtime": `file:../artifacts/${runtimeFile}`,
      ...(enabled ? { "@sample/text-tools": `file:../artifacts/${pluginFile}` } : {}),
    },
    devDependencies: { typescript },
  };
  await writeFile(join(consumer, "package.json"), JSON.stringify(manifest, null, 2));
  await writeFile(
    join(consumer, "tsconfig.json"),
    JSON.stringify({
      compilerOptions: {
        target: "ES2022",
        lib: ["ES2022"],
        module: "NodeNext",
        moduleResolution: "NodeNext",
        strict: true,
        skipLibCheck: false,
        noEmit: true,
        types: [],
      },
      include: ["*.ts"],
    }),
  );
  await seedConsumerLock(root, consumer, manifest);
  await run(
    `${name}-install`,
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
  await run(`${name}-strict-types`, "pnpm", ["exec", "tsc", "--noEmit"], { cwd: consumer });
  const audit = join(consumer, "imports.jsonl");
  await writeFile(audit, "");
  await writeFile(
    join(consumer, "audit.mjs"),
    `import {registerHooks} from 'node:module';
import {appendFileSync} from 'node:fs';
registerHooks({resolve(specifier,context,next){const result=next(specifier,context);
appendFileSync(${JSON.stringify(audit)},JSON.stringify({specifier,url:result.url})+'\\n');return result;}});`,
  );
  const tap = await run(
    `${name}-acceptance`,
    process.execPath,
    ["--import", "./audit.mjs", "--test", "--test-reporter=tap", "acceptance.test.mjs"],
    { cwd: consumer, env: { ...env, SAMPLE_PLUGIN_ENABLED: enabled ? "1" : "0" } },
  );
  assert.match(tap, /# pass 1/);
  assert.match(tap, /# skipped 0/);
  const imports = (await readFile(audit, "utf8")).trim().split("\n").map(JSON.parse);
  const pluginImports = imports.filter((item) => item.specifier === "@sample/text-tools");
  assert.equal(pluginImports.length > 0, enabled);
  for (const item of imports.filter((item) => /^(?:@sample\/|@sunpcm\/)/.test(item.specifier)))
    assert.ok(fileURLToPath(item.url).startsWith(consumer + "/node_modules/"));
  const installed = (await readdir(join(consumer, "node_modules/.pnpm"))).filter(
    (entry) => !entry.endsWith(".yaml") && entry !== "node_modules",
  );
  assert.equal(
    installed.some((entry) => entry.startsWith("@sample+text-tools@")),
    enabled,
  );
  assert.ok(
    installed.every((entry) =>
      /^(?:typescript@|@sunpcm\+niu-runtime@|@sample\+text-tools@)/.test(entry),
    ),
    "No framework, PG, Auth, Commerce, Nano or SDK installation",
  );
  scenarios.push({
    enabled,
    installed,
    pluginImports: pluginImports.length,
    strictTypes: true,
    tests: 1,
    skips: 0,
  });
}
const hashes = {};
for (const file of files)
  hashes[file] = createHash("sha256")
    .update(await readFile(join(artifacts, file)))
    .digest("hex");
await writeFile(
  join(evidence, "evidence.json"),
  JSON.stringify({ commands, scenarios, artifacts: hashes }, null, 2),
);
console.log("[sample-plugin] Both real tarball consumers passed; strict types; zero skips");
