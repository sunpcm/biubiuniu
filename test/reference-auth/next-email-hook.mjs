/**
 * Next-process network guard for the reference-app acceptance runner.
 *
 * The real Resend SDK reads RESEND_BASE_URL at module load. The runner points
 * it at an in-memory loopback mail sink and preloads this module into Next so
 * every other HTTP(S) outbound request is refused before it reaches the host.
 * OTPs and invitation links stay in memory; this file never writes them.
 */

import http from "node:http";
import https from "node:https";

const loopbackHosts = new Set(["127.0.0.1", "localhost", "[::1]"]);

function requestUrl(input, options) {
  if (input instanceof URL) return input;
  if (typeof input === "string") return new URL(input);
  if (input && typeof input === "object" && "href" in input) {
    return new URL(String(input.href));
  }
  const protocol = options?.protocol ?? input?.protocol ?? "http:";
  const hostname = options?.hostname ?? input?.hostname ?? options?.host ?? input?.host;
  const port = options?.port ?? input?.port;
  if (!hostname) throw new Error("Outbound request has no hostname");
  return new URL(`${protocol}//${hostname}${port ? `:${port}` : ""}`);
}

function assertLoopback(input, options) {
  const url = requestUrl(input, options);
  if (url.protocol !== "http:" || !loopbackHosts.has(url.hostname)) {
    throw new Error("Reference-auth acceptance blocked an external outbound request");
  }
  return url;
}

const originalFetch = globalThis.fetch;
globalThis.fetch = async (input, init) => {
  const url = requestUrl(input);
  if (url.protocol === "http:" && loopbackHosts.has(url.hostname)) {
    return originalFetch(input, init);
  }
  throw new Error("Reference-auth acceptance blocked an external fetch");
};

const originalHttpRequest = http.request;
const originalHttpGet = http.get;
http.request = function guardedHttpRequest(input, options, callback) {
  assertLoopback(input, options);
  return originalHttpRequest.call(this, input, options, callback);
};
http.get = function guardedHttpGet(input, options, callback) {
  assertLoopback(input, options);
  return originalHttpGet.call(this, input, options, callback);
};

https.request = () => {
  throw new Error("Reference-auth acceptance blocked an external HTTPS request");
};
https.get = () => {
  throw new Error("Reference-auth acceptance blocked an external HTTPS request");
};
