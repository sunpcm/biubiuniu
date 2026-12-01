/**
 * [INPUT]: Accepts unknown errors or Better Auth client result errors.
 * [OUTPUT]: Exports status-based auth UI failure classification helpers.
 * [POS]: Shared, browser-independent recovery policy for auth/organization UI.
 *        It never reads or returns provider messages, so callers only render
 *        localized copy. Status 401 means the global session is no longer
 *        usable; 403 remains an organization/permission failure.
 * [PROTOCOL]: Keep this pure and frontend-safe; do not import server auth.
 */

export type AuthUiFailureKind =
  | "session_expired"
  | "forbidden"
  | "rate_limited"
  | "rejected"
  | "transient"
  | "unknown";

export interface AuthUiFailure {
  kind: AuthUiFailureKind;
  status: number | null;
  retryable: boolean;
  requiresReauthentication: boolean;
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && (typeof value === "object" || typeof value === "function")
    ? (value as Record<string, unknown>)
    : null;
}

function readStatus(value: unknown, depth = 0): number | null {
  const record = asRecord(value);
  if (!record || depth > 2) return null;

  for (const candidate of [
    record.status,
    record.statusCode,
    asRecord(record.response)?.status,
    asRecord(record.response)?.statusCode,
  ]) {
    if (typeof candidate === "number" && Number.isInteger(candidate)) {
      return candidate;
    }
  }

  for (const nested of [record.cause, record.response]) {
    const candidate = readStatus(nested, depth + 1);
    if (candidate !== null) return candidate;
  }

  return null;
}

export function classifyAuthUiFailure(error: unknown): AuthUiFailure {
  const status = readStatus(error);

  if (status === 401) {
    return {
      kind: "session_expired",
      status,
      retryable: false,
      requiresReauthentication: true,
    };
  }

  if (status === 403) {
    return {
      kind: "forbidden",
      status,
      retryable: false,
      requiresReauthentication: false,
    };
  }

  if (status === 429) {
    return {
      kind: "rate_limited",
      status,
      retryable: true,
      requiresReauthentication: false,
    };
  }

  if (status === 408 || (status !== null && status >= 500)) {
    return {
      kind: "transient",
      status,
      retryable: true,
      requiresReauthentication: false,
    };
  }

  if (status !== null && status >= 400 && status < 500) {
    return {
      kind: "rejected",
      status,
      retryable: false,
      requiresReauthentication: false,
    };
  }

  const name = asRecord(error)?.name;
  const isAbortOrTimeout =
    name === "AbortError" || name === "TimeoutError" || name === "DOMException";

  return {
    kind: isAbortOrTimeout ? "transient" : "unknown",
    status,
    retryable: true,
    requiresReauthentication: false,
  };
}
