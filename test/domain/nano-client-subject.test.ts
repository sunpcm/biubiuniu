/** Nano client task cache is scoped to the account AND workspace. */
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  NANO_LEGACY_LOCAL_TASK_KEY,
  nanoClientSubjectKey,
  nanoLocalTaskKey,
} from "@/components/nano/contract";

test("client task identity separates accounts within the same organization", () => {
  assert.equal(nanoClientSubjectKey(null, null), null);
  assert.equal(nanoClientSubjectKey(undefined, "o1"), null);
  assert.equal(nanoClientSubjectKey("u1", null), nanoClientSubjectKey("u1", undefined));
  const identities = [
    nanoClientSubjectKey("u1", null),
    nanoClientSubjectKey("u1", "o1"),
    nanoClientSubjectKey("u2", "o1"),
    nanoClientSubjectKey("u1", "o2"),
  ];
  assert.equal(new Set(identities).size, identities.length);
});

test("new per-account/workspace task keys never reuse the shared legacy keys", () => {
  const team = nanoLocalTaskKey(nanoClientSubjectKey("u1", "o1")!);
  const other = nanoLocalTaskKey(nanoClientSubjectKey("u2", "o1")!);
  assert.notEqual(team, other);
  assert.ok(team.startsWith("nexty:nano:last-task-id:v3:"));
  assert.notEqual(team, "nexty:nano:last-task-id:v2:org:o1");
  assert.equal(NANO_LEGACY_LOCAL_TASK_KEY, "nexty:nano:last-task-id:v1");
});
