import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdtemp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import semver from "semver";
import { parse, stringify } from "yaml";

import { seedConsumerLock } from "../../scripts/consumer-lock.mjs";

async function writeJson(path, value) {
  await writeFile(path, `${JSON.stringify(value, null, 2)}\n`);
}

async function packPackage(directory, manifest) {
  const source = join(directory, "package");
  await mkdir(source);
  await writeJson(join(source, "package.json"), manifest);
  const tarball = join(directory, `${manifest.name.replaceAll("/", "-")}.tgz`);
  execFileSync("tar", ["-czf", tarball, "-C", directory, "package"]);
  return tarball;
}

function packageEntry(integrity, extra = {}) {
  return {
    resolution: { integrity },
    ...extra,
  };
}

function syntheticAuthLock() {
  const integrity = (name) => `sha512-${Buffer.from(`integrity:${name}`).toString("base64")}`;
  const betterAuthPeers = [
    "drizzle-orm",
    "mysql2",
    "next",
    "postgres",
    "prisma",
    "react",
    "react-dom",
    "@electric-sql/pglite",
    "@neondatabase/serverless",
  ];
  const drizzlePeers = [
    "mysql2",
    "postgres",
    "prisma",
    "@electric-sql/pglite",
    "@neondatabase/serverless",
  ];
  const peerMeta = (peers) => Object.fromEntries(peers.map((name) => [name, { optional: true }]));
  const fullContext = [
    "mysql2@1.0.0",
    "next@1.0.0(react-dom@1.0.0(react@1.0.0))(react@1.0.0)",
    "postgres@1.0.0",
    "prisma@1.0.0",
    "react-dom@1.0.0(react@1.0.0)",
    "react@1.0.0",
    "@electric-sql/pglite@1.0.0",
    "@neondatabase/serverless@1.0.0",
  ]
    .map((part) => `(${part})`)
    .join("");
  const drizzleContext = [
    "mysql2@1.0.0",
    "postgres@1.0.0",
    "prisma@1.0.0",
    "@electric-sql/pglite@1.0.0",
    "@neondatabase/serverless@1.0.0",
  ]
    .map((part) => `(${part})`)
    .join("");
  const betterAuthRef = `1.0.0${drizzleContext}${fullContext}`;
  const drizzleRef = `1.0.0${drizzleContext}`;
  const nextRef = "1.0.0(react-dom@1.0.0(react@1.0.0))(react@1.0.0)";
  const reactDomRef = "1.0.0(react@1.0.0)";

  const packages = {
    "better-auth@1.0.0": packageEntry(integrity("better-auth"), {
      peerDependencies: Object.fromEntries(betterAuthPeers.map((name) => [name, "*"])),
      peerDependenciesMeta: peerMeta(betterAuthPeers),
    }),
    "drizzle-orm@1.0.0": packageEntry(integrity("drizzle-orm"), {
      peerDependencies: Object.fromEntries(drizzlePeers.map((name) => [name, "*"])),
      peerDependenciesMeta: peerMeta(drizzlePeers),
    }),
    "next@1.0.0": packageEntry(integrity("next"), {
      peerDependencies: { react: "*", "react-dom": "*" },
    }),
    "react-dom@1.0.0": packageEntry(integrity("react-dom"), {
      peerDependencies: { react: "*" },
    }),
    "react@1.0.0": packageEntry(integrity("react")),
    "postgres@1.0.0": packageEntry(integrity("postgres")),
    "mysql2@1.0.0": packageEntry(integrity("mysql2")),
    "prisma@1.0.0": packageEntry(integrity("prisma")),
    "@electric-sql/pglite@1.0.0": packageEntry(integrity("pglite")),
    "@neondatabase/serverless@1.0.0": packageEntry(integrity("neon")),
    "@next/swc-test@1.0.0": packageEntry(integrity("swc-test"), {
      cpu: ["arm64"],
      os: ["darwin"],
    }),
    "@better-auth/core@1.0.0": packageEntry(integrity("better-auth-core"), {
      peerDependencies: { zod: "*" },
    }),
    "zod@1.0.0": packageEntry(integrity("zod")),
  };
  const snapshots = {
    [`better-auth@${betterAuthRef}`]: {
      dependencies: {
        "@better-auth/core": "1.0.0(zod@1.0.0)",
        zod: "1.0.0",
      },
      optionalDependencies: {
        "drizzle-orm": drizzleRef,
        mysql2: "1.0.0",
        next: nextRef,
        postgres: "1.0.0",
        prisma: "1.0.0",
        react: "1.0.0",
        "react-dom": reactDomRef,
        "@electric-sql/pglite": "1.0.0",
        "@neondatabase/serverless": "1.0.0",
      },
    },
    "better-auth@1.0.0(mysql2@1.0.0)(prisma@1.0.0)": {
      dependencies: {
        "@better-auth/core": "1.0.0(zod@1.0.0)",
        zod: "1.0.0",
      },
      optionalDependencies: {
        mysql2: "1.0.0",
        prisma: "1.0.0",
      },
    },
    [`drizzle-orm@${drizzleRef}`]: {
      optionalDependencies: {
        mysql2: "1.0.0",
        postgres: "1.0.0",
        prisma: "1.0.0",
        "@electric-sql/pglite": "1.0.0",
        "@neondatabase/serverless": "1.0.0",
      },
    },
    [`next@${nextRef}`]: {
      dependencies: {
        react: "1.0.0",
        "react-dom": reactDomRef,
      },
      optionalDependencies: {
        "@next/swc-test": "1.0.0",
      },
    },
    [`react-dom@${reactDomRef}`]: { dependencies: { react: "1.0.0" } },
    "react@1.0.0": {},
    "postgres@1.0.0": {},
    "mysql2@1.0.0": {},
    "prisma@1.0.0": {},
    "@electric-sql/pglite@1.0.0": {},
    "@neondatabase/serverless@1.0.0": {},
    "@next/swc-test@1.0.0": { optional: true },
    "@better-auth/core@1.0.0(zod@1.0.0)": {
      dependencies: { zod: "1.0.0" },
    },
    "zod@1.0.0": {},
  };
  return {
    lockfileVersion: "9.0",
    settings: { autoInstallPeers: true, excludeLinksFromLockfile: false },
    importers: {
      ".": {
        dependencies: {
          "better-auth": { specifier: "1.0.0", version: betterAuthRef },
          "drizzle-orm": { specifier: "1.0.0", version: drizzleRef },
          next: { specifier: "1.0.0", version: nextRef },
          postgres: { specifier: "1.0.0", version: "1.0.0" },
          react: { specifier: "1.0.0", version: "1.0.0" },
          "react-dom": { specifier: "1.0.0", version: reactDomRef },
          mysql2: { specifier: "1.0.0", version: "1.0.0" },
          prisma: { specifier: "1.0.0", version: "1.0.0" },
          "@electric-sql/pglite": { specifier: "1.0.0", version: "1.0.0" },
          "@neondatabase/serverless": { specifier: "1.0.0", version: "1.0.0" },
        },
      },
    },
    packages,
    snapshots,
  };
}

function syntheticAliasLock() {
  const integrity = (name) => `sha512-${Buffer.from(`integrity:${name}`).toString("base64")}`;
  return {
    lockfileVersion: "9.0",
    settings: { autoInstallPeers: true, excludeLinksFromLockfile: false },
    importers: {
      ".": {},
      "fixture-alias-source": {
        dependencies: {
          "string-width-cjs": {
            specifier: "npm:string-width@4.2.3",
            version: "string-width@4.2.3",
          },
        },
      },
    },
    packages: {
      "@isaacs/cliui@8.0.2": packageEntry(integrity("@isaacs/cliui")),
      "string-width@4.2.3": packageEntry(integrity("string-width")),
      "strip-ansi@6.0.1": packageEntry(integrity("strip-ansi"), {
        peerDependencies: { "peer-host": "^1.0.0" },
      }),
      "wrap-ansi@7.0.0": packageEntry(integrity("wrap-ansi")),
      "peer-host@1.0.0": packageEntry(integrity("peer-host")),
    },
    snapshots: {
      "@isaacs/cliui@8.0.2": {
        dependencies: {
          "string-width-cjs": "string-width@4.2.3",
          "wrap-ansi-cjs": "wrap-ansi@7.0.0",
        },
        optionalDependencies: {
          "strip-ansi-cjs": "strip-ansi@6.0.1(peer-host@1.0.0)",
        },
      },
      "string-width@4.2.3": {},
      "strip-ansi@6.0.1(peer-host@1.0.0)": {
        dependencies: { "peer-host": "1.0.0" },
      },
      "wrap-ansi@7.0.0": {
        dependencies: { "string-width-cjs": "string-width@4.2.3" },
      },
      "peer-host@1.0.0": {},
    },
  };
}

function syntheticAliasPeerLock() {
  const lock = structuredClone(syntheticAliasLock());
  lock.packages["needs-string-width@1.0.0"] = packageEntry(
    `sha512-${Buffer.from("integrity:needs-string-width").toString("base64")}`,
    { peerDependencies: { "string-width": "^4.0.0" } },
  );
  lock.snapshots["needs-string-width@1.0.0(string-width@4.2.3)"] = {
    dependencies: { "string-width": "4.2.3" },
  };
  return lock;
}

function referencedSnapshots(lock) {
  const references = [];
  for (const importer of Object.values(lock.importers)) {
    for (const kind of ["dependencies", "devDependencies"]) {
      for (const [name, value] of Object.entries(importer[kind] ?? {})) {
        if (typeof value.version === "string" && !value.version.startsWith("file:")) {
          references.push([name, value.version]);
        }
      }
    }
  }
  for (const snapshot of Object.values(lock.snapshots)) {
    for (const kind of ["dependencies", "optionalDependencies"]) {
      for (const [name, version] of Object.entries(snapshot[kind] ?? {})) {
        references.push([name, version]);
      }
    }
  }
  return references;
}

function referencedSnapshotKeys(lock) {
  return referencedSnapshots(lock).map(([installName, reference]) => {
    const contextIndex = reference.indexOf("(");
    const base = contextIndex === -1 ? reference : reference.slice(0, contextIndex);
    const separator = base.lastIndexOf("@");
    const version = separator > 0 ? base.slice(separator + 1) : undefined;
    return version && semver.valid(version) === version ? reference : `${installName}@${reference}`;
  });
}

test("consumer lock selects only the consumer's real registry peer closure", async (t) => {
  const directory = await mkdtemp(join(tmpdir(), "nexty-consumer-lock-"));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const root = join(directory, "root");
  const consumer = join(directory, "consumer");
  const artifactDir = join(directory, "artifact");
  await Promise.all([mkdir(root), mkdir(consumer), mkdir(artifactDir)]);
  const rootLock = syntheticAuthLock();
  await writeFile(join(root, "pnpm-lock.yaml"), stringify(rootLock));
  const tarball = await packPackage(artifactDir, {
    name: "@sample/auth",
    version: "1.0.0",
    dependencies: { "better-auth": "1.0.0" },
    peerDependencies: { "drizzle-orm": "1.0.0" },
  });
  const manifest = {
    name: "synthetic-auth-consumer",
    version: "0.0.0",
    private: true,
    dependencies: {
      "@sample/auth": `file:${tarball}`,
      "better-auth": "1.0.0",
      "drizzle-orm": "1.0.0",
      next: "1.0.0",
      postgres: "1.0.0",
      react: "1.0.0",
      "react-dom": "1.0.0",
    },
  };

  await seedConsumerLock(root, consumer, manifest);
  const lock = parse(await readFile(join(consumer, "pnpm-lock.yaml"), "utf8"));
  const packageNames = Object.keys(lock.packages).map((key) => key.slice(0, key.lastIndexOf("@")));

  for (const unexpected of [
    "mysql2",
    "prisma",
    "@electric-sql/pglite",
    "@neondatabase/serverless",
  ]) {
    assert.ok(
      !packageNames.includes(unexpected),
      `${unexpected} must stay out of Auth-only closure`,
    );
    assert.ok(
      !JSON.stringify(lock.snapshots).includes(`${unexpected}@`),
      `${unexpected} must not leak into a peer context`,
    );
  }
  assert.equal(
    lock.packages["better-auth@1.0.0"].resolution.integrity,
    rootLock.packages["better-auth@1.0.0"].resolution.integrity,
  );
  assert.ok(lock.packages["@next/swc-test@1.0.0"], "non-peer optional dependencies stay selected");
  assert.ok(lock.packages["postgres@1.0.0"]);
  const selectedAuthSnapshot = Object.entries(lock.snapshots).find(([key]) =>
    key.startsWith("better-auth@1.0.0("),
  )?.[1];
  assert.ok(selectedAuthSnapshot);
  assert.deepEqual(
    Object.keys(selectedAuthSnapshot.optionalDependencies).sort(),
    ["drizzle-orm", "next", "postgres", "react", "react-dom"].sort(),
  );
  const selectedNextSnapshot = Object.entries(lock.snapshots).find(([key]) =>
    key.startsWith("next@1.0.0("),
  )?.[1];
  assert.ok(selectedNextSnapshot);
  assert.deepEqual(selectedNextSnapshot.dependencies, {
    react: "1.0.0",
    "react-dom": "1.0.0(react@1.0.0)",
  });
  const retainedOptional = Object.entries(lock.snapshots).find(([key]) =>
    key.startsWith("next@1.0.0("),
  )?.[1].optionalDependencies;
  assert.deepEqual(retainedOptional, { "@next/swc-test": "1.0.0" });
  assert.equal(lock.snapshots["@next/swc-test@1.0.0"].optional, true);
  assert.deepEqual(lock.packages["@next/swc-test@1.0.0"], {
    resolution: {
      integrity: rootLock.packages["@next/swc-test@1.0.0"].resolution.integrity,
    },
    cpu: ["arm64"],
    os: ["darwin"],
  });
  const authArtifactSnapshot = Object.entries(lock.snapshots).find(([key]) =>
    key.startsWith("@sample/auth@file:"),
  )?.[1];
  assert.ok(authArtifactSnapshot);
  assert.deepEqual(authArtifactSnapshot.dependencies, {
    "better-auth":
      selectedAuthSnapshot &&
      Object.keys(lock.snapshots)
        .find((key) => key.startsWith("better-auth@1.0.0("))
        ?.slice("better-auth@".length),
    "drizzle-orm": "1.0.0(postgres@1.0.0)",
  });
  for (const [name, version] of referencedSnapshots(lock)) {
    assert.ok(lock.snapshots[`${name}@${version}`], `missing snapshot for ${name}@${version}`);
  }
});

test("consumer lock resolves npm aliases to real packages and preserves edge semantics", async (t) => {
  const directory = await mkdtemp(join(tmpdir(), "nexty-consumer-alias-"));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const root = join(directory, "root");
  const consumer = join(directory, "consumer");
  const artifactDir = join(directory, "artifact");
  await Promise.all([
    mkdir(root),
    mkdir(consumer),
    mkdir(artifactDir),
    mkdir(join(consumer, "patches"), { recursive: true }),
  ]);
  const rootLock = syntheticAliasLock();
  rootLock.packages["needs-width-alias@1.0.0"] = packageEntry(
    `sha512-${Buffer.from("integrity:needs-width-alias").toString("base64")}`,
    { peerDependencies: { "string-width-cjs": "^4.0.0" } },
  );
  rootLock.snapshots["needs-width-alias@1.0.0"] = {};
  await writeFile(join(root, "pnpm-lock.yaml"), stringify(rootLock));
  const patchText = "diff --git a/index.d.ts b/index.d.ts\n";
  await writeFile(join(consumer, "patches/string-width.patch"), patchText);
  const patchHash = createHash("sha256").update(patchText).digest("hex");
  const tarball = await packPackage(artifactDir, {
    name: "@sample/alias-consumer",
    version: "1.0.0",
    dependencies: {
      "@isaacs/cliui": "8.0.2",
      "needs-width-alias": "1.0.0",
    },
    optionalDependencies: {
      "strip-ansi-cjs": "npm:strip-ansi@^6.0.0",
      "peer-host": "1.0.0",
    },
  });

  await seedConsumerLock(root, consumer, {
    dependencies: {
      "@sample/alias-consumer": `file:${tarball}`,
      "string-width-cjs": "npm:string-width@4.2.3",
    },
    pnpm: {
      patchedDependencies: {
        "string-width@4.2.3": "patches/string-width.patch",
      },
    },
  });
  const lock = parse(await readFile(join(consumer, "pnpm-lock.yaml"), "utf8"));

  assert.equal(
    lock.importers["."].dependencies["string-width-cjs"].specifier,
    "npm:string-width@4.2.3",
  );
  assert.equal(
    lock.importers["."].dependencies["string-width-cjs"].version,
    `string-width@4.2.3(patch_hash=${patchHash})`,
  );
  assert.deepEqual(lock.packages["string-width@4.2.3"], rootLock.packages["string-width@4.2.3"]);
  assert.equal(lock.packages["string-width-cjs@4.2.3"], undefined);
  assert.equal(
    Object.keys(lock.snapshots).some((key) => key.startsWith("string-width-cjs@")),
    false,
  );

  const cliui = lock.snapshots["@isaacs/cliui@8.0.2"];
  assert.deepEqual(cliui.dependencies, {
    "string-width-cjs": `string-width@4.2.3(patch_hash=${patchHash})`,
    "wrap-ansi-cjs": "wrap-ansi@7.0.0",
  });
  assert.deepEqual(cliui.optionalDependencies, {
    "strip-ansi-cjs": "strip-ansi@6.0.1(peer-host@1.0.0)",
  });

  const artifact = Object.entries(lock.snapshots).find(([key]) =>
    key.startsWith("@sample/alias-consumer@file:"),
  )?.[1];
  assert.deepEqual(artifact.dependencies, {
    "@isaacs/cliui": "8.0.2",
    "needs-width-alias": "1.0.0(string-width-cjs@4.2.3(patch_hash=" + patchHash + "))",
  });
  assert.deepEqual(artifact.optionalDependencies, {
    "strip-ansi-cjs": "strip-ansi@6.0.1(peer-host@1.0.0)",
    "peer-host": "1.0.0",
  });

  assert.deepEqual(lock.snapshots["wrap-ansi@7.0.0"].dependencies, {
    "string-width-cjs": `string-width@4.2.3(patch_hash=${patchHash})`,
  });
  const aliasPeer = Object.entries(lock.snapshots).find(([key]) =>
    key.startsWith("needs-width-alias@1.0.0("),
  )?.[1];
  assert.deepEqual(aliasPeer.dependencies, {
    "string-width-cjs": `string-width@4.2.3(patch_hash=${patchHash})`,
  });
  assert.equal(lock.snapshots[`string-width@4.2.3(patch_hash=${patchHash})`].optional, undefined);
  assert.equal(lock.snapshots["strip-ansi@6.0.1(peer-host@1.0.0)"].optional, true);
  assert.equal(lock.snapshots["peer-host@1.0.0"].optional, true);
  assert.deepEqual(lock.patchedDependencies, {
    "string-width@4.2.3": {
      hash: patchHash,
      path: "patches/string-width.patch",
    },
  });
  for (const key of referencedSnapshotKeys(lock)) {
    assert.ok(lock.snapshots[key], `missing snapshot ${key}`);
  }
});

test("consumer lock does not expose an npm alias under its real peer name", async (t) => {
  const directory = await mkdtemp(join(tmpdir(), "nexty-consumer-alias-peer-"));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const root = join(directory, "root");
  const consumer = join(directory, "consumer");
  const artifactDir = join(directory, "artifact");
  await Promise.all([mkdir(root), mkdir(consumer), mkdir(artifactDir)]);
  await writeFile(join(root, "pnpm-lock.yaml"), stringify(syntheticAliasPeerLock()));
  const tarball = await packPackage(artifactDir, {
    name: "@sample/alias-peer-consumer",
    version: "1.0.0",
    dependencies: {
      "@isaacs/cliui": "8.0.2",
      "needs-string-width": "1.0.0",
      "peer-host": "1.0.0",
    },
  });

  await assert.rejects(
    seedConsumerLock(root, consumer, {
      dependencies: { "@sample/alias-peer-consumer": `file:${tarball}` },
    }),
    /needs-string-width requires explicit peer string-width/,
  );
});

test("consumer lock applies a declared patch to every rebuilt peer context", async (t) => {
  const directory = await mkdtemp(join(tmpdir(), "nexty-consumer-patch-"));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const root = join(directory, "root");
  const consumer = join(directory, "consumer");
  const artifactDir = join(directory, "artifact");
  await Promise.all([mkdir(root), mkdir(consumer), mkdir(artifactDir)]);
  await mkdir(join(consumer, "patches"));
  const rootLock = syntheticAuthLock();
  await writeFile(join(root, "pnpm-lock.yaml"), stringify(rootLock));
  const normalizedPatch = [
    "diff --git a/dist/index.d.mts b/dist/index.d.mts",
    "--- a/dist/index.d.mts",
    "+++ b/dist/index.d.mts",
    "@@ -1 +1 @@",
    "-export * from 'zod'",
    "+export type * from 'narrow-entry'",
    "",
  ].join("\n");
  await writeFile(
    join(consumer, "patches/better-auth.patch"),
    normalizedPatch.replaceAll("\n", "\r\n"),
  );
  const tarball = await packPackage(artifactDir, {
    name: "@sample/auth",
    version: "1.0.0",
    dependencies: { "better-auth": "1.0.0" },
    peerDependencies: { "drizzle-orm": "1.0.0" },
  });
  const manifest = {
    dependencies: {
      "@sample/auth": `file:${tarball}`,
      "better-auth": "1.0.0",
      "drizzle-orm": "1.0.0",
      next: "1.0.0",
      postgres: "1.0.0",
      react: "1.0.0",
      "react-dom": "1.0.0",
    },
    pnpm: {
      patchedDependencies: {
        "better-auth@1.0.0": "patches/better-auth.patch",
      },
    },
  };

  await seedConsumerLock(root, consumer, manifest);
  const lock = parse(await readFile(join(consumer, "pnpm-lock.yaml"), "utf8"));
  const hash = createHash("sha256").update(normalizedPatch).digest("hex");
  assert.deepEqual(lock.patchedDependencies, {
    "better-auth@1.0.0": { hash, path: "patches/better-auth.patch" },
  });

  const authSnapshots = Object.keys(lock.snapshots).filter((key) =>
    key.startsWith("better-auth@1.0.0("),
  );
  assert.ok(authSnapshots.length > 0);
  for (const key of authSnapshots) {
    assert.match(key, new RegExp(`^\u0022?better-auth@1\\.0\\.0\\(patch_hash=${hash}\\)`));
    assert.match(key, /\(drizzle-orm@[^)]+\)/);
  }
  assert.match(
    lock.importers["."].dependencies["better-auth"].version,
    new RegExp(`^1\\.0\\.0\\(patch_hash=${hash}\\)`),
  );
  const artifactSnapshot = Object.entries(lock.snapshots).find(([key]) =>
    key.startsWith("@sample/auth@file:"),
  )?.[1];
  assert.match(
    artifactSnapshot.dependencies["better-auth"],
    new RegExp(`^\u0022?1\\.0\\.0\\(patch_hash=${hash}\\)`),
  );
  assert.deepEqual(lock.packages["better-auth@1.0.0"], rootLock.packages["better-auth@1.0.0"]);
  assert.ok(
    Object.keys(lock.snapshots)
      .filter((key) => key.startsWith("drizzle-orm@"))
      .every((key) => !key.includes("patch_hash=")),
    "unpatched packages must not receive a patch hash",
  );
});

test("consumer lock rejects malformed, missing, and unselected patch declarations", async (t) => {
  const directory = await mkdtemp(join(tmpdir(), "nexty-consumer-patch-negative-"));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const root = join(directory, "root");
  const consumer = join(directory, "consumer");
  await Promise.all([mkdir(root), mkdir(join(consumer, "patches"), { recursive: true })]);
  await writeFile(join(root, "pnpm-lock.yaml"), stringify(syntheticAuthLock()));
  await writeFile(join(consumer, "patches/better-auth.patch"), "reviewed patch\n");
  const dependencies = {
    "better-auth": "1.0.0",
    "drizzle-orm": "1.0.0",
    next: "1.0.0",
    postgres: "1.0.0",
    react: "1.0.0",
    "react-dom": "1.0.0",
  };

  for (const [selector, path, expected] of [
    [
      "better-auth",
      "patches/better-auth.patch",
      /Patched dependency must be an exact name@version/,
    ],
    [
      "better-auth@^1.0.0",
      "patches/better-auth.patch",
      /Patched dependency must use an exact version/,
    ],
    [
      "better-auth@1.0.0",
      "patches/missing.patch",
      /Patch file for better-auth@1\.0\.0 does not exist/,
    ],
    [
      "better-auth@2.0.0",
      "patches/better-auth.patch",
      /Patch better-auth@2\.0\.0 does not match a selected registry package/,
    ],
  ]) {
    await assert.rejects(
      seedConsumerLock(root, consumer, {
        dependencies,
        pnpm: { patchedDependencies: { [selector]: path } },
      }),
      expected,
    );
  }
});

test("consumer lock still rejects an unselected required tarball peer", async (t) => {
  const directory = await mkdtemp(join(tmpdir(), "nexty-consumer-peer-"));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const root = join(directory, "root");
  const consumer = join(directory, "consumer");
  const artifactDir = join(directory, "artifact");
  await Promise.all([mkdir(root), mkdir(consumer), mkdir(artifactDir)]);
  await writeFile(
    join(root, "pnpm-lock.yaml"),
    stringify({
      lockfileVersion: "9.0",
      settings: { autoInstallPeers: true, excludeLinksFromLockfile: false },
      importers: { ".": {} },
      packages: {},
      snapshots: {},
    }),
  );
  const tarball = await packPackage(artifactDir, {
    name: "@sample/plugin",
    version: "1.0.0",
    peerDependencies: { "required-host": "^1.0.0" },
  });

  await assert.rejects(
    seedConsumerLock(root, consumer, {
      dependencies: { "@sample/plugin": `file:${tarball}` },
    }),
    /@sample\/plugin requires explicit peer required-host/,
  );
});

test("consumer lock rejects conflicting hard dependency contexts for one base version", async (t) => {
  const directory = await mkdtemp(join(tmpdir(), "nexty-consumer-context-"));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const root = join(directory, "root");
  const consumer = join(directory, "consumer");
  await Promise.all([mkdir(root), mkdir(consumer)]);
  const lock = syntheticAuthLock();
  lock.packages["conflict@1.0.0"] = packageEntry("sha512-conflict");
  lock.packages["left@1.0.0"] = packageEntry("sha512-left");
  lock.packages["right@1.0.0"] = packageEntry("sha512-right");
  lock.snapshots["conflict@1.0.0(left@1.0.0)"] = {
    dependencies: { left: "1.0.0" },
  };
  lock.snapshots["conflict@1.0.0(right@1.0.0)"] = {
    dependencies: { right: "1.0.0" },
  };
  lock.snapshots["left@1.0.0"] = {};
  lock.snapshots["right@1.0.0"] = {};
  lock.importers["."].dependencies.conflict = {
    specifier: "1.0.0",
    version: "1.0.0(left@1.0.0)",
  };
  await writeFile(join(root, "pnpm-lock.yaml"), stringify(lock));

  await assert.rejects(
    seedConsumerLock(root, consumer, {
      dependencies: { conflict: "1.0.0" },
    }),
    /Conflicting hard dependency contexts found for conflict@1\.0\.0/,
  );
});

test("consumer lock rejects an incompatible explicitly selected optional peer", async (t) => {
  const directory = await mkdtemp(join(tmpdir(), "nexty-consumer-optional-peer-"));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const root = join(directory, "root");
  const consumer = join(directory, "consumer");
  const artifactDir = join(directory, "artifact");
  await Promise.all([mkdir(root), mkdir(consumer), mkdir(artifactDir)]);
  await writeFile(
    join(root, "pnpm-lock.yaml"),
    stringify({
      lockfileVersion: "9.0",
      settings: { autoInstallPeers: true, excludeLinksFromLockfile: false },
      importers: { ".": {} },
      packages: {
        "optional-host@1.0.0": packageEntry("sha512-optional-host"),
      },
      snapshots: {
        "optional-host@1.0.0": {},
      },
    }),
  );
  const tarball = await packPackage(artifactDir, {
    name: "@sample/optional-peer",
    version: "1.0.0",
    peerDependencies: { "optional-host": "^2.0.0" },
    peerDependenciesMeta: { "optional-host": { optional: true } },
  });

  await assert.rejects(
    seedConsumerLock(root, consumer, {
      dependencies: {
        "@sample/optional-peer": `file:${tarball}`,
        "optional-host": "1.0.0",
      },
    }),
    /@sample\/optional-peer requires peer optional-host@\^2\.0\.0, but the consumer selects 1\.0\.0/,
  );
});

test("consumer lock rejects an incompatible provider in the selected graph for an optional peer", async (t) => {
  const directory = await mkdtemp(join(tmpdir(), "nexty-consumer-optional-provider-"));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const root = join(directory, "root");
  const consumer = join(directory, "consumer");
  const artifactDir = join(directory, "artifact");
  await Promise.all([mkdir(root), mkdir(consumer), mkdir(artifactDir)]);
  await writeFile(
    join(root, "pnpm-lock.yaml"),
    stringify({
      lockfileVersion: "9.0",
      settings: { autoInstallPeers: true, excludeLinksFromLockfile: false },
      importers: { ".": {} },
      packages: {
        "@sample/carrier@1.0.0": packageEntry("sha512-carrier"),
        "optional-host@1.0.0": packageEntry("sha512-optional-host"),
      },
      snapshots: {
        "@sample/carrier@1.0.0": {
          dependencies: { "optional-host": "1.0.0" },
        },
        "optional-host@1.0.0": {},
      },
    }),
  );
  const tarball = await packPackage(artifactDir, {
    name: "@sample/optional-peer",
    version: "1.0.0",
    peerDependencies: { "optional-host": "^2.0.0" },
    peerDependenciesMeta: { "optional-host": { optional: true } },
  });

  await assert.rejects(
    seedConsumerLock(root, consumer, {
      dependencies: {
        "@sample/optional-peer": `file:${tarball}`,
        "@sample/carrier": "1.0.0",
      },
    }),
    /@sample\/optional-peer requires peer optional-host@\^2\.0\.0, but the selected graph only provides 1\.0\.0/,
  );
});

async function assertStalePeerHintFallsBackToSelectedProvider(t, optional) {
  const directory = await mkdtemp(join(tmpdir(), "nexty-consumer-peer-hint-fallback-"));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const root = join(directory, "root");
  const consumer = join(directory, "consumer");
  await Promise.all([mkdir(root), mkdir(consumer)]);
  await writeFile(
    join(root, "pnpm-lock.yaml"),
    stringify({
      lockfileVersion: "9.0",
      settings: { autoInstallPeers: true, excludeLinksFromLockfile: false },
      importers: { ".": {} },
      packages: {
        "@sample/plugin@1.0.0": packageEntry("sha512-plugin", {
          peerDependencies: { "peer-host": "^1.0.0" },
          ...(optional ? { peerDependenciesMeta: { "peer-host": { optional: true } } } : {}),
        }),
        "@sample/carrier@1.0.0": packageEntry("sha512-carrier"),
        "peer-host@1.0.0": packageEntry("sha512-peer-host-1"),
        "peer-host@1.1.0": packageEntry("sha512-peer-host-1.1"),
      },
      snapshots: {
        "@sample/plugin@1.0.0(peer-host@1.0.0)": {
          [optional ? "optionalDependencies" : "dependencies"]: {
            "peer-host": "1.0.0",
          },
        },
        "@sample/carrier@1.0.0": {
          dependencies: { "peer-host": "1.1.0" },
        },
        "peer-host@1.0.0": {},
        "peer-host@1.1.0": {},
      },
    }),
  );

  await seedConsumerLock(root, consumer, {
    dependencies: {
      "@sample/plugin": "1.0.0",
      "@sample/carrier": "1.0.0",
    },
  });
  const lock = parse(await readFile(join(consumer, "pnpm-lock.yaml"), "utf8"));
  const pluginSnapshot = Object.entries(lock.snapshots).find(([key]) =>
    key.startsWith("@sample/plugin@1.0.0("),
  )?.[1];
  assert.ok(pluginSnapshot);
  assert.deepEqual(pluginSnapshot[optional ? "optionalDependencies" : "dependencies"], {
    "peer-host": "1.1.0",
  });
  assert.ok(lock.packages["peer-host@1.1.0"]);
  assert.equal(lock.packages["peer-host@1.0.0"], undefined);
}

test("consumer lock falls back to the selected optional peer when its root hint is stale", async (t) => {
  await assertStalePeerHintFallsBackToSelectedProvider(t, true);
});

test("consumer lock falls back to the selected required peer when its root hint is stale", async (t) => {
  await assertStalePeerHintFallsBackToSelectedProvider(t, false);
});

test("consumer lock accepts only an exact parent-peer compatibility exception", async (t) => {
  const directory = await mkdtemp(join(tmpdir(), "nexty-consumer-peer-exception-"));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const root = join(directory, "root");
  const consumer = join(directory, "consumer");
  const artifactDir = join(directory, "artifact");
  await Promise.all([mkdir(root), mkdir(consumer), mkdir(artifactDir)]);
  await writeFile(
    join(root, "pnpm-lock.yaml"),
    stringify({
      lockfileVersion: "9.0",
      settings: { autoInstallPeers: true, excludeLinksFromLockfile: false },
      importers: { ".": {} },
      packages: {
        "compatible-host@0.44.7": packageEntry("sha512-compatible-host"),
      },
      snapshots: {
        "compatible-host@0.44.7": {},
      },
    }),
  );
  const tarball = await packPackage(artifactDir, {
    name: "@sample/exact-exception",
    version: "1.4.7",
    peerDependencies: { "compatible-host": "^0.41.0" },
    peerDependenciesMeta: { "compatible-host": { optional: true } },
  });
  const manifest = {
    dependencies: {
      "@sample/exact-exception": `file:${tarball}`,
      "compatible-host": "0.44.7",
    },
    pnpm: {
      peerDependencyRules: {
        allowedVersions: {
          "@sample/exact-exception@1.4.7>compatible-host": "0.44.7",
        },
      },
    },
  };

  await seedConsumerLock(root, consumer, manifest);
  const lock = parse(await readFile(join(consumer, "pnpm-lock.yaml"), "utf8"));
  const snapshot = Object.entries(lock.snapshots).find(([key]) =>
    key.startsWith("@sample/exact-exception@file:"),
  )?.[1];
  assert.ok(snapshot?.optionalDependencies);
  assert.deepEqual(snapshot.optionalDependencies, { "compatible-host": "0.44.7" });

  for (const allowedVersions of [
    { "compatible-host": "0.44.7" },
    { "@sample/exact-exception>compatible-host": "0.44.7" },
    { "@sample/exact-exception@1.4.7>compatible-host": "^0.44.0" },
    { "@sample/exact-exception@1.4.7>different-peer": "0.44.7" },
  ]) {
    await assert.rejects(
      seedConsumerLock(root, consumer, {
        ...manifest,
        pnpm: { peerDependencyRules: { allowedVersions } },
      }),
      /@sample\/exact-exception requires peer compatible-host@\^0\.41\.0, but the consumer selects 0\.44\.7/,
    );
  }
});
