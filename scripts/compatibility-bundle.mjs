import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import {
  mkdir,
  readFile,
  readdir,
  rm,
  stat,
  writeFile,
} from "node:fs/promises";
import { dirname, isAbsolute, join, posix, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import semver from "semver";

import { normalizedFileMap, readPackageJson, readTgz } from "./release/lib/tar.mjs";

const producerName = "@sunpcm/niu-auth";
const compatibilityExport = "./compatibility/manifest.json";
const scriptRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");

function assertExactSelector(selector) {
  assert.equal(typeof selector, "string", "Compatibility selector must be a string");
  const separator = selector.lastIndexOf("@");
  assert.ok(separator > 0, `Compatibility selector must be name@version: ${selector}`);
  const name = selector.slice(0, separator);
  const version = selector.slice(separator + 1);
  assert.equal(
    semver.valid(version),
    version,
    `Compatibility selector must use an exact version: ${selector}`,
  );
  return { name, version };
}

function hashPatch(contents) {
  const normalized = contents.toString("utf8").replaceAll("\r\n", "\n");
  return createHash("sha256").update(normalized, "utf8").digest("hex");
}

function patchTargets(contents) {
  const targets = new Set();
  for (const line of contents.toString("utf8").split(/\r?\n/)) {
    const match = /^(?:---|\+\+\+) (?:a\/|b\/)?(.+?)(?:\t.*)?$/.exec(line);
    if (!match || match[1] === "/dev/null") continue;
    targets.add(match[1]);
  }
  return [...targets].sort();
}

function assertDeclarationTargets(targets, label) {
  assert.ok(Array.isArray(targets) && targets.length, `${label} has no declaration targets`);
  for (const target of targets) {
    assertRelativePath(target, `Target for ${label}`);
    assert.match(
      target,
      /\.d\.(?:ts|mts|cts)$/,
      `Compatibility patches may only change declaration files: ${label}`,
    );
  }
}

function assertRelativePath(path, label) {
  assert.equal(typeof path, "string", `${label} must be a string`);
  assert.ok(path.length > 0, `${label} cannot be empty`);
  assert.equal(isAbsolute(path), false, `${label} must be relative`);
  assert.ok(!path.split(/[\\/]/).includes(".."), `${label} cannot escape its package`);
  return path.replaceAll("\\", "/");
}

function compatibilityManifestFile(packageJson) {
  assert.equal(
    typeof packageJson.exports,
    "object",
    "Compatibility tarball has no public exports map",
  );
  const target = packageJson.exports?.[compatibilityExport];
  assert.equal(
    typeof target,
    "string",
    `Compatibility public export ${compatibilityExport} must be a string target`,
  );
  assert.match(
    target,
    /^\.\//,
    `Compatibility public export ${compatibilityExport} must start with ./`,
  );
  return assertRelativePath(
    target.slice(2),
    `Compatibility public export ${compatibilityExport}`,
  );
}

function entryForSelector(manifest, selector) {
  const found = manifest.patches.filter((patch) => patch.selector === selector);
  assert.equal(found.length, 1, `Compatibility manifest must contain exactly one ${selector}`);
  return found[0];
}

export function validateCompatibilityManifest(manifest, { producer } = {}) {
  assert.equal(manifest?.schemaVersion, 1, "Compatibility manifest schemaVersion must be 1");
  assert.equal(manifest?.kind, "nexty-compatibility", "Invalid compatibility manifest kind");
  assert.equal(
    manifest?.producer?.name,
    producer?.name ?? producerName,
    "Compatibility bundle producer name differs",
  );
  assert.ok(semver.valid(manifest.producer.version), "Compatibility producer version is invalid");
  if (producer?.version !== undefined) {
    assert.equal(
      manifest.producer.version,
      producer.version,
      "Compatibility bundle producer version differs from tarball",
    );
  }
  assert.ok(Array.isArray(manifest.patches) && manifest.patches.length, "No compatibility patches");

  const seen = new Set();
  for (const patch of manifest.patches) {
    const { name, version } = assertExactSelector(patch.selector);
    assert.ok(!seen.has(patch.selector), `Duplicate compatibility selector ${patch.selector}`);
    seen.add(patch.selector);
    assert.equal(typeof patch.path, "string", `Missing patch path for ${patch.selector}`);
    assert.match(
      patch.path,
      /^patches\/[^/]+\.patch$/,
      `Patch path for ${patch.selector} must stay under patches/`,
    );
    assert.match(patch.sha256, /^[0-9a-f]{64}$/, `Invalid patch hash for ${patch.selector}`);
    assertDeclarationTargets(patch.targets, patch.selector);
    assert.equal(typeof patch.reason, "string", `Missing reason for ${patch.selector}`);
    assert.ok(patch.reason.trim().length, `Empty reason for ${patch.selector}`);
    assert.ok(name && version, `Invalid selector ${patch.selector}`);
  }
  assert.equal(
    Object.hasOwn(manifest, "sri") ||
      Object.hasOwn(manifest, "sha256") ||
      Object.hasOwn(manifest, "tarball"),
    false,
    "Compatibility manifest must not contain its own tarball integrity (circular reference)",
  );
  return manifest;
}

export async function buildCompatibilityManifest(root = scriptRoot) {
  const source = JSON.parse(
    await readFile(join(root, "patches", "compatibility.json"), "utf8"),
  );
  const packageManifest = JSON.parse(
    await readFile(join(root, "packages", "auth", "package.json"), "utf8"),
  );
  const rootManifest = JSON.parse(await readFile(join(root, "package.json"), "utf8"));
  assert.equal(packageManifest.name, producerName, "Compatibility producer must be niu-auth");
  assert.equal(source.schemaVersion, 1, "patches/compatibility.json schemaVersion must be 1");
  assert.ok(Array.isArray(source.patches) && source.patches.length, "No source compatibility patches");

  const patchedDependencies = rootManifest.pnpm?.patchedDependencies ?? {};
  const patches = [];
  const seen = new Set();
  for (const sourcePatch of source.patches) {
    assertExactSelector(sourcePatch.selector);
    assert.ok(!seen.has(sourcePatch.selector), `Duplicate source selector ${sourcePatch.selector}`);
    seen.add(sourcePatch.selector);
    const sourcePath = assertRelativePath(sourcePatch.path, "Source patch path");
    assert.match(sourcePath, /^patches\/[^/]+\.patch$/, "Source patches must stay under patches/");
    const contents = await readFile(join(root, sourcePath));
    assert.ok(
      Object.hasOwn(patchedDependencies, sourcePatch.selector),
      `Root pnpm.patchedDependencies has no ${sourcePatch.selector}`,
    );
    assert.equal(
      assertRelativePath(
        patchedDependencies[sourcePatch.selector],
        `pnpm.patchedDependencies[${sourcePatch.selector}]`,
      ),
      sourcePath,
      `Root pnpm.patchedDependencies path differs for ${sourcePatch.selector}`,
    );
    const targets = patchTargets(contents);
    assertDeclarationTargets(targets, sourcePatch.selector);
    patches.push({
      selector: sourcePatch.selector,
      path: sourcePath,
      sha256: hashPatch(contents),
      targets,
      reason: sourcePatch.reason,
      contents,
    });
  }

  const manifest = validateCompatibilityManifest({
    schemaVersion: 1,
    kind: "nexty-compatibility",
    producer: {
      name: packageManifest.name,
      version: packageManifest.version,
    },
    patches: patches.map(({ contents: _contents, ...patch }) => patch),
  });
  return { manifest, patches };
}

export async function materializeCompatibilityBundle({
  root = scriptRoot,
  destination = join(root, "packages", "auth", "dist", "compatibility"),
} = {}) {
  const { manifest, patches } = await buildCompatibilityManifest(root);
  await rm(destination, { recursive: true, force: true });
  await mkdir(join(destination, "patches"), { recursive: true });
  for (const patch of patches) {
    const destinationPath = join(destination, patch.path);
    await mkdir(dirname(destinationPath), { recursive: true });
    await writeFile(destinationPath, patch.contents);
  }
  const manifestPath = join(destination, "manifest.json");
  await writeFile(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`);
  return { manifest, manifestPath, destination };
}

export async function extractCompatibilityBundle({
  tarball,
  releaseManifest,
  destination,
  selectors,
} = {}) {
  assert.ok(tarball, "Compatibility extraction requires a tarball");
  assert.ok(releaseManifest, "Compatibility extraction requires an external release manifest");
  assert.ok(destination, "Compatibility extraction requires a destination");

  const tarballBytes = await readFile(tarball);
  const actualSha256 = createHash("sha256").update(tarballBytes).digest("hex");
  const expected = releaseManifest?.packages?.[producerName];
  assert.ok(expected, `External release manifest has no ${producerName}`);
  assert.equal(actualSha256, expected.sha256, `${producerName} tarball sha256 differs`);
  const actualSri = `sha256-${Buffer.from(actualSha256, "hex").toString("base64")}`;
  assert.equal(actualSri, expected.sri, `${producerName} tarball SRI differs`);

  const archive = readTgz(tarball);
  const packageJson = readPackageJson(archive.files).json;
  assert.equal(packageJson.name, producerName, "Compatibility tarball producer differs");
  assert.equal(packageJson.version, expected.version, "Compatibility tarball version differs");
  const files = normalizedFileMap(archive.files);
  const manifestFile = compatibilityManifestFile(packageJson);
  const manifestContent = files.get(manifestFile);
  assert.ok(
    manifestContent,
    `niu-auth tarball public export ${compatibilityExport} points to missing ${manifestFile}`,
  );
  const manifest = validateCompatibilityManifest(JSON.parse(manifestContent.toString("utf8")), {
    producer: packageJson,
  });

  const selected = selectors ? new Set(selectors) : new Set(manifest.patches.map((p) => p.selector));
  for (const selector of selected) entryForSelector(manifest, selector);
  const selectedPatches = manifest.patches.filter((patch) => selected.has(patch.selector));
  assert.ok(selectedPatches.length, "Compatibility extraction selected no patches");

  let existing = null;
  try {
    existing = await stat(destination);
  } catch (error) {
    if (error?.code !== "ENOENT") throw error;
  }
  const markerPath = join(destination, ".nexty-compatibility.json");
  if (existing?.isDirectory()) {
    const entries = await readdir(destination);
    if (entries.length) {
      let marker;
      try {
        marker = JSON.parse(await readFile(markerPath, "utf8"));
      } catch (error) {
        if (error?.code === "ENOENT") {
          throw new Error(
            `Compatibility destination is not empty and is not owned by this extractor: ${destination}`,
          );
        }
        throw error;
      }
      assert.equal(marker.kind, "nexty-compatibility-extraction", "Unknown extraction ownership marker");
      assert.equal(marker.producer, `${producerName}@${packageJson.version}`, "Extraction producer differs");
    }
  } else if (existing) {
    throw new Error(`Compatibility destination is not a directory: ${destination}`);
  }
  await mkdir(join(destination, "patches"), { recursive: true });
  for (const patch of selectedPatches) {
    const contents = files.get(posix.join(posix.dirname(manifestFile), patch.path));
    assert.ok(contents, `Compatibility tarball is missing ${patch.path}`);
    assert.equal(hashPatch(contents), patch.sha256, `Compatibility hash differs for ${patch.selector}`);
    assert.deepEqual(
      patchTargets(contents),
      patch.targets,
      `Compatibility targets differ for ${patch.selector}`,
    );
    const outputPath = join(destination, patch.path);
    await mkdir(dirname(outputPath), { recursive: true });
    await writeFile(outputPath, contents);
  }
  const selectedManifest = {
    ...manifest,
    patches: selectedPatches,
  };
  await writeFile(
    join(destination, "manifest.json"),
    `${JSON.stringify(selectedManifest, null, 2)}\n`,
  );
  await writeFile(
    markerPath,
    `${JSON.stringify(
      {
        schemaVersion: 1,
        kind: "nexty-compatibility-extraction",
        producer: `${producerName}@${packageJson.version}`,
        manifest: "manifest.json",
        patches: selectedPatches.map((patch) => patch.path),
      },
      null,
      2,
    )}\n`,
  );
  return { manifest: selectedManifest, destination };
}

export async function listCompatibilitySelectors(directory) {
  const manifest = JSON.parse(await readFile(join(directory, "manifest.json"), "utf8"));
  validateCompatibilityManifest(manifest);
  return manifest.patches.map((patch) => patch.selector);
}

async function main(args) {
  const [command, ...rest] = args;
  if (command === "materialize") {
    const result = await materializeCompatibilityBundle();
    process.stdout.write(`${result.manifestPath}\n`);
    return;
  }
  if (command === "clean") {
    await rm(join(scriptRoot, "packages", "auth", "dist", "compatibility"), {
      recursive: true,
      force: true,
    });
    return;
  }
  if (command === "extract") {
    const options = {};
    for (let index = 0; index < rest.length; index += 2) {
      const key = rest[index];
      const value = rest[index + 1];
      assert.match(key ?? "", /^--[a-z][a-z-]*$/, `Invalid CLI option: ${key}`);
      assert.ok(value && !value.startsWith("--"), `Missing value for ${key}`);
      options[key] = value;
    }
    for (const required of ["--release-manifest", "--tarball", "--out"]) {
      assert.ok(options[required], `Missing required option ${required}`);
    }
    const releaseManifest = JSON.parse(
      await readFile(resolve(options["--release-manifest"]), "utf8"),
    );
    await extractCompatibilityBundle({
      tarball: resolve(options["--tarball"]),
      releaseManifest,
      destination: resolve(options["--out"]),
    });
    return;
  }
  throw new Error("Usage: compatibility-bundle.mjs materialize|clean|extract");
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  await main(process.argv.slice(2));
}

