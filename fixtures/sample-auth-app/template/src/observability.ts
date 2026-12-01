import type { RuntimeLifecyclePhase, RuntimeObservation } from "@sunpcm/niu-runtime";

const runtimePlugins = {
  "sample-auth.database": "runtime.database",
  "sample-auth.authentication": "runtime.authentication",
} as const;

const runtimePhases: readonly RuntimeLifecyclePhase[] = [
  "validate",
  "setup",
  "start",
  "stop",
  "close",
];

const labels = [
  ...Object.values(runtimePlugins).flatMap((plugin) =>
    runtimePhases.map((phase) => `${plugin}.${phase}`),
  ),
  "startup.compatibility_check",
  "database.compatibility_check",
  "request.auth",
  "request.workspace",
  "server.start",
  "server.stop",
] as const;

type ObservationLabel = (typeof labels)[number];
type ObservationStatus = "success" | "error";
type ErrorCode =
  | "database_check_failed"
  | "auth_request_failed"
  | "workspace_request_failed"
  | "server_start_failed"
  | "server_stop_failed"
  | `http_${number}`
  | `${RuntimeLifecyclePhase}_failed`;

interface Bucket {
  count: number;
  errorCount: number;
  totalDurationMs: number;
  maxDurationMs: number;
  lastErrorCode?: ErrorCode;
}

interface ObservationState {
  readonly buckets: Map<ObservationLabel, Bucket>;
  sink?: ObservationSink;
}

export interface ObservationRecord {
  readonly schemaVersion: 1;
  readonly kind: "sample-auth.observation";
  readonly label: ObservationLabel;
  readonly count: number;
  readonly errorCount: number;
  readonly totalDurationMs: number;
  readonly maxDurationMs: number;
  readonly lastErrorCode?: ErrorCode;
}

export interface ObservationSink {
  write(record: ObservationRecord): void | PromiseLike<void>;
}

export interface ObservationSnapshot {
  readonly schemaVersion: 1;
  readonly observed: readonly Omit<ObservationRecord, "schemaVersion" | "kind">[];
}

const stateKey = Symbol.for("sample-auth.observation-state");
const allowedLabels = new Set<ObservationLabel>(labels);
const globals = globalThis as typeof globalThis & {
  [stateKey]?: ObservationState;
};

function state(): ObservationState {
  return (globals[stateKey] ??= { buckets: new Map() });
}

let stdoutTransportStream: NodeJS.WriteStream | undefined;
let stdoutTransportUnavailable = false;
let stdoutTransportBlocked = false;
const pendingStdoutLabels = new Set<ObservationLabel>();

function disableStdoutTransport(): void {
  stdoutTransportUnavailable = true;
  stdoutTransportBlocked = false;
  pendingStdoutLabels.clear();
}

function prepareStdoutTransport(stream: NodeJS.WriteStream): void {
  if (stdoutTransportStream === stream) return;
  stdoutTransportStream?.off("error", disableStdoutTransport);
  stdoutTransportStream?.off("drain", resumeStdoutTransport);
  stdoutTransportStream = stream;
  stream.on("error", disableStdoutTransport);
  stream.on("drain", resumeStdoutTransport);
}

function writeStdoutObservation(stream: NodeJS.WriteStream, label: ObservationLabel): void {
  if (stdoutTransportUnavailable) return;
  if (stdoutTransportBlocked) {
    pendingStdoutLabels.add(label);
    return;
  }
  const bucket = state().buckets.get(label);
  if (!bucket) return;
  try {
    const accepted = stream.write(`${JSON.stringify(recordFor(label, bucket))}\n`, (error) => {
      if (error) disableStdoutTransport();
    });
    if (accepted) pendingStdoutLabels.delete(label);
    else {
      stdoutTransportBlocked = true;
      pendingStdoutLabels.add(label);
    }
  } catch {
    disableStdoutTransport();
  }
}

function resumeStdoutTransport(): void {
  const stream = stdoutTransportStream;
  if (!stream || stdoutTransportUnavailable) return;
  stdoutTransportBlocked = false;
  const labelsToWrite = [...pendingStdoutLabels];
  pendingStdoutLabels.clear();
  for (const label of labelsToWrite) writeStdoutObservation(stream, label);
}

const stdoutSink: ObservationSink = {
  write(record) {
    if (stdoutTransportUnavailable) return;
    const stream = process.stdout;
    prepareStdoutTransport(stream);
    if (!stream.writable || stream.destroyed) {
      disableStdoutTransport();
      return;
    }
    writeStdoutObservation(stream, record.label);
  },
};

/**
 * Replaces the fixture's default redacted stdout sink. Returns a function that
 * restores the previous sink. A throwing sink is isolated like other observers.
 */
export function setObservationSink(sink: ObservationSink | null): () => void {
  const previous = state().sink;
  if (sink) state().sink = sink;
  else delete state().sink;
  return () => {
    if (previous) state().sink = previous;
    else delete state().sink;
  };
}

function recordFor(label: ObservationLabel, bucket: Bucket): ObservationRecord {
  return Object.freeze({
    schemaVersion: 1,
    kind: "sample-auth.observation",
    label,
    count: bucket.count,
    errorCount: bucket.errorCount,
    totalDurationMs: bucket.totalDurationMs,
    maxDurationMs: bucket.maxDurationMs,
    ...(bucket.lastErrorCode ? { lastErrorCode: bucket.lastErrorCode } : {}),
  });
}

function durationMs(startedAt: number): number {
  return Math.max(0, Date.now() - startedAt);
}

function record(
  label: ObservationLabel,
  status: ObservationStatus,
  elapsedMs: number,
  errorCode?: ErrorCode,
): void {
  try {
    if (!allowedLabels.has(label)) return;
    const bucket = state().buckets.get(label) ?? {
      count: 0,
      errorCount: 0,
      totalDurationMs: 0,
      maxDurationMs: 0,
    };
    const safeDuration = Number.isFinite(elapsedMs) ? Math.max(0, Math.round(elapsedMs)) : 0;
    bucket.count += 1;
    bucket.totalDurationMs += safeDuration;
    bucket.maxDurationMs = Math.max(bucket.maxDurationMs, safeDuration);
    if (status === "error") {
      bucket.errorCount += 1;
      if (errorCode) bucket.lastErrorCode = errorCode;
    }
    const current = state();
    current.buckets.set(label, bucket);
    try {
      const pending = (current.sink ?? stdoutSink).write(recordFor(label, bucket));
      void Promise.resolve(pending).catch(() => {});
    } catch {
      // A configured consumer cannot affect the fixture's product behavior.
    }
  } catch {
    // Fixture observation is best effort and must never affect product behavior.
  }
}

export function observeRuntime(event: RuntimeObservation): void {
  const plugin = runtimePlugins[event.plugin as keyof typeof runtimePlugins];
  if (!plugin) return;
  const label = `${plugin}.${event.phase}` as ObservationLabel;
  const errorCode = event.status === "error" ? (`${event.phase}_failed` as ErrorCode) : undefined;
  record(label, event.status, event.durationMs, errorCode);
}

export async function observeOperation<T>(
  label: ObservationLabel,
  errorCode: ErrorCode,
  work: () => T | Promise<T>,
): Promise<T> {
  const startedAt = Date.now();
  try {
    const result = await work();
    record(label, "success", durationMs(startedAt));
    return result;
  } catch (error) {
    record(label, "error", durationMs(startedAt), errorCode);
    throw error;
  }
}

export async function observeHttpRequest(
  label: "request.auth" | "request.workspace",
  errorCode: "auth_request_failed" | "workspace_request_failed",
  work: () => Response | Promise<Response>,
): Promise<Response> {
  const startedAt = Date.now();
  try {
    const response = await work();
    record(
      label,
      response.ok ? "success" : "error",
      durationMs(startedAt),
      response.ok ? undefined : (`http_${response.status}` as const),
    );
    return response;
  } catch (error) {
    record(label, "error", durationMs(startedAt), errorCode);
    throw error;
  }
}

export function observationSnapshot(): ObservationSnapshot {
  return {
    schemaVersion: 1,
    observed: labels.flatMap((label) => {
      const bucket = state().buckets.get(label);
      if (!bucket) return [];
      const record = recordFor(label, bucket);
      return [
        {
          label: record.label,
          count: record.count,
          errorCount: record.errorCount,
          totalDurationMs: record.totalDurationMs,
          maxDurationMs: record.maxDurationMs,
          ...(record.lastErrorCode ? { lastErrorCode: record.lastErrorCode } : {}),
        },
      ];
    }),
  };
}
