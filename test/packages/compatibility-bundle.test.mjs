import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdir, mkdtemp, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

import {
  buildCompatibilityManifest,
  extractCompatibilityBundle,
  materializeCompatibilityBundle,
  validateCompatibilityManifest,
} from "../../scripts/compatibility-bundle.mjs";
import { createTgz } from "../../scripts/release/lib/tar.mjs";

const producer = {
  name: "@sunpcm/niu-auth",
  version: "0.1.0-next.0",
  exports: {
    "./compatibility/manifest.json": "./dist/compatibility/manifest.json",
  },
};
const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const cliPath = join(repoRoot, "scripts", "compatibility-bundle.mjs");
const patchText = [
  "diff --git a/dist/index.d.ts b/dist/index.d.ts",
  "--- a/dist/index.d.ts",
  "+++ b/dist/index.d.ts",
  "@@ -1 +1 @@",
  "-declare const value: Missing;",
  "+declare const value: ReturnType<typeof globalThis.setTimeout>;",
  "",
].join("\r\n");

async function fixture() {
  const root = await mkdtemp(join(tmpdir(), "nexty-compatibility-"));
  await mkdir(join(root, "patches"), { recursive: true });
  await mkdir(join(root, "packages", "auth"), { recursive: true });
  await writeFile(
    join(root, "package.json"),
    `${JSON.stringify(
      {
        private: true,
        pnpm: {
          patchedDependencies: {
            "fixture-package@1.0.0": "patches/fixture-package@1.0.0.patch",
          },
        },
      },
      null,
      2,
    )}\n`,
  );
  await writeFile(
    join(root, "packages", "auth", "package.json"),
    `${JSON.stringify(producer, null, 2)}\n`,
  );
  await writeFile(
    join(root, "patches", "compatibility.json"),
    `${JSON.stringify(
      {
        schemaVersion: 1,
        patches: [
          {
            selector: "fixture-package@1.0.0",
            path: "patches/fixture-package@1.0.0.patch",
            reason: "Fixture declaration must use the host timer type.",
          },
        ],
      },
      null,
      2,
    )}\n`,
  );
  await writeFile(
    join(root, "patches", "fixture-package@1.0.0.patch"),
    patchText,
  );
  return root;
}

async function packedAuth(
  root,
  bundle,
  manifest = bundle.manifest,
  packageJson = producer,
  manifestFile = "package/dist/compatibility/manifest.json",
) {
  const tarball = join(root, "sunpcm-niu-auth-0.1.0-next.0.tgz");
  const entries = [
    {
      path: "package/package.json",
      type: "0",
      content: Buffer.from(`${JSON.stringify(packageJson, null, 2)}\n`),
    },
    {
      path: manifestFile,
      type: "0",
      content: Buffer.from(`${JSON.stringify(manifest, null, 2)}\n`),
    },
  ];
  for (const patch of bundle.manifest.patches) {
    entries.push({
      path: `${dirname(manifestFile)}/${patch.path}`,
      type: "0",
      content: await readFile(join(bundle.destination, patch.path)),
    });
  }
  createTgz(entries, tarball);
  const bytes = await readFile(tarball);
  const sha256 = createHash("sha256").update(bytes).digest("hex");
  const releaseManifest = {
    packages: {
      [producer.name]: {
        name: producer.name,
        version: producer.version,
        sha256,
        sri: `sha256-${Buffer.from(sha256, "hex").toString("base64")}`,
      },
    },
  };
  return { tarball, releaseManifest };
}

test("compatibility materialization hashes normalized patches without self-integrity", async () => {
  const root = await fixture();
  const bundle = await materializeCompatibilityBundle({ root });
  const patch = JSON.parse(await readFile(bundle.manifestPath, "utf8")).patches[0];

  assert.deepEqual(patch.targets, ["dist/index.d.ts"]);
  assert.equal(
    patch.sha256,
    createHash("sha256").update(patchText.replaceAll("\r\n", "\n")).digest("hex"),
  );
  assert.equal(Object.hasOwn(bundle.manifest, "sri"), false);
  assert.equal(Object.hasOwn(bundle.manifest, "sha256"), false);
  assert.equal(Object.hasOwn(bundle.manifest, "tarball"), false);
  await assert.rejects(
    buildCompatibilityManifest(join(root, "missing")),
    /ENOENT/,
  );
});

test("compatibility extraction verifies external tarball integrity and copies selected patches", async () => {
  const root = await fixture();
  const bundle = await materializeCompatibilityBundle({ root });
  const { tarball, releaseManifest } = await packedAuth(root, bundle);
  const output = join(root, "consumer-compatibility");
  const result = await extractCompatibilityBundle({
    tarball,
    releaseManifest,
    destination: output,
    selectors: ["fixture-package@1.0.0"],
  });

  assert.deepEqual(
    result.manifest.patches.map((patch) => patch.selector),
    ["fixture-package@1.0.0"],
  );
  assert.equal(
    await readFile(join(output, "patches", "fixture-package@1.0.0.patch"), "utf8"),
    patchText,
  );
  assert.equal(
    (await readFile(join(output, "manifest.json"), "utf8")).includes("tarball"),
    false,
  );
  assert.equal(
    JSON.parse(await readFile(join(output, ".nexty-compatibility.json"), "utf8")).kind,
    "nexty-compatibility-extraction",
  );

  await writeFile(join(output, "consumer-owned.txt"), "preserve\n");
  await extractCompatibilityBundle({
    tarball,
    releaseManifest,
    destination: output,
  });
  assert.equal(await readFile(join(output, "consumer-owned.txt"), "utf8"), "preserve\n");

  const badRelease = structuredClone(releaseManifest);
  badRelease.packages[producer.name].sha256 = "0".repeat(64);
  await assert.rejects(
    extractCompatibilityBundle({
      tarball,
      releaseManifest: badRelease,
      destination: join(root, "bad-extract"),
    }),
    /tarball sha256 differs/,
  );
});

test("compatibility extraction follows the public export and rejects missing or escaping targets", async () => {
  const root = await fixture();
  const bundle = await materializeCompatibilityBundle({ root });

  const missingExport = {
    name: producer.name,
    version: producer.version,
    exports: {},
  };
  const missing = await packedAuth(root, bundle, bundle.manifest, missingExport);
  await assert.rejects(
    extractCompatibilityBundle({
      tarball: missing.tarball,
      releaseManifest: missing.releaseManifest,
      destination: join(root, "missing-export"),
    }),
    /public export .* must be a string target/,
  );

  const escapingExport = {
    ...producer,
    exports: {
      "./compatibility/manifest.json": "./../outside.json",
    },
  };
  const escaping = await packedAuth(root, bundle, bundle.manifest, escapingExport);
  await assert.rejects(
    extractCompatibilityBundle({
      tarball: escaping.tarball,
      releaseManifest: escaping.releaseManifest,
      destination: join(root, "escaping-export"),
    }),
    /cannot escape its package/,
  );
});

test("compatibility manifest rejects circular integrity, version skew and runtime targets", async () => {
  const source = JSON.parse(
    await readFile(
      join(await fixture(), "patches", "compatibility.json"),
      "utf8",
    ),
  );
  assert.throws(
    () =>
      validateCompatibilityManifest(
        {
          schemaVersion: 1,
          kind: "nexty-compatibility",
          producer: { ...producer, version: "9.9.9" },
          patches: [
            {
              selector: source.patches[0].selector,
              path: "patches/fixture.patch",
              sha256: "a".repeat(64),
              targets: ["dist/index.d.ts"],
              reason: source.patches[0].reason,
            },
          ],
        },
        { producer },
      ),
    /producer version differs/,
  );
  assert.throws(
    () =>
      validateCompatibilityManifest({
        schemaVersion: 1,
        kind: "nexty-compatibility",
        producer,
        sri: "sha256-not-self",
        patches: [
          {
            selector: source.patches[0].selector,
            path: "patches/fixture.patch",
            sha256: "a".repeat(64),
            targets: ["dist/index.d.ts"],
            reason: source.patches[0].reason,
          },
        ],
      }),
    /must not contain its own tarball integrity/,
  );
  assert.throws(
    () =>
      validateCompatibilityManifest({
        schemaVersion: 1,
        kind: "nexty-compatibility",
        producer,
        patches: [
          {
            selector: source.patches[0].selector,
            path: "patches/fixture.patch",
            sha256: "a".repeat(64),
            targets: ["../outside.d.ts"],
            reason: source.patches[0].reason,
          },
        ],
      }),
    /cannot escape its package/,
  );
  assert.throws(
    () =>
      validateCompatibilityManifest({
        schemaVersion: 1,
        kind: "nexty-compatibility",
        producer,
        patches: [
          {
            selector: source.patches[0].selector,
            path: "patches/fixture.patch",
            sha256: "a".repeat(64),
            targets: ["dist/index.js"],
            reason: source.patches[0].reason,
          },
        ],
      }),
    /may only change declaration files/,
  );
});

test("compatibility extraction preserves non-owned data and rejects an unowned non-empty directory", async () => {
  const root = await fixture();
  const bundle = await materializeCompatibilityBundle({ root });
  const { tarball, releaseManifest } = await packedAuth(root, bundle);
  const foreign = join(root, "foreign");
  await mkdir(foreign);
  await writeFile(join(foreign, "keep.txt"), "keep\n");
  await assert.rejects(
    extractCompatibilityBundle({ tarball, releaseManifest, destination: foreign }),
    /not owned by this extractor/,
  );
  assert.equal(await readFile(join(foreign, "keep.txt"), "utf8"), "keep\n");

  const mismatched = {
    ...bundle,
    manifest: {
      ...bundle.manifest,
      patches: bundle.manifest.patches.map((patch) => ({
        ...patch,
        targets: ["dist/other.d.ts"],
      })),
    },
  };
  const mismatchedPacked = await packedAuth(root, mismatched, mismatched.manifest);
  await assert.rejects(
    extractCompatibilityBundle({
      tarball: mismatchedPacked.tarball,
      releaseManifest: mismatchedPacked.releaseManifest,
      destination: join(root, "target-mismatch"),
    }),
    /Compatibility targets differ/,
  );
});

test("compatibility source must be registered and patch only declaration targets", async () => {
  const root = await fixture();
  const rootManifestPath = join(root, "package.json");
  const rootManifest = JSON.parse(await readFile(rootManifestPath, "utf8"));
  delete rootManifest.pnpm.patchedDependencies["fixture-package@1.0.0"];
  await writeFile(rootManifestPath, `${JSON.stringify(rootManifest, null, 2)}\n`);
  await assert.rejects(
    buildCompatibilityManifest(root),
    /has no .*package@1\.0\.0/,
  );

  const runtimeRoot = await fixture();
  await writeFile(
    join(runtimeRoot, "patches", "fixture-package@1.0.0.patch"),
    patchText.replaceAll("dist/index.d.ts", "dist/index.js"),
  );
  await assert.rejects(
    buildCompatibilityManifest(runtimeRoot),
    /may only change declaration files/,
  );
});

test("compatibility extract CLI parses required options and fails closed when incomplete", async () => {
  const root = await fixture();
  const bundle = await materializeCompatibilityBundle({ root });
  const { tarball, releaseManifest } = await packedAuth(root, bundle);
  const releaseManifestPath = join(root, "release-manifest.json");
  await writeFile(releaseManifestPath, `${JSON.stringify(releaseManifest, null, 2)}\n`);
  const output = join(root, "cli-extract");
  const success = spawnSync(
    process.execPath,
    [
      cliPath,
      "extract",
      "--tarball",
      tarball,
      "--release-manifest",
      releaseManifestPath,
      "--out",
      output,
    ],
    { encoding: "utf8" },
  );
  assert.equal(success.status, 0, success.stderr);
  assert.equal(
    JSON.parse(await readFile(join(output, "manifest.json"), "utf8")).patches[0].selector,
    "fixture-package@1.0.0",
  );

  const failure = spawnSync(
    process.execPath,
    [cliPath, "extract", "--tarball", tarball, "--release-manifest", releaseManifestPath],
    { encoding: "utf8" },
  );
  assert.notEqual(failure.status, 0);
  assert.match(failure.stderr, /Missing required option --out/);
});
