import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import { join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import semver from "semver";
import { parse, stringify } from "yaml";

const dependencyKinds = ["dependencies", "devDependencies"];

function baseVersion(reference) {
  assert.equal(typeof reference, "string", `Invalid lock reference: ${reference}`);
  const context = reference.indexOf("(");
  return context === -1 ? reference : reference.slice(0, context);
}

function parseRegistryReference(reference) {
  const base = baseVersion(reference);
  const separator = base.lastIndexOf("@");
  if (separator <= 0) return undefined;
  const name = base.slice(0, separator);
  const version = base.slice(separator + 1);
  if (semver.valid(version) !== version) return undefined;
  return {
    name,
    version,
    context: reference.slice(base.length),
  };
}

function parseAliasSpecifier(specifier) {
  if (!specifier.startsWith("npm:")) return undefined;
  const target = specifier.slice("npm:".length);
  const separator = target.lastIndexOf("@");
  assert.ok(separator > 0, `Invalid npm alias specifier: ${specifier}`);
  const name = target.slice(0, separator);
  const range = target.slice(separator + 1);
  assert.ok(semver.validRange(range), `Invalid npm alias version: ${specifier}`);
  return { name, range };
}

function normalizeReferenceForPackage(name, reference) {
  const parsed = parseRegistryReference(reference);
  if (!parsed) {
    const version = baseVersion(reference);
    assert.equal(semver.valid(version), version, `Invalid lock reference: ${reference}`);
    return reference;
  }
  assert.equal(parsed.name, name, `Lock reference ${reference} does not target ${name}`);
  return `${parsed.version}${parsed.context}`;
}

function sameRecord(records) {
  const serialized = records.map((record) => {
    const normalize = (value) =>
      Object.fromEntries(
        Object.entries(value ?? {})
          .sort(([left], [right]) => left.localeCompare(right))
          .map(([name, reference]) => [name, baseVersion(reference)]),
      );
    return JSON.stringify({
      dependencies: normalize(record.dependencies),
      optionalDependencies: normalize(record.optionalDependencies),
    });
  });
  return serialized.every((value) => value === serialized[0]);
}

function optionalPeer(metadata, name) {
  return metadata.peerDependenciesMeta?.[name]?.optional === true;
}

function exactParentPeerVersion(parent, peer) {
  const separator = parent.lastIndexOf("@");
  if (separator <= 0) return undefined;
  const name = parent.slice(0, separator);
  const version = parent.slice(separator + 1);
  if (!semver.valid(version)) return undefined;
  return { name, version, peer };
}

function allowedPeerVersion(manifest, node, peer, providerVersion) {
  const rules = manifest.pnpm?.peerDependencyRules?.allowedVersions;
  if (!rules || typeof rules !== "object") return false;
  for (const [selector, allowedVersion] of Object.entries(rules)) {
    const separator = selector.lastIndexOf(">");
    if (separator === -1) continue;
    const parsed = exactParentPeerVersion(
      selector.slice(0, separator),
      selector.slice(separator + 1),
    );
    if (!parsed) continue;
    if (
      parsed.name === node.name &&
      parsed.version === node.version &&
      parsed.peer === peer &&
      typeof allowedVersion === "string" &&
      semver.valid(allowedVersion) === allowedVersion &&
      providerVersion === allowedVersion
    ) {
      return true;
    }
  }
  return false;
}

function parsePatchedDependencySelector(selector) {
  const separator = selector.lastIndexOf("@");
  assert.ok(separator > 0, `Patched dependency must be an exact name@version: ${selector}`);
  const name = selector.slice(0, separator);
  const version = selector.slice(separator + 1);
  assert.equal(
    semver.valid(version),
    version,
    `Patched dependency must use an exact version: ${selector}`,
  );
  return { name, version };
}

async function readPatchedDependencies(consumer, manifest) {
  const configured = manifest.pnpm?.patchedDependencies;
  if (!configured) return new Map();
  assert.equal(typeof configured, "object", "pnpm.patchedDependencies must be an object");

  const patches = new Map();
  for (const [selector, configuredPath] of Object.entries(configured)) {
    const { name, version } = parsePatchedDependencySelector(selector);
    assert.equal(typeof configuredPath, "string", `Patch path for ${selector} must be a string`);
    assert.ok(configuredPath.length, `Patch path for ${selector} cannot be empty`);
    const patchFile = resolve(consumer, configuredPath);
    let contents;
    try {
      contents = await readFile(patchFile, "utf8");
    } catch (error) {
      if (error?.code === "ENOENT") {
        throw new Error(`Patch file for ${selector} does not exist: ${configuredPath}`);
      }
      throw error;
    }
    const normalized = contents.replaceAll("\r\n", "\n");
    patches.set(`${name}@${version}`, {
      selector,
      name,
      version,
      hash: createHash("sha256").update(normalized, "utf8").digest("hex"),
      path: relative(consumer, patchFile).replaceAll("\\", "/"),
    });
  }
  return patches;
}

/**
 * Select the consumer's reachable registry and tarball graph from the reviewed root lock,
 * then rebuild peer-context snapshots from that graph.
 */
export async function seedConsumerLock(root, consumer, manifest) {
  const rootLock = parse(await readFile(join(root, "pnpm-lock.yaml"), "utf8"));
  const rootImporters = Object.values(rootLock.importers ?? {});
  const rootPackages = rootLock.packages ?? {};
  const rootSnapshots = rootLock.snapshots ?? {};
  const artifacts = new Map();
  const registryNodes = new Map();
  const artifactNodes = new Map();
  const directRegistry = new Map();
  const directArtifacts = new Map();
  const providerNames = new Map();
  const patches = await readPatchedDependencies(consumer, manifest);

  for (const [name, specifier] of Object.entries({
    ...manifest.dependencies,
    ...manifest.devDependencies,
    ...manifest.pnpm?.overrides,
  })) {
    if (!specifier.startsWith("file:")) continue;
    const file = specifier.startsWith("file://")
      ? fileURLToPath(specifier)
      : resolve(consumer, specifier.slice(5));
    assert.ok(file.endsWith(".tgz"), "Only real tarballs can cross the consumer boundary");
    const pkg = JSON.parse(
      execFileSync("tar", ["-xOzf", file, "package/package.json"], {
        encoding: "utf8",
      }),
    );
    assert.equal(pkg.name, name);
    assert.ok(semver.valid(pkg.version));
    const integrity = `sha512-${createHash("sha512")
      .update(await readFile(file))
      .digest("base64")}`;
    const ref = specifier.startsWith("file://") ? `file:${file}` : specifier;
    const packageKey = `${name}@${ref}`;
    artifacts.set(name, {
      pkg,
      ref,
      packageKey,
      packageEntry: {
        resolution: { integrity, tarball: ref },
        ...(pkg.engines ? { engines: pkg.engines } : {}),
      },
    });
  }

  function importerReferences(name) {
    const references = [];
    for (const importer of rootImporters) {
      for (const kind of dependencyKinds) {
        for (const [installName, dependency] of Object.entries(importer[kind] ?? {})) {
          const reference = dependency?.version;
          if (typeof reference !== "string") continue;
          const target = parseRegistryReference(reference);
          if (installName === name || target?.name === name) references.push(reference);
        }
      }
    }
    return references;
  }

  function snapshotReferences(name, version) {
    const prefix = `${name}@${version}`;
    return Object.keys(rootSnapshots).filter(
      (key) => key === prefix || key.startsWith(`${prefix}(`),
    );
  }

  function registryVersions(name) {
    return Object.keys(rootPackages)
      .filter((key) => key.startsWith(`${name}@`))
      .map((key) => key.slice(name.length + 1))
      .filter((version) => semver.valid(version));
  }

  function pickRegistryVersion(name, range, preferredReference) {
    const preferredVersion = preferredReference
      ? (parseRegistryReference(preferredReference)?.version ?? baseVersion(preferredReference))
      : undefined;
    if (
      preferredVersion &&
      semver.satisfies(preferredVersion, range, { includePrerelease: true })
    ) {
      return preferredVersion;
    }
    const candidates = new Set([
      ...registryVersions(name),
      ...importerReferences(name).map((reference) =>
        baseVersion(normalizeReferenceForPackage(name, reference)),
      ),
    ]);
    const version = [...candidates]
      .filter((candidate) => semver.satisfies(candidate, range, { includePrerelease: true }))
      .sort(semver.rcompare)[0];
    assert.ok(version, `${name}@${range} is absent from the reviewed lock`);
    return version;
  }

  function candidateSnapshotReferences(name, version, preferredReference) {
    const keys = new Set(
      snapshotReferences(name, version).map((key) => key.slice(name.length + 1)),
    );
    for (const reference of importerReferences(name)) {
      const normalized = normalizeReferenceForPackage(name, reference);
      if (baseVersion(normalized) === version) keys.add(normalized);
    }
    if (preferredReference) {
      const normalized = normalizeReferenceForPackage(name, preferredReference);
      if (baseVersion(normalized) === version) keys.add(normalized);
    }
    assert.ok(keys.size, `No reviewed peer context found for ${name}@${version}`);
    return [...keys];
  }

  function normalizeSnapshot(name, metadata, reference) {
    const key = `${name}@${reference}`;
    const snapshot = rootSnapshots[key];
    assert.ok(snapshot, `Missing reviewed snapshot ${key}`);
    const peers = new Set(Object.keys(metadata.peerDependencies ?? {}));
    return {
      dependencies: Object.fromEntries(
        Object.entries(snapshot.dependencies ?? {}).filter(
          ([dependency]) => !peers.has(dependency),
        ),
      ),
      optionalDependencies: Object.fromEntries(
        Object.entries(snapshot.optionalDependencies ?? {}).filter(
          ([dependency]) => !peers.has(dependency),
        ),
      ),
      transitivePeerDependencies: snapshot.transitivePeerDependencies ?? [],
    };
  }

  function selectRegistryNode(name, range, preferredReference) {
    const version = pickRegistryVersion(name, range, preferredReference);
    const key = `${name}@${version}`;
    let node = registryNodes.get(key);
    if (node) {
      if (preferredReference) {
        node.preferredReferences.add(normalizeReferenceForPackage(name, preferredReference));
      }
      return node;
    }
    const metadata = rootPackages[key];
    assert.ok(metadata?.resolution?.integrity, `${key} lacks reviewed integrity metadata`);
    node = {
      kind: "registry",
      name,
      version,
      packageKey: key,
      metadata,
      patch: patches.get(`${name}@${version}`),
      preferredReferences: new Set(candidateSnapshotReferences(name, version, preferredReference)),
      peerHints: new Map(),
      dependencies: new Map(),
      optionalDependencies: new Map(),
    };
    registryNodes.set(key, node);
    const sourceReference = [...node.preferredReferences][0];
    const sourceSnapshot = rootSnapshots[`${name}@${sourceReference}`];
    const source = normalizeSnapshot(name, metadata, sourceReference);
    for (const peer of Object.keys(metadata.peerDependencies ?? {})) {
      const hint =
        sourceSnapshot.dependencies?.[peer] ?? sourceSnapshot.optionalDependencies?.[peer];
      if (hint) node.peerHints.set(peer, hint);
    }
    for (const [dependency, reference] of Object.entries(source.dependencies)) {
      node.dependencies.set(
        dependency,
        selectDependency(dependency, baseVersion(reference), reference),
      );
    }
    for (const [dependency, reference] of Object.entries(source.optionalDependencies)) {
      node.optionalDependencies.set(
        dependency,
        selectDependency(dependency, baseVersion(reference), reference),
      );
    }
    return node;
  }

  function selectArtifactNode(name) {
    const artifact = artifacts.get(name);
    assert.ok(artifact, `Unknown local artifact ${name}`);
    let node = artifactNodes.get(name);
    if (node) return node;
    node = {
      kind: "artifact",
      name,
      version: artifact.pkg.version,
      packageKey: artifact.packageKey,
      pkg: artifact.pkg,
      packageEntry: artifact.packageEntry,
      localReference: artifact.ref,
      peerHints: new Map(),
      dependencies: new Map(),
      optionalDependencies: new Map(),
    };
    artifactNodes.set(name, node);
    for (const [dependency, range] of Object.entries(artifact.pkg.dependencies ?? {})) {
      assert.doesNotMatch(range, /^(?:workspace|catalog|link):/);
      node.dependencies.set(dependency, selectDependency(dependency, range));
    }
    for (const [dependency, range] of Object.entries(artifact.pkg.optionalDependencies ?? {})) {
      assert.doesNotMatch(range, /^(?:workspace|catalog|link):/);
      node.optionalDependencies.set(dependency, selectDependency(dependency, range));
    }
    return node;
  }

  function selectDependency(name, range, preferredReference) {
    let targetName = name;
    let targetRange = range;
    if (preferredReference) {
      const target = parseRegistryReference(preferredReference);
      targetName = target?.name ?? name;
      targetRange = target?.version ?? baseVersion(preferredReference);
    } else {
      const alias = parseAliasSpecifier(range);
      if (alias) {
        targetName = alias.name;
        targetRange = alias.range;
      }
    }

    let node;
    if (artifacts.has(targetName)) {
      const version = artifacts.get(targetName).pkg.version;
      if (!targetRange.startsWith("file:")) {
        assert.ok(
          semver.satisfies(version, targetRange, { includePrerelease: true }),
          `${targetName}@${version} does not satisfy ${targetRange}`,
        );
      }
      node = selectArtifactNode(targetName);
    } else {
      node = selectRegistryNode(targetName, targetRange, preferredReference);
    }
    const names = providerNames.get(node) ?? new Set();
    names.add(name);
    providerNames.set(node, names);
    return node;
  }

  for (const kind of dependencyKinds) {
    for (const [name, version] of Object.entries(manifest[kind] ?? {})) {
      if (!version.startsWith("file:")) {
        const alias = parseAliasSpecifier(version);
        assert.ok(
          alias ? semver.valid(alias.range) === alias.range : semver.valid(version) === version,
          `${name} must be pinned`,
        );
      }
      const node = selectDependency(name, version);
      const destination = node.kind === "artifact" ? directArtifacts : directRegistry;
      destination.set(name, node);
    }
  }

  const registryNodeList = [...registryNodes.values()];
  const allNodes = [...registryNodeList, ...artifactNodes.values()];

  for (const patch of patches.values()) {
    assert.ok(
      registryNodeList.some((node) => node.name === patch.name && node.version === patch.version),
      `Patch ${patch.selector} does not match a selected registry package`,
    );
  }

  for (const node of registryNodeList) {
    const normalized = [...node.preferredReferences].map((reference) =>
      normalizeSnapshot(node.name, node.metadata, reference),
    );
    assert.ok(
      sameRecord(normalized),
      `Conflicting hard dependency contexts found for ${node.packageKey}`,
    );
  }

  const providers = new Map();
  for (const [node, names] of providerNames) {
    for (const name of names) {
      const list = providers.get(name) ?? [];
      list.push(node);
      providers.set(name, list);
    }
  }

  function providerFor(peer, range, node, optional) {
    const explicit = directRegistry.get(peer) ?? directArtifacts.get(peer);
    if (explicit) {
      assert.ok(
        semver.satisfies(explicit.version, range, { includePrerelease: true }) ||
          allowedPeerVersion(manifest, node, peer, explicit.version),
        `${node.name} requires peer ${peer}@${range}, but the consumer selects ${explicit.version}`,
      );
      return explicit;
    }
    const available = (providers.get(peer) ?? []).filter((provider) => provider !== node);
    if (!available.length) {
      assert.ok(optional, `${node.name} requires explicit peer ${peer}`);
      return undefined;
    }
    const candidates = available.filter(
      (provider) =>
        semver.satisfies(provider.version, range, { includePrerelease: true }) ||
        allowedPeerVersion(manifest, node, peer, provider.version),
    );
    assert.ok(
      candidates.length,
      `${node.name} requires peer ${peer}@${range}, but the selected graph only provides ${[
        ...new Set(available.map((provider) => provider.version)),
      ].join(", ")}`,
    );
    const hint = node.peerHints.get(peer);
    const hintedCandidates = hint
      ? candidates.filter((provider) => provider.version === baseVersion(hint))
      : candidates;
    // The reviewed context is only a preference. A stale hint must not erase a peer
    // when the consumer's selected graph provides exactly one compatible version.
    const preferredCandidates = hintedCandidates.length ? hintedCandidates : candidates;
    const versions = new Set(preferredCandidates.map((provider) => provider.version));
    assert.ok(
      versions.size <= 1,
      `Ambiguous peer provider ${peer}@${range} for ${node.packageKey}: ${[...versions].join(", ")}`,
    );
    return preferredCandidates[0];
  }

  function selectedPeers(node) {
    const metadata = node.kind === "registry" ? node.metadata : node.pkg;
    return Object.entries(metadata.peerDependencies ?? {}).flatMap(([peer, range]) => {
      const optional = optionalPeer(metadata, peer);
      const provider = providerFor(peer, range, node, optional);
      if (!provider) {
        assert.ok(optional, `${node.name} requires explicit peer ${peer}`);
        return [];
      }
      return [{ name: peer, provider, optional }];
    });
  }

  const peersByNode = new Map(allNodes.map((node) => [node, selectedPeers(node)]));
  const reachability = new Map();
  const reachabilityQueue = [];
  function reach(node, optional) {
    const previous = reachability.get(node);
    if (previous === "required" || (previous === "optional" && optional)) return;
    const next = previous === "required" || !optional ? "required" : "optional";
    reachability.set(node, next);
    reachabilityQueue.push([node, next === "optional"]);
  }
  for (const node of [...directRegistry.values(), ...directArtifacts.values()]) {
    reach(node, false);
  }
  while (reachabilityQueue.length) {
    const [node, optional] = reachabilityQueue.shift();
    for (const dependency of node.dependencies.values()) reach(dependency, optional);
    for (const dependency of node.optionalDependencies.values()) reach(dependency, true);
    for (const { provider, optional: optionalPeer } of peersByNode.get(node)) {
      reach(provider, optional || optionalPeer);
    }
  }
  const finalReferences = new Map();
  const resolving = new Set();
  function finalReference(node) {
    if (node.kind === "artifact") return node.localReference;
    if (finalReferences.has(node)) return finalReferences.get(node);
    assert.ok(!resolving.has(node), `Cyclic peer context at ${node.packageKey}`);
    resolving.add(node);
    const patchSuffix = node.patch ? `(patch_hash=${node.patch.hash})` : "";
    const context = peersByNode
      .get(node)
      .map(({ name, provider }) => `(${name}@${finalReference(provider)})`)
      .join("");
    const reference = `${node.version}${patchSuffix}${context}`;
    resolving.delete(node);
    finalReferences.set(node, reference);
    return reference;
  }

  function edgeReference(installName, node) {
    const reference = finalReference(node);
    return installName === node.name ? reference : `${node.name}@${reference}`;
  }

  function references(map) {
    return Object.fromEntries([...map].map(([name, node]) => [name, edgeReference(name, node)]));
  }

  const consumerPackages = {};
  const consumerSnapshots = {};
  for (const node of allNodes) {
    consumerPackages[node.packageKey] =
      node.kind === "registry" ? node.metadata : node.packageEntry;

    const dependencies = references(node.dependencies);
    const optionalDependencies = references(node.optionalDependencies);
    for (const { name, provider, optional } of peersByNode.get(node)) {
      const destination = optional ? optionalDependencies : dependencies;
      destination[name] = edgeReference(name, provider);
    }
    const snapshot = {};
    if (Object.keys(dependencies).length) snapshot.dependencies = dependencies;
    if (Object.keys(optionalDependencies).length) {
      snapshot.optionalDependencies = optionalDependencies;
    }
    if (reachability.get(node) === "optional") snapshot.optional = true;
    const transitivePeers =
      node.kind === "registry"
        ? [
            ...new Set(
              [...node.preferredReferences]
                .flatMap(
                  (reference) =>
                    normalizeSnapshot(node.name, node.metadata, reference)
                      .transitivePeerDependencies,
                )
                .filter((name) => providers.has(name)),
            ),
          ]
        : [];
    if (transitivePeers.length) snapshot.transitivePeerDependencies = transitivePeers;

    const snapshotKey =
      node.kind === "registry" ? `${node.name}@${finalReference(node)}` : node.packageKey;
    assert.ok(!consumerSnapshots[snapshotKey], `Duplicate consumer snapshot ${snapshotKey}`);
    consumerSnapshots[snapshotKey] = snapshot;
  }

  const importer = {};
  for (const kind of dependencyKinds) {
    const selected = {};
    for (const [name, version] of Object.entries(manifest[kind] ?? {})) {
      const node = directArtifacts.get(name) ?? directRegistry.get(name);
      assert.ok(node, `No selected node for ${name}`);
      selected[name] = {
        specifier: version,
        version: edgeReference(name, node),
      };
    }
    if (Object.keys(selected).length) importer[kind] = selected;
  }

  const consumerLock = {
    lockfileVersion: rootLock.lockfileVersion ?? "9.0",
    ...(rootLock.settings ? { settings: rootLock.settings } : {}),
    importers: { ".": importer },
    packages: consumerPackages,
    snapshots: consumerSnapshots,
  };
  if (manifest.pnpm?.overrides) consumerLock.overrides = manifest.pnpm.overrides;
  if (patches.size) {
    consumerLock.patchedDependencies = Object.fromEntries(
      [...patches.values()].map((patch) => [
        patch.selector,
        { hash: patch.hash, path: patch.path },
      ]),
    );
  }
  await writeFile(join(consumer, "pnpm-lock.yaml"), stringify(consumerLock));
}
