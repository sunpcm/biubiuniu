import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import ts from "typescript";

// Check platform declarations themselves with skipLibCheck:false. Upstream diagnostics
// are retained separately, never fixed with ambient stubs or source path aliases.
const config = ts.readConfigFile("tsconfig.json", ts.sys.readFile);
assert.equal(config.error, undefined);
const parsed = ts.parseJsonConfigFileContent(config.config, ts.sys, process.cwd());
assert.equal(parsed.errors.length, 0);
const program = ts.createProgram(parsed.fileNames, {
  ...parsed.options,
  incremental: false,
  skipLibCheck: false,
});
const all = ts.getPreEmitDiagnostics(program);
const isPlatform = (file) => /node_modules\/(?:\.pnpm\/@sunpcm\+niu-|@sunpcm\/niu-)/.test(file);
const own = all.filter(
  (item) =>
    !item.file || !item.file.fileName.includes("/node_modules/") || isPlatform(item.file.fileName),
);
const format = (items) =>
  ts.formatDiagnostics(items, {
    getCurrentDirectory: ts.sys.getCurrentDirectory,
    getCanonicalFileName: (name) => name,
    getNewLine: () => "\n",
  });
const platformFiles = program.getSourceFiles().filter((item) => isPlatform(item.fileName));
assert.ok(platformFiles.length > 10, "Published platform declarations must actually be checked");
for (const file of platformFiles)
  assert.doesNotMatch(file.text, /["']@sunpcm\/niu-(?:commerce|feature-nano)(?:\/[^"']*)?["']/);
writeFileSync("public-types-diagnostics.log", format(all));

// Keep exactOptionalPropertyTypes scoped to the PG declaration contract. The
// Auth fixture's full dependency graph remains under its original strict scope.
const pgProgram = ts.createProgram([join(process.cwd(), "src/drizzle-contracts.ts")], {
  ...parsed.options,
  exactOptionalPropertyTypes: true,
  incremental: false,
  skipLibCheck: false,
});
const pgDiagnostics = ts.getPreEmitDiagnostics(pgProgram);
writeFileSync("pg-contract-diagnostics.log", format(pgDiagnostics));
console.log(
  JSON.stringify({
    skipLibCheck: false,
    platformFiles: platformFiles.length,
    platformAndConsumerErrors: own.length,
    upstreamErrors: all.length - own.length,
    pgContractErrors: pgDiagnostics.length,
    fullDependencyStrictPassed: all.length === 0,
  }),
);
assert.equal(own.length, 0, format(own));
assert.equal(all.length, 0, format(all));
assert.equal(pgDiagnostics.length, 0, format(pgDiagnostics));
