import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { parse } from "yaml";

import { authPeerDependencyRules } from "../../fixtures/sample-auth-app/scripts/peer-selectors.mjs";

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), "../..");

test("sample Auth verifier derives its exact parent-peer exception from selected versions", async () => {
  const verifier = await readFile(
    join(repoRoot, "fixtures", "sample-auth-app", "scripts", "verify.mjs"),
    "utf8",
  );
  assert.match(verifier, /allowedVersions: authPeerDependencyRules\(dependencies\)/);

  const lock = parse(await readFile(join(repoRoot, "pnpm-lock.yaml"), "utf8"));
  const version = (name) => {
    for (const importer of Object.values(lock.importers))
      for (const kind of ["dependencies", "devDependencies"]) {
        const reference = importer[kind]?.[name]?.version;
        if (typeof reference === "string" && /^\d/.test(reference))
          return reference.split("(")[0];
      }
    throw new Error(`Missing peer pin ${name}`);
  };
  const dependencies = {
    "better-auth": version("better-auth"),
    "drizzle-orm": version("drizzle-orm"),
  };
  const rules = authPeerDependencyRules(dependencies);
  assert.equal(Object.keys(rules).length, 1);
  assert.deepEqual(
    rules,
    {
      [`better-auth@${dependencies["better-auth"]}>drizzle-orm`]:
        dependencies["drizzle-orm"],
    },
  );
  assert.throws(
    () =>
      authPeerDependencyRules({
        "better-auth": "1.4.7@1.4.7",
        "drizzle-orm": "0.44.7",
      }),
    /better-auth must be one exact selected version/,
  );
});
