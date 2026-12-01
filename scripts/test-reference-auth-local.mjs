#!/usr/bin/env node

/**
 * CLI for the real reference-app Auth/organization acceptance runner.
 *
 * All external tool locations come from the environment:
 *   REFERENCE_AUTH_EVIDENCE_DIR
 *   REFERENCE_AUTH_PLAYWRIGHT_MODULE
 *   REFERENCE_AUTH_CHROMIUM_EXECUTABLE
 *   REFERENCE_AUTH_SANDBOX_EXEC (optional on macOS; required elsewhere)
 */

import { resolve } from "node:path";
import { pathToFileURL } from "node:url";

import {
  referenceAuthFailureDetails,
  runReferenceAuthAcceptance,
} from "../test/reference-auth/harness.mjs";

function usage() {
  process.stdout.write(
    [
      "Usage: node scripts/test-reference-auth-local.mjs [options]",
      "",
      "Options:",
      "  --extra-case=<module>  Load callback(s) from a local module; repeatable",
      "  --skip-core            Run only extra cases",
      "  --help                 Show this message",
      "",
      "Required environment:",
      "  REFERENCE_AUTH_EVIDENCE_DIR",
      "  REFERENCE_AUTH_PLAYWRIGHT_MODULE",
      "  REFERENCE_AUTH_CHROMIUM_EXECUTABLE",
      "",
    ].join("\n"),
  );
}

function parseArguments(argv) {
  const options = { extraCaseModules: [], skipCore: false };
  for (const argument of argv) {
    if (argument === "--help") {
      options.help = true;
    } else if (argument === "--skip-core") {
      options.skipCore = true;
    } else if (argument.startsWith("--extra-case=")) {
      const moduleName = argument.slice("--extra-case=".length).trim();
      if (!moduleName) throw new Error("--extra-case requires a module");
      options.extraCaseModules.push(moduleName);
    } else {
      throw new Error(`Unknown argument: ${argument}`);
    }
  }
  return options;
}

function localModuleUrl(moduleName) {
  if (moduleName.startsWith("/") || moduleName.startsWith(".")) {
    return pathToFileURL(resolve(process.cwd(), moduleName)).href;
  }
  return moduleName;
}

function normalizeCases(value, source) {
  if (!value) return [];
  if (typeof value === "function") return [value];
  if (Array.isArray(value)) {
    return value.flatMap((entry) => normalizeCases(entry, source));
  }
  if (typeof value === "object" && typeof value.run === "function") {
    return [{ name: value.name || source, run: value.run }];
  }
  throw new TypeError(
    `Extra-case module ${source} must export a function, callback object, or array`,
  );
}

async function loadExtraCases(moduleNames) {
  const cases = [];
  for (const moduleName of moduleNames) {
    const loaded = await import(localModuleUrl(moduleName));
    const exported = loaded.extraCases ?? loaded.cases ?? loaded.default ?? loaded.run;
    const normalized = normalizeCases(exported, moduleName);
    if (normalized.length === 0) {
      throw new TypeError(`Extra-case module ${moduleName} exported no cases`);
    }
    cases.push(...normalized);
  }
  return cases;
}

function printResults(results) {
  for (const result of results) {
    const duration = Number.isFinite(result.durationMs) ? ` (${result.durationMs}ms)` : "";
    process.stdout.write(`${result.status.toUpperCase()} ${result.name}${duration}\n`);
  }
}

async function main() {
  const options = parseArguments(process.argv.slice(2));
  if (options.help) {
    usage();
    return 0;
  }

  const extraCases = await loadExtraCases(options.extraCaseModules);
  const abortController = new AbortController();
  let interruptedBy = null;

  const interrupt = (signal) => {
    if (interruptedBy) return;
    interruptedBy = signal;
    abortController.abort();
  };
  process.once("SIGINT", () => interrupt("SIGINT"));
  process.once("SIGTERM", () => interrupt("SIGTERM"));

  try {
    const run = await runReferenceAuthAcceptance({
      extraCases,
      skipCore: options.skipCore,
      signal: abortController.signal,
      setupOptions: {
        signal: abortController.signal,
      },
    });
    printResults(run.results);
    return interruptedBy ? 128 + (interruptedBy === "SIGINT" ? 2 : 15) : 0;
  } catch (error) {
    // Raw child output, request payloads, cookies, OTPs, invitation ids, and
    // database URLs may be present in an exception chain. Keep CLI output safe.
    const details = referenceAuthFailureDetails(error, {
      phase: "run",
      caseName: "acceptance",
    });
    printResults(details.results);
    const cleanup = details.cleanupFailures
      .map((failure) => `${failure.resourceName}:${failure.errorType}`)
      .join(",");
    const processFailure = details.processFailure
      ? ` process=${details.processFailure.operation} command=${details.processFailure.command} exitCode=${details.processFailure.exitCode} exitSignal=${details.processFailure.exitSignal} kind=${details.processFailure.failureKind}`
      : "";
    process.stderr.write(
      `Reference-auth acceptance failed; phase=${details.failure.phase} case=${details.failure.caseName} errorType=${details.failure.errorType}${processFailure}${cleanup ? ` cleanup=${cleanup}` : ""}; details withheld.\n`,
    );
    return interruptedBy ? 128 + (interruptedBy === "SIGINT" ? 2 : 15) : 1;
  }
}

process.exitCode = await main();
