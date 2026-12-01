/**
 * Core browser/API cases for the real apps/web reference application.
 *
 * These cases intentionally use the application's actual login, organization,
 * invitation, member, and team Server Action surfaces. The harness supplies a
 * disposable PG16 database and an in-memory mail sink; no product test route or
 * mocked auth session is installed.
 */

import { randomUUID } from "node:crypto";
import { setTimeout as delay } from "node:timers/promises";
import { fileURLToPath, pathToFileURL } from "node:url";

const OTP_TIMEOUT_MS = 30_000;
const UI_TIMEOUT_MS = 30_000;
const INVITE_COUNT = 8;
const TEAM_SEATS = 5;
const flightClientPath = fileURLToPath(
  new URL(
    "../../node_modules/next/dist/compiled/react-server-dom-webpack/client.node.js",
    import.meta.url,
  ),
);
let flightClientPromise;

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

class TeamActionFlightDecodeError extends Error {
  constructor(code) {
    super(`Team action Flight decode failed: ${code}`);
    this.name = "TeamActionFlightDecodeError";
    this.code = code;
  }
}

function failTeamActionFlightDecode(code) {
  throw new TeamActionFlightDecodeError(code);
}

const flightTextDecoder = new TextDecoder("utf-8", { fatal: true });
const flightTextEncoder = new TextEncoder();
const flightLengthTagBytes = new Set([
  84, // T
  65, // A
  79, // O
  111, // o
  98, // b
  85, // U
  83, // S
  115, // s
  76, // L
  108, // l
  71, // G
  103, // g
  77, // M
  109, // m
  86, // V
]);
const flightAuxiliaryTagBytes = new Set([
  73, // I
  72, // H
  69, // E
  84, // T
  78, // N
  68, // D
  74, // J
  87, // W
  82, // R
  114, // r
  88, // X
  120, // x
  67, // C
]);

function flightHexValue(byte) {
  if (byte >= 48 && byte <= 57) return byte - 48;
  if (byte >= 97 && byte <= 102) return byte - 87;
  return -1;
}

function isFlightTaggedByte(byte) {
  return (
    flightLengthTagBytes.has(byte) ||
    (byte > 64 && byte < 91) ||
    byte === 35 ||
    byte === 114 ||
    byte === 120
  );
}

function flightBodyBytes(body) {
  if (typeof body === "string") return flightTextEncoder.encode(body);
  if (body instanceof Uint8Array) return body;
  failTeamActionFlightDecode("invalid-envelope");
}

function decodeFlightModelText(bytes) {
  try {
    return flightTextDecoder.decode(bytes);
  } catch {
    failTeamActionFlightDecode("invalid-model-encoding");
  }
}

function parseTeamActionFlightRows(body) {
  const bytes = flightBodyBytes(body);
  if (bytes.byteLength === 0) failTeamActionFlightDecode("invalid-envelope");
  const rows = new Map();
  const taggedIds = new Set();
  let offset = 0;

  while (offset < bytes.byteLength) {
    const idStart = offset;
    let id = 0;
    let hasIdDigit = false;
    while (offset < bytes.byteLength && bytes[offset] !== 58) {
      const value = flightHexValue(bytes[offset]);
      if (value < 0) failTeamActionFlightDecode("invalid-envelope");
      id = id * 16 + value;
      if (!Number.isSafeInteger(id)) failTeamActionFlightDecode("invalid-envelope");
      hasIdDigit = true;
      offset += 1;
    }
    if (offset >= bytes.byteLength) failTeamActionFlightDecode("truncated-envelope");
    if (offset === idStart) {
      // An empty ID is official for auxiliary rows such as :H... and :N....
    }
    offset += 1;
    if (offset >= bytes.byteLength) failTeamActionFlightDecode("truncated-envelope");

    let tag = null;
    if (isFlightTaggedByte(bytes[offset])) {
      tag = bytes[offset];
      offset += 1;
    }
    if (!hasIdDigit && !flightAuxiliaryTagBytes.has(tag)) {
      failTeamActionFlightDecode("invalid-empty-id-frame");
    }

    let payload;
    if (flightLengthTagBytes.has(tag)) {
      let length = 0;
      let hasLengthDigit = false;
      while (offset < bytes.byteLength && bytes[offset] !== 44) {
        const value = flightHexValue(bytes[offset]);
        if (value < 0) failTeamActionFlightDecode("invalid-envelope");
        length = length * 16 + value;
        if (!Number.isSafeInteger(length)) failTeamActionFlightDecode("invalid-envelope");
        hasLengthDigit = true;
        offset += 1;
      }
      if (offset >= bytes.byteLength) failTeamActionFlightDecode("truncated-envelope");
      if (!hasLengthDigit) failTeamActionFlightDecode("invalid-envelope");
      offset += 1;
      if (length > bytes.byteLength - offset) {
        failTeamActionFlightDecode("truncated-envelope");
      }
      payload = bytes.subarray(offset, offset + length);
      offset += length;
    } else {
      const end = bytes.indexOf(10, offset);
      if (end < 0) failTeamActionFlightDecode("truncated-envelope");
      payload = bytes.subarray(offset, end);
      offset = end + 1;
    }

    if (tag !== null) {
      taggedIds.add(id);
      continue;
    }
    if (rows.has(id)) {
      failTeamActionFlightDecode(id === 0 ? "duplicate-root-model" : "duplicate-model-frame");
    }
    rows.set(id, {
      bytes: payload,
      text: decodeFlightModelText(payload),
    });
  }
  return { rows, taggedIds };
}

function parseActionFlightModel(row) {
  if (
    !row?.text ||
    !["{", "[", '"', "-", "t", "f", "n"].some((prefix) => row.text.startsWith(prefix))
  ) {
    failTeamActionFlightDecode("unsupported-action-result-row");
  }
  try {
    return JSON.parse(row.text);
  } catch {
    failTeamActionFlightDecode("invalid-action-result-row");
  }
}

function collectActionFlightReferences(value, references) {
  if (typeof value === "string") {
    if (!value.startsWith("$") || value.startsWith("$$")) return;
    const reference = /^\$@([0-9a-f]+)$/.exec(value);
    if (reference) {
      const id = Number.parseInt(reference[1], 16);
      if (!Number.isSafeInteger(id)) {
        failTeamActionFlightDecode("invalid-action-result-reference");
      }
      references.add(id);
      return;
    }
    if (/^\$(?:L|h|Q|W|B|K|i)[0-9a-f]+(?::.*)?$/s.test(value) || /^\$[TZ]/.test(value)) {
      failTeamActionFlightDecode("unsupported-action-result-reference");
    }
    return;
  }
  if (Array.isArray(value)) {
    for (const entry of value) collectActionFlightReferences(entry, references);
    return;
  }
  if (value && typeof value === "object") {
    for (const entry of Object.values(value)) {
      collectActionFlightReferences(entry, references);
    }
  }
}

function isolateTeamActionResultFlight(body) {
  const { rows, taggedIds } = parseTeamActionFlightRows(body);
  const rootRow = rows.get(0);
  if (!rootRow) {
    failTeamActionFlightDecode(taggedIds.has(0) ? "unsupported-root-frame" : "missing-root-row");
  }
  const root = parseActionFlightModel(rootRow);
  if (!root || typeof root !== "object" || Array.isArray(root) || !("a" in root)) {
    failTeamActionFlightDecode("missing-action-result");
  }

  const reference = typeof root.a === "string" && /^\$@([0-9a-f]+)$/.exec(root.a);
  if (!reference) failTeamActionFlightDecode("invalid-action-result-reference");
  const targetId = Number.parseInt(reference[1], 16);
  if (!Number.isSafeInteger(targetId) || targetId === 0) {
    failTeamActionFlightDecode("invalid-action-result-reference");
  }

  const selected = new Map();
  const pending = [targetId];
  while (pending.length > 0) {
    const id = pending.pop();
    if (selected.has(id)) continue;
    const row = rows.get(id);
    if (!row) {
      failTeamActionFlightDecode(
        taggedIds.has(id) ? "unsupported-action-result-frame" : "missing-action-result-row",
      );
    }
    const model = parseActionFlightModel(row);
    selected.set(id, row);
    const references = new Set();
    collectActionFlightReferences(model, references);
    pending.push(...references);
  }

  const orderedRows = [...selected.entries()].sort(([left], [right]) => left - right);
  const pieces = [
    flightTextEncoder.encode(`0:${JSON.stringify({ a: `$@${targetId.toString(16)}` })}\n`),
  ];
  for (const [id, row] of orderedRows) {
    pieces.push(
      flightTextEncoder.encode(`${id.toString(16)}:`),
      row.bytes,
      flightTextEncoder.encode("\n"),
    );
  }
  const length = pieces.reduce((total, piece) => total + piece.byteLength, 0);
  const isolated = new Uint8Array(length);
  let writeOffset = 0;
  for (const piece of pieces) {
    isolated.set(piece, writeOffset);
    writeOffset += piece.byteLength;
  }
  return isolated;
}

function annotateCaseFailure(error, name, results) {
  const failure = {
    phase: "core",
    caseName: name,
    errorType: /^[A-Za-z_$][A-Za-z0-9_$.-]{0,80}$/.test(error?.name ?? "") ? error.name : "Error",
  };
  const target =
    error && (typeof error === "object" || typeof error === "function")
      ? error
      : new Error("Reference-auth core case failed");
  try {
    Object.defineProperty(target, "referenceAuthFailure", {
      value: failure,
      configurable: true,
    });
    Object.defineProperty(target, "coreResults", {
      value: results,
      configurable: true,
    });
  } catch {
    const wrapped = new Error("Reference-auth core case failed");
    Object.defineProperty(wrapped, "referenceAuthFailure", {
      value: failure,
      configurable: true,
    });
    Object.defineProperty(wrapped, "coreResults", {
      value: results,
      configurable: true,
    });
    return wrapped;
  }
  return target;
}

async function waitUntil(check, { timeoutMs = UI_TIMEOUT_MS, intervalMs = 100 } = {}) {
  const deadline = Date.now() + timeoutMs;
  let lastError = null;
  while (Date.now() < deadline) {
    try {
      const value = await check();
      if (value) return value;
    } catch (error) {
      lastError = error;
    }
    await delay(intervalMs);
  }
  if (lastError) throw lastError;
  throw new Error("Timed out while waiting for the reference application");
}

function uniqueEmail(label) {
  return `${label}-${randomUUID().slice(0, 12)}@reference-auth.example.invalid`;
}

function uniqueTeamName(prefix) {
  return `${prefix}-${randomUUID().slice(0, 8)}`;
}

async function loginWithOtp(
  context,
  email,
  { nextPath = "/", label = "identity", browserContext: existingContext } = {},
) {
  const browserContext = existingContext ?? (await context.newBrowserContext({ label }));
  const page = await context.openPage(browserContext);
  const before = context.inbox.sequence;

  await page.goto(`/login?next=${encodeURIComponent(nextPath)}`, {
    waitUntil: "domcontentloaded",
  });
  const emailInput = page.getByPlaceholder("name@example.com");
  await emailInput.waitFor({ state: "visible", timeout: UI_TIMEOUT_MS });
  const loginPanel = emailInput.locator(
    "xpath=ancestor::div[contains(concat(' ', normalize-space(@class), ' '), ' gap-6 ')][1]",
  );
  await emailInput.fill(email);
  await loginPanel.getByRole("button", { name: "发送验证码", exact: true }).click();

  const mail = await context.inbox.waitFor({
    to: email,
    kind: "otp",
    after: before,
    timeoutMs: OTP_TIMEOUT_MS,
  });
  assert(/^\d{6}$/.test(mail.otp ?? ""), "The OTP mail did not contain a six-digit code");
  await loginPanel.getByPlaceholder("123456").fill(mail.otp);

  await Promise.all([
    page.waitForURL((url) => url.pathname !== "/login", {
      timeout: UI_TIMEOUT_MS,
    }),
    loginPanel.getByRole("button", { name: "登录", exact: true }).click(),
  ]);
  await page.waitForLoadState("domcontentloaded");

  const user = await waitUntil(() => context.getUserByEmail(email));
  return { browserContext, page, user };
}

async function organizationByName(context, name) {
  return await waitUntil(async () => {
    const [row] = await context.sql`
      select id, name, slug
      from organization
      where name = ${name}
      limit 1
    `;
    return row ?? null;
  });
}

async function createTeamViaUi(context, page, name) {
  await page.goto("/dashboard/team?create=1", { waitUntil: "domcontentloaded" });
  const nameInput = page.getByPlaceholder("团队名称");
  await nameInput.waitFor({ state: "visible", timeout: UI_TIMEOUT_MS });
  await nameInput.fill(name);
  await Promise.all([
    page.waitForURL((url) => !url.searchParams.has("create"), {
      timeout: UI_TIMEOUT_MS,
    }),
    page.getByRole("button", { name: "创建团队", exact: true }).click(),
  ]);
  await page.getByText("暂无团队订阅", { exact: true }).waitFor({
    state: "visible",
    timeout: UI_TIMEOUT_MS,
  });
  return await organizationByName(context, name);
}

async function inviteViaUi(context, page, email) {
  const before = context.inbox.sequence;
  const input = page.getByPlaceholder("teammate@example.com");
  await input.waitFor({ state: "visible", timeout: UI_TIMEOUT_MS });
  await input.fill(email);
  await page.getByRole("button", { name: "邀请", exact: true }).click();
  const mail = await context.inbox.waitFor({
    to: email,
    kind: "invitation",
    after: before,
    timeoutMs: UI_TIMEOUT_MS,
  });

  await waitUntil(async () => {
    if ((await page.getByText(email, { exact: true }).count()) > 0) return true;
    await page.getByRole("button", { name: "刷新", exact: true }).first().click();
    await delay(250);
    return (await page.getByText(email, { exact: true }).count()) > 0;
  });
  assert(mail.invitationPath, "The invitation mail did not contain an invite path");
  return mail;
}

async function acceptInvitationViaUi(context, email, invitationPath) {
  const identity = await loginWithOtp(context, email, {
    nextPath: invitationPath,
    label: "invitee",
  });
  await identity.page.getByRole("button", { name: "接受邀请", exact: true }).waitFor({
    state: "visible",
    timeout: UI_TIMEOUT_MS,
  });
  await Promise.all([
    identity.page.waitForURL((url) => url.pathname.endsWith("/dashboard/team"), {
      timeout: UI_TIMEOUT_MS,
    }),
    identity.page.getByRole("button", { name: "接受邀请", exact: true }).click(),
  ]);
  await identity.page.getByText("成员与席位", { exact: true }).waitFor({
    state: "visible",
    timeout: UI_TIMEOUT_MS,
  });
  return identity;
}

async function memberForEmail(context, organizationId, email) {
  const [row] = await context.sql`
    select m.id, m.user_id, m.role
    from member m
    join "user" u on u.id = m.user_id
    where m.organization_id = ${organizationId}
      and lower(u.email) = ${email.toLowerCase()}
    limit 1
  `;
  return row ?? null;
}

async function waitForMemberRole(context, organizationId, email, role) {
  return await waitUntil(async () => {
    const row = await memberForEmail(context, organizationId, email);
    return row?.role === role ? row : null;
  });
}

async function changeMemberRoleViaUi(context, page, organizationId, email) {
  await page.reload({ waitUntil: "domcontentloaded" });
  const row = page.locator("li").filter({ hasText: email }).first();
  await row.waitFor({ state: "visible", timeout: UI_TIMEOUT_MS });
  await row.getByRole("combobox").click();
  await page.getByRole("option", { name: "管理员", exact: true }).click();
  return await waitForMemberRole(context, organizationId, email, "admin");
}

async function removeMemberViaUi(context, page, organizationId, email, memberId) {
  await page.reload({ waitUntil: "domcontentloaded" });
  const row = page.locator("li").filter({ hasText: email }).first();
  await row.waitFor({ state: "visible", timeout: UI_TIMEOUT_MS });
  await row.getByRole("button").last().click();
  const dialog = page.getByRole("alertdialog");
  await dialog.waitFor({ state: "visible", timeout: UI_TIMEOUT_MS });
  await dialog.getByRole("button", { name: "移除", exact: true }).click();
  await waitUntil(async () => {
    const [rowAfter] = await context.sql`
      select id from member where id = ${memberId} limit 1
    `;
    return !rowAfter;
  });
  assert(
    !(await memberForEmail(context, organizationId, email)),
    "Removed member is still present in the database",
  );
}

async function cancelPendingInvitationViaUi(context, page, email) {
  await page.reload({ waitUntil: "domcontentloaded" });
  const row = page.locator("li").filter({ hasText: email }).first();
  await row.waitFor({ state: "visible", timeout: UI_TIMEOUT_MS });
  await row.getByRole("button").last().click();
  await waitUntil(async () => {
    const [invitation] = await context.sql`
      select status from invitation
      where lower(email) = ${email.toLowerCase()}
      order by created_at desc
      limit 1
    `;
    return invitation?.status !== "pending";
  });
}

function isNextActionRequest(request) {
  return request.method() === "POST" && typeof request.headers()["next-action"] === "string";
}

async function captureTeamAction(page, organizationId, trigger, { actionId } = {}) {
  const [request] = await Promise.all([
    page.waitForRequest(
      (request) => {
        if (!isNextActionRequest(request)) return false;
        if (actionId && request.headers()["next-action"] !== actionId) return false;
        return (request.postData() ?? "").includes(organizationId);
      },
      { timeout: UI_TIMEOUT_MS },
    ),
    trigger(),
  ]);
  const response = await request.response();
  assert(response, "Captured Server Action request did not receive a response");
  return {
    request,
    response,
    body: await response.body(),
    postData: request.postData() ?? "",
    actionId: request.headers()["next-action"],
  };
}

async function captureTeamActions(
  page,
  organizationId,
  trigger,
  { minimum = 2, expectedActionIds = null } = {},
) {
  const requests = new Map();
  const responses = new Map();
  const matchesCapture = (request) => {
    if (!isNextActionRequest(request)) return false;
    if (!(request.postData() ?? "").includes(organizationId)) return false;
    const actionId = request.headers()["next-action"];
    return !expectedActionIds || expectedActionIds.includes(actionId);
  };
  const collect = (request) => {
    if (!matchesCapture(request)) return;
    requests.set(request.headers()["next-action"], request);
  };
  const collectResponse = (response) => {
    const request = response.request();
    if (!matchesCapture(request)) return;
    const actionId = request.headers()["next-action"];
    if (requests.get(actionId) !== request) return;
    responses.set(actionId, response);
  };

  page.on("request", collect);
  page.on("response", collectResponse);
  try {
    await trigger();
    await waitUntil(
      () =>
        requests.size >= minimum &&
        [...requests.entries()].every(
          ([actionId, request]) => responses.get(actionId)?.request() === request,
        ),
    );
  } finally {
    page.off("request", collect);
    page.off("response", collectResponse);
  }

  assert(requests.size >= minimum, "Captured too few Team Server Action requests");
  const actionIds = expectedActionIds ?? [...requests.keys()];
  return await Promise.all(
    actionIds.map(async (actionId) => {
      const request = requests.get(actionId);
      const response = responses.get(actionId);
      assert(request, "Captured Team Server Action request lost its action ID");
      assert(response, "Captured Server Action request did not receive a response");
      return {
        request,
        response,
        body: await response.body(),
        postData: request.postData() ?? "",
        actionId,
      };
    }),
  );
}

export async function decodeTeamActionFlightBody(body) {
  const flightBody = isolateTeamActionResultFlight(body);
  flightClientPromise ??= import(pathToFileURL(flightClientPath).href);
  const { createFromFetch } = await flightClientPromise;
  const response = new Response(flightBody, {
    status: 200,
    headers: { "content-type": "text/x-component" },
  });
  let payload;
  try {
    payload = await createFromFetch(Promise.resolve(response), {
      serverConsumerManifest: {
        moduleMap: {},
        serverModuleMap: {},
        moduleLoading: null,
      },
      temporaryReferences: new Map(),
    });
  } catch {
    failTeamActionFlightDecode("flight-client-error");
  }
  let result;
  try {
    result = await payload?.a;
  } catch {
    failTeamActionFlightDecode("flight-client-error");
  }
  assert(
    result &&
      typeof result === "object" &&
      typeof result.success === "boolean" &&
      (!("error" in result) || result.error === undefined || typeof result.error === "string"),
    "Team Server Action did not return the structured ActionResult",
  );
  return result;
}

async function decodeTeamActionResult(captured) {
  const status = captured.response.status();
  assert(status === 200, "Team Server Action did not complete with HTTP 200");
  const contentType = captured.response.headers()["content-type"] ?? "";
  assert(
    contentType.startsWith("text/x-component"),
    "Team Server Action did not return a Next RSC response",
  );
  return decodeTeamActionFlightBody(captured.body);
}

async function assertTeamActionSucceeded(captured) {
  const result = await decodeTeamActionResult(captured);
  assert(result.success === true, "The positive-control team Server Action was refused");
  return result;
}

async function assertTeamActionRefused(captured, expectedError) {
  const result = await decodeTeamActionResult(captured);
  assert(result.success === false, "The refused team Server Action unexpectedly succeeded");
  assert(
    result.error === expectedError,
    "The team Server Action returned an unexpected refusal reason",
  );
  return result;
}

async function classifyTeamActionResponse(captured, expectedError) {
  const status = captured.response.status();
  if (status !== 200) {
    return { kind: `http-status-${status}` };
  }
  const contentType = captured.response.headers()["content-type"] ?? "";
  if (!contentType.startsWith("text/x-component")) {
    return { kind: "non-rsc-response" };
  }

  let result;
  try {
    result = await decodeTeamActionResult(captured);
  } catch (error) {
    const code =
      error instanceof TeamActionFlightDecodeError ? error.code : "invalid-action-result";
    return { kind: `flight-decode-error-${code}` };
  }
  if (result.success === true) {
    return { kind: "success", result };
  }
  if (typeof result.error !== "string") {
    return { kind: "invalid-refusal", result };
  }
  if (result.error !== expectedError) {
    return { kind: "reason-mismatch", result };
  }
  return { kind: "expected-refusal", result };
}

async function replayAgainstOrganization(browserContext, captured, fromId, toId) {
  assert(
    captured.postData.includes(fromId),
    "Captured Server Action did not bind the active organization",
  );
  const body = captured.postData.replaceAll(fromId, toId);
  assert(
    body !== captured.postData,
    "Could not bind the captured action to the target organization",
  );

  const headers = { ...captured.request.headers() };
  for (const name of ["content-length", "accept-encoding", "connection", "transfer-encoding"]) {
    delete headers[name];
  }
  const response = await browserContext.request.fetch(captured.request.url(), {
    method: captured.request.method(),
    headers,
    data: body,
    failOnStatusCode: false,
    maxRedirects: 0,
  });
  return { response, body: await response.body() };
}

function sameJson(left, right) {
  return JSON.stringify(left) === JSON.stringify(right);
}

function livePendingInvitations(teamState) {
  const now = Date.now();
  return teamState.invitations.filter(
    (invitation) =>
      invitation.status === "pending" && new Date(invitation.expiresAt).getTime() > now,
  );
}

async function seedConcurrentAcceptance(context, { organizationId, inviterId, userRows }) {
  await context.sql`
    delete from invitation where organization_id = ${organizationId}
  `;
  const invitations = [];
  for (const user of userRows) {
    invitations.push(
      await context.insertInvitation({
        organizationId,
        inviterId,
        email: user.email,
      }),
    );
  }
  return invitations;
}

export async function runCoreReferenceAuthCases(context) {
  const results = [];

  async function runCase(name, run) {
    const started = Date.now();
    try {
      await run();
      results.push({ name, status: "pass", durationMs: Date.now() - started });
    } catch (error) {
      results.push({
        name,
        status: "fail",
        durationMs: Date.now() - started,
        errorType: error instanceof Error ? error.name : "Error",
      });
      throw annotateCaseFailure(error, name, results);
    }
  }

  let ownerPage;
  let ownerContext;
  let ownerUser;
  let organizationId;
  let inviteeIdentity;
  let inviteeEmail;
  let removedPage;
  let removedPageActionId;

  await runCase("unauthenticated team route redirects through the real page", async () => {
    const browserContext = await context.newBrowserContext({ label: "anonymous" });
    const page = await context.openPage(browserContext);
    await Promise.all([
      page.waitForURL((url) => url.pathname === "/login", {
        timeout: UI_TIMEOUT_MS,
      }),
      page.goto("/dashboard/team", { waitUntil: "domcontentloaded" }),
    ]);
  });

  await runCase("OTP login creates a fresh user and team workspace through the UI", async () => {
    const ownerEmail = uniqueEmail("owner");
    const login = await loginWithOtp(context, ownerEmail, {
      nextPath: "/dashboard/team?create=1",
      label: "owner",
    });
    ownerContext = login.browserContext;
    ownerPage = login.page;
    ownerUser = login.user;

    const teamName = uniqueTeamName("reference-auth");
    const organization = await createTeamViaUi(context, ownerPage, teamName);
    organizationId = organization.id;
    const membership = await memberForEmail(context, organizationId, ownerEmail);
    assert(membership?.role === "owner", "The UI-created team did not persist an owner membership");
    await ownerPage
      .getByText("邀请成员需要团队套餐。订阅后解锁多个席位与每月共享积分池。", {
        exact: true,
      })
      .waitFor({ state: "visible", timeout: UI_TIMEOUT_MS });
  });

  await runCase(
    "real UI invitation, acceptance, role change, and removal use server state",
    async () => {
      await context.createTeamSubscription({
        organizationId,
        userId: ownerUser.id,
        planId: "team-monthly",
      });
      await ownerPage.reload({ waitUntil: "domcontentloaded" });
      await ownerPage.getByPlaceholder("teammate@example.com").waitFor({
        state: "visible",
        timeout: UI_TIMEOUT_MS,
      });

      inviteeEmail = uniqueEmail("member");
      const mail = await inviteViaUi(context, ownerPage, inviteeEmail);
      inviteeIdentity = await acceptInvitationViaUi(context, inviteeEmail, mail.invitationPath);
      removedPage = inviteeIdentity.page;

      const inviteeMember = await memberForEmail(context, organizationId, inviteeEmail);
      assert(inviteeMember, "Accepted invitation did not create a member row");
      await changeMemberRoleViaUi(context, ownerPage, organizationId, inviteeEmail);
      const inviteeRefresh = await captureTeamAction(removedPage, organizationId, () =>
        removedPage.getByRole("button", { name: "刷新", exact: true }).first().click(),
      );
      await assertTeamActionSucceeded(inviteeRefresh);
      removedPageActionId = inviteeRefresh.actionId;
      assert(
        removedPageActionId,
        "Positive-control team refresh did not expose a Next-Action identifier",
      );
      await removeMemberViaUi(context, ownerPage, organizationId, inviteeEmail, inviteeMember.id);
    },
  );

  await runCase(
    "removed member keeps a session but loses team access without DB drift",
    async () => {
      const [session] = await context.sql`
      select id from session where user_id = ${inviteeIdentity.user.id} limit 1
    `;
      assert(session, "Member removal unexpectedly erased the invitee's session");
      const before = await context.queryTeamState(organizationId);
      const captured = await captureTeamAction(
        removedPage,
        organizationId,
        () => removedPage.getByRole("button", { name: "刷新", exact: true }).first().click(),
        { actionId: removedPageActionId },
      );
      await assertTeamActionRefused(captured, "Not a member of this organization.");
      const after = await context.queryTeamState(organizationId);
      assert(
        sameJson(before, after),
        "Refused removed-member action changed team members, invitations, or sessions",
      );
    },
  );

  await runCase("pending invitation cancellation is persisted through the UI", async () => {
    const canceledEmail = uniqueEmail("cancel");
    await inviteViaUi(context, ownerPage, canceledEmail);
    await cancelPendingInvitationViaUi(context, ownerPage, canceledEmail);
    const [pending] = await context.sql`
      select id from invitation
      where organization_id = ${organizationId}
        and lower(email) = ${canceledEmail.toLowerCase()}
        and status = 'pending'
      limit 1
    `;
    assert(!pending, "Canceled invitation is still pending");
  });

  await runCase(
    "invitation opened by the wrong account offers switching and changes no team state",
    async () => {
      const invitedEmail = uniqueEmail("wrong-account-invited");
      const mail = await inviteViaUi(context, ownerPage, invitedEmail);
      const wrongEmail = uniqueEmail("wrong-account-signed-in");
      const wrongIdentity = await loginWithOtp(context, wrongEmail, {
        nextPath: mail.invitationPath,
        label: "wrong-account",
      });

      await wrongIdentity.page
        .getByText("这份邀请发给了另一个邮箱。请用受邀邮箱登录后再接受。", {
          exact: true,
        })
        .waitFor({ state: "visible", timeout: UI_TIMEOUT_MS });
      await wrongIdentity.page
        .getByRole("button", { name: "退出并换账号登录", exact: true })
        .waitFor({ state: "visible", timeout: UI_TIMEOUT_MS });

      const beforeRejection = await context.queryTeamState(organizationId);
      const response = await context.apiRequest(
        wrongIdentity.browserContext,
        "/api/auth/organization/accept-invitation",
        { body: { invitationId: mail.invitationId } },
      );
      assert(
        response.status >= 400 && response.status < 500,
        "Wrong-account acceptance did not return a 4xx rejection",
      );
      assert(
        sameJson(beforeRejection, await context.queryTeamState(organizationId)),
        "Wrong-account acceptance changed team members, invitations, or sessions",
      );
      assert(
        !(await memberForEmail(context, organizationId, invitedEmail)),
        "Wrong-account acceptance created a team member",
      );
      const [retainedInvitation] = await context.sql`
        select id from invitation
        where id = ${mail.invitationId}
          and status = 'pending'
        limit 1
      `;
      assert(retainedInvitation, "Wrong-account rejection changed the pending invitation");

      await cancelPendingInvitationViaUi(context, ownerPage, invitedEmail);
    },
  );

  await runCase("canceled invitation link renders invalid and cannot create a member", async () => {
    const canceledEmail = uniqueEmail("revoked-link");
    const mail = await inviteViaUi(context, ownerPage, canceledEmail);
    await cancelPendingInvitationViaUi(context, ownerPage, canceledEmail);
    const [canceled] = await context.sql`
        select id, status from invitation
        where id = ${mail.invitationId}
        limit 1
      `;
    assert(canceled?.status !== "pending", "Invitation was not canceled before link reuse");

    const canceledIdentity = await loginWithOtp(context, canceledEmail, {
      nextPath: mail.invitationPath,
      label: "canceled-link",
    });
    await canceledIdentity.page
      .getByText("邀请无效或已过期。", { exact: true })
      .waitFor({ state: "visible", timeout: UI_TIMEOUT_MS });
    assert(
      (await canceledIdentity.page
        .getByRole("button", { name: "退出并换账号登录", exact: true })
        .count()) === 0,
      "Canceled invitation was misclassified as a wrong-account invitation",
    );

    const beforeRejection = await context.queryTeamState(organizationId);
    const response = await context.apiRequest(
      canceledIdentity.browserContext,
      "/api/auth/organization/accept-invitation",
      { body: { invitationId: mail.invitationId } },
    );
    assert(
      response.status >= 400 && response.status < 500,
      "Canceled-link acceptance did not return a 4xx rejection",
    );
    assert(
      sameJson(beforeRejection, await context.queryTeamState(organizationId)),
      "Canceled-link acceptance changed team members, invitations, or sessions",
    );
    assert(
      !(await memberForEmail(context, organizationId, canceledEmail)),
      "Canceled-link acceptance created a team member",
    );
    const [afterRejection] = await context.sql`
        select status from invitation
        where id = ${mail.invitationId}
        limit 1
      `;
    assert(
      afterRejection?.status === canceled.status,
      "Canceled-link rejection changed the invitation status",
    );
  });

  await runCase(
    "last pending seat, cancellation, and expiry stay aligned with the live team UI",
    async () => {
      await ownerPage.reload({ waitUntil: "domcontentloaded" });
      let state = await context.queryTeamState(organizationId);
      assert(
        state.members.length === 1,
        "Seat-boundary case requires the owner as the organization's only member",
      );

      const seatEmails = Array.from({ length: TEAM_SEATS - 1 }, (_, index) =>
        uniqueEmail(`last-seat-${index + 1}`),
      );
      for (const email of seatEmails) {
        await inviteViaUi(context, ownerPage, email);
      }

      await waitUntil(
        async () => (await ownerPage.getByPlaceholder("teammate@example.com").count()) === 0,
      );
      await ownerPage
        .getByText("席位已满。请升级团队套餐或先移除成员。", { exact: true })
        .waitFor({ state: "visible", timeout: UI_TIMEOUT_MS });
      state = await context.queryTeamState(organizationId);
      assert(
        state.members.length + livePendingInvitations(state).length === TEAM_SEATS,
        "Four live pending invitations did not occupy the remaining team seats",
      );

      const extra = await context.apiRequest(ownerContext, "/api/auth/organization/invite-member", {
        body: {
          email: uniqueEmail("last-seat-extra"),
          role: "member",
          organizationId,
        },
      });
      assert(extra.status === 403, "Last-seat invitation did not return the live 403 refusal");

      await cancelPendingInvitationViaUi(context, ownerPage, seatEmails[0]);
      await ownerPage.getByPlaceholder("teammate@example.com").waitFor({
        state: "visible",
        timeout: UI_TIMEOUT_MS,
      });
      state = await context.queryTeamState(organizationId);
      assert(
        state.members.length + livePendingInvitations(state).length === TEAM_SEATS - 1,
        "Canceling a pending invitation did not release its seat",
      );

      const refilledEmail = uniqueEmail("last-seat-refilled");
      await inviteViaUi(context, ownerPage, refilledEmail);
      state = await context.queryTeamState(organizationId);
      assert(
        state.members.length + livePendingInvitations(state).length === TEAM_SEATS,
        "A replacement invitation did not occupy the released seat",
      );

      const [refilled] = await context.sql`
        select id from invitation
        where organization_id = ${organizationId}
          and lower(email) = ${refilledEmail.toLowerCase()}
          and status = 'pending'
        order by created_at desc
        limit 1
      `;
      assert(refilled, "The refilled pending invitation could not be found");
      await context.sql`
        update invitation
        set expires_at = now() - interval '1 minute'
        where id = ${refilled.id}
          and status = 'pending'
      `;
      await ownerPage.reload({ waitUntil: "domcontentloaded" });
      await ownerPage.getByPlaceholder("teammate@example.com").waitFor({
        state: "visible",
        timeout: UI_TIMEOUT_MS,
      });
      assert(
        (await ownerPage.getByText(refilledEmail, { exact: true }).count()) === 0,
        "Expired pending invitation remained visible in the team UI",
      );
      state = await context.queryTeamState(organizationId);
      assert(
        livePendingInvitations(state).every((invitation) => invitation.id !== refilled.id),
        "Expired pending invitation still occupied a live seat",
      );
      assert(
        state.members.length + livePendingInvitations(state).length === TEAM_SEATS - 1,
        "Expiry did not release the pending invitation's seat",
      );

      const postExpiryEmail = uniqueEmail("post-expiry-seat");
      await inviteViaUi(context, ownerPage, postExpiryEmail);
      state = await context.queryTeamState(organizationId);
      assert(
        state.members.length + livePendingInvitations(state).length === TEAM_SEATS,
        "Post-expiry invitation did not reclaim the released seat",
      );
      await ownerPage
        .getByText("席位已满。请升级团队套餐或先移除成员。", { exact: true })
        .waitFor({ state: "visible", timeout: UI_TIMEOUT_MS });
    },
  );

  await runCase(
    "cross-organization Next-Action replay is refused without target drift",
    async () => {
      const isolatedEmail = uniqueEmail("target-owner");
      const isolated = await loginWithOtp(context, isolatedEmail, {
        nextPath: "/dashboard/team?create=1",
        label: "target-owner",
      });
      const target = await createTeamViaUi(context, isolated.page, uniqueTeamName("target-team"));
      const targetBefore = await context.queryTeamState(target.id);
      const currentBefore = await context.queryTeamState(organizationId);

      const captured = await captureTeamAction(ownerPage, organizationId, () =>
        ownerPage.getByRole("button", { name: "刷新", exact: true }).first().click(),
      );
      await assertTeamActionSucceeded(captured);
      const replay = await replayAgainstOrganization(
        ownerContext,
        captured,
        organizationId,
        target.id,
      );
      await assertTeamActionRefused(
        {
          response: replay.response,
          body: replay.body,
        },
        "Not a member of this organization.",
      );
      assert(
        sameJson(targetBefore, await context.queryTeamState(target.id)),
        "Cross-organization refusal changed the target organization",
      );
      assert(
        sameJson(currentBefore, await context.queryTeamState(organizationId)),
        "Cross-organization replay changed the caller's organization",
      );
    },
  );

  await runCase(
    "expired invitation renders invalid and is refused by the real endpoint",
    async () => {
      const expiredEmail = uniqueEmail("expired");
      const expiredIdentity = await loginWithOtp(context, expiredEmail, {
        nextPath: "/",
        label: "expired",
      });
      const expired = await context.insertInvitation({
        organizationId,
        inviterId: ownerUser.id,
        email: expiredEmail,
        status: "pending",
        expiresAt: new Date(Date.now() - 60_000),
      });

      await expiredIdentity.page.goto(`/accept-invitation/${expired.id}`, {
        waitUntil: "domcontentloaded",
      });
      await expiredIdentity.page.getByText("邀请无效或已过期。", { exact: true }).waitFor({
        state: "visible",
        timeout: UI_TIMEOUT_MS,
      });
      const response = await context.apiRequest(
        expiredIdentity.browserContext,
        "/api/auth/organization/accept-invitation",
        { body: { invitationId: expired.id } },
      );
      assert(
        response.status === 400 || response.status === 403,
        "Expired invitation acceptance did not return a rejection",
      );
      assert(
        !(await memberForEmail(context, organizationId, expiredEmail)),
        "Expired invitation created a team member",
      );
    },
  );

  await runCase(
    "concurrent invitations and acceptances converge to the live team seat cap",
    async () => {
      const concurrentOwnerEmail = uniqueEmail("concurrent-owner");
      const concurrentOwner = await loginWithOtp(context, concurrentOwnerEmail, {
        nextPath: "/dashboard/team?create=1",
        label: "concurrent-owner",
      });
      const concurrentOrganization = await createTeamViaUi(
        context,
        concurrentOwner.page,
        uniqueTeamName("concurrent-team"),
      );
      await context.createTeamSubscription({
        organizationId: concurrentOrganization.id,
        userId: concurrentOwner.user.id,
        planId: "team-monthly",
      });
      await concurrentOwner.page.reload({ waitUntil: "domcontentloaded" });

      const inviteEmails = Array.from({ length: INVITE_COUNT }, (_, index) =>
        uniqueEmail(`seat-${index + 1}`),
      );
      const inviteResponses = await Promise.all(
        inviteEmails.map((email) =>
          context.apiRequest(
            concurrentOwner.browserContext,
            "/api/auth/organization/invite-member",
            {
              body: {
                email,
                role: "member",
                organizationId: concurrentOrganization.id,
              },
            },
          ),
        ),
      );
      assert(
        inviteResponses.every((response) => response.status === 200 || response.status === 403),
        "Concurrent invitation returned an unexpected server status",
      );

      let state = await context.queryTeamState(concurrentOrganization.id);
      const pending = state.invitations.filter(
        (invitation) =>
          invitation.status === "pending" && new Date(invitation.expiresAt).getTime() > Date.now(),
      );
      assert(
        state.members.length + pending.length <= TEAM_SEATS,
        "Concurrent invitations did not converge to the team seat cap",
      );
      for (const invitation of pending) {
        const hours = (new Date(invitation.expiresAt).getTime() - Date.now()) / (60 * 60 * 1000);
        assert(
          hours > 46 && hours <= 50,
          "Invitation expiry no longer matches the live 48-hour rule",
        );
      }

      const extra = await context.apiRequest(
        concurrentOwner.browserContext,
        "/api/auth/organization/invite-member",
        {
          body: {
            email: uniqueEmail("seat-extra"),
            role: "member",
            organizationId: concurrentOrganization.id,
          },
        },
      );
      assert(extra.status === 403, "An over-cap invitation was not refused with 403");
      await concurrentOwner.page.reload({ waitUntil: "domcontentloaded" });
      await concurrentOwner.page
        .getByText("席位已满。请升级团队套餐或先移除成员。", {
          exact: true,
        })
        .waitFor({ state: "visible", timeout: UI_TIMEOUT_MS });

      const acceptUsers = [];
      for (let index = 0; index < INVITE_COUNT; index += 1) {
        const email = uniqueEmail(`accept-${index + 1}`);
        const identity = await loginWithOtp(context, email, {
          nextPath: "/",
          label: `accept-${index + 1}`,
        });
        acceptUsers.push({ email, identity });
      }
      const userRows = await Promise.all(
        acceptUsers.map(async (entry) => ({
          ...entry,
          user: await context.getUserByEmail(entry.email),
        })),
      );
      const invitations = await seedConcurrentAcceptance(context, {
        organizationId: concurrentOrganization.id,
        inviterId: concurrentOwner.user.id,
        userRows,
      });

      const acceptResponses = await Promise.all(
        invitations.map((invitation, index) =>
          context.apiRequest(
            userRows[index].identity.browserContext,
            "/api/auth/organization/accept-invitation",
            { body: { invitationId: invitation.id } },
          ),
        ),
      );
      assert(
        acceptResponses.every((response) => response.status === 200 || response.status === 403),
        "Concurrent acceptance returned an unexpected server status",
      );

      state = await context.queryTeamState(concurrentOrganization.id);
      assert(
        state.members.length <= TEAM_SEATS,
        "Concurrent acceptances exceeded the live team seat cap",
      );
      const memberUserIds = new Set(state.members.map((member) => member.userId));
      const ownerMember = state.members.find((member) => member.userId === concurrentOwner.user.id);
      assert(ownerMember?.role === "owner", "Concurrent acceptances removed the existing owner");
      assert(
        acceptResponses.some((response) => response.status === 403),
        "Concurrent over-cap acceptances were not refused",
      );
      for (let index = 0; index < invitations.length; index += 1) {
        const invitation = state.invitations.find((row) => row.id === invitations[index].id);
        assert(invitation, "Concurrent acceptance invitation disappeared");
        if (acceptResponses[index].status === 200) {
          assert(
            invitation.status === "accepted",
            "Successful concurrent acceptance did not persist accepted status",
          );
          assert(
            memberUserIds.has(userRows[index].user.id),
            "Successful concurrent acceptance has no corresponding live member",
          );
        } else {
          assert(
            acceptResponses[index].status === 403,
            "Concurrent acceptance returned an unexpected server status",
          );
          assert(
            !memberUserIds.has(userRows[index].user.id),
            "Rejected concurrent acceptance left a residual member",
          );
          assert(
            invitation.status === "pending" || invitation.status === "accepted",
            "Rejected concurrent acceptance left an unexpected invitation status",
          );
        }
      }
    },
  );

  await runCase("cached cookies cannot bypass ban or revoked-session freshness", async () => {
    assert(ownerPage && ownerContext, "Fresh-session case did not receive a valid owner page");
    const membersBefore = await context.queryTeamState(organizationId);
    const issues = [];
    let firstRefusalFailureType = null;
    const runUiPhase = async (phase, operation) => {
      try {
        return await operation();
      } catch (error) {
        const target =
          error && (typeof error === "object" || typeof error === "function")
            ? error
            : new Error("Reference-auth UI phase failed");
        const errorType = error?.name === "TimeoutError" ? "TimeoutError" : "Error";
        try {
          Object.defineProperty(target, "name", {
            value: `RevokeCore-${phase}-${errorType}`,
            configurable: true,
          });
        } catch {
          const wrapped = new Error("Reference-auth UI phase failed");
          wrapped.name = `RevokeCore-${phase}-${errorType}`;
          return Promise.reject(wrapped);
        }
        throw target;
      }
    };
    const ownerRouteIsSameOrigin = () => {
      try {
        return new URL(ownerPage.url()).origin === new URL(context.baseUrl).origin;
      } catch {
        return false;
      }
    };
    const firstVisibleLocator = async (locator) => {
      const count = await locator.count();
      for (let index = 0; index < count; index += 1) {
        const candidate = locator.nth(index);
        if (await candidate.isVisible().catch(() => false)) return candidate;
      }
      return null;
    };
    const loginTargetVisible = async () => {
      if (!ownerRouteIsSameOrigin()) return false;
      const emailInput = ownerPage.getByPlaceholder("name@example.com").first();
      if (!(await emailInput.isVisible().catch(() => false))) return false;
      const loginPanel = emailInput.locator(
        "xpath=ancestor::div[contains(concat(' ', normalize-space(@class), ' '), ' gap-6 ')][1]",
      );
      return await loginPanel
        .getByRole("button", { name: "发送验证码", exact: true })
        .isVisible()
        .catch(() => false);
    };
    const publicHomeVisible = async () => {
      if (!ownerRouteIsSameOrigin()) return false;
      const url = new URL(ownerPage.url());
      if (url.pathname !== "/") return false;
      if (
        !(await ownerPage
          .getByRole("banner")
          .first()
          .isVisible()
          .catch(() => false)) ||
        !(await ownerPage
          .locator("main")
          .first()
          .isVisible()
          .catch(() => false)) ||
        !(await ownerPage
          .getByRole("img", { name: "BiuBiuNiu", exact: true })
          .first()
          .isVisible()
          .catch(() => false)) ||
        !(await ownerPage
          .getByText("小熏同学和他朋友们的酷炫工具合集", { exact: true })
          .first()
          .isVisible()
          .catch(() => false))
      ) {
        return false;
      }
      for (const teamViewText of ["共享积分池", "成员与席位", "团队动态"]) {
        if (
          await ownerPage
            .getByText(teamViewText, { exact: true })
            .first()
            .isVisible()
            .catch(() => false)
        ) {
          return false;
        }
      }
      return true;
    };
    const detectPostRevokeUiState = async () => {
      if (!ownerRouteIsSameOrigin()) return "other";
      if (await loginTargetVisible()) return "login-ready";
      if (
        await ownerPage
          .getByRole("button", { name: "重试", exact: true })
          .first()
          .isVisible()
          .catch(() => false)
      ) {
        return "team-error-retry";
      }
      if (
        await ownerPage
          .getByText("选择团队", { exact: true })
          .first()
          .isVisible()
          .catch(() => false)
      ) {
        const createAnother = ownerPage.getByRole("button", {
          name: "创建新团队",
          exact: true,
        });
        if (await createAnother.isVisible().catch(() => false)) {
          return "personal-onboarding";
        }
      }
      if (
        await ownerPage
          .getByText("成员与席位", { exact: true })
          .first()
          .isVisible()
          .catch(() => false)
      ) {
        return "team-view";
      }
      if (await publicHomeVisible()) return "public-home";
      return "other";
    };
    const waitForPostRevokeUiState = async () => {
      const deadline = Date.now() + UI_TIMEOUT_MS;
      let lastState = "other";
      while (Date.now() < deadline) {
        lastState = await detectPostRevokeUiState();
        if (
          lastState === "login-ready" ||
          lastState === "team-error-retry" ||
          lastState === "personal-onboarding" ||
          lastState === "public-home"
        ) {
          return lastState;
        }
        await delay(250);
      }
      return lastState;
    };

    const validRefreshes = await runUiPhase("positive-refresh", () =>
      captureTeamActions(ownerPage, organizationId, () =>
        ownerPage.getByRole("button", { name: "刷新", exact: true }).first().click(),
      ),
    );
    const validResults = [];
    for (const captured of validRefreshes) {
      validResults.push({
        captured,
        result: await decodeTeamActionResult(captured),
      });
    }
    assert(
      validResults.every(({ result }) => result.success === true),
      "A positive-control team Server Action was refused",
    );
    const overviewControl = validResults.find(({ result }) => result.data?.seats);
    const historyControl = validResults.find(({ result }) => Array.isArray(result.data?.items));
    assert(
      overviewControl && historyControl,
      "Positive-control refresh did not exercise both team overview and credit history",
    );
    const overviewActionId = overviewControl.captured.actionId;
    const historyActionId = historyControl.captured.actionId;
    const knownActionIds = [overviewActionId, historyActionId];
    assert(new Set(knownActionIds).size === 2, "Team controls did not resolve to two actions");
    const actionLabel = (captured) =>
      captured.actionId === overviewActionId
        ? "team overview"
        : captured.actionId === historyActionId
          ? "credit history"
          : "unknown team action";
    const recordRefusalOutcomes = async (captures, operation, failurePrefix) => {
      let allExpectedRefusals = true;
      for (const captured of captures) {
        const outcome = await classifyTeamActionResponse(captured, "User not authenticated.");
        const label = actionLabel(captured);
        if (outcome.kind !== "expected-refusal") {
          const actionName =
            captured.actionId === overviewActionId
              ? "Overview"
              : captured.actionId === historyActionId
                ? "History"
                : "Unknown";
          firstRefusalFailureType ??= `${failurePrefix}${actionName}-${outcome.kind}`;
        }
        if (outcome.kind === "success") {
          issues.push(`${operation} still loaded ${label}`);
        } else if (outcome.kind === "reason-mismatch") {
          issues.push(`${operation} returned an unexpected refusal reason for ${label}`);
        } else if (outcome.kind !== "expected-refusal") {
          issues.push(`${operation} produced ${outcome.kind} for ${label}`);
        }
        if (outcome.kind !== "expected-refusal") allExpectedRefusals = false;
      }
      return allExpectedRefusals;
    };
    assert(
      sameJson(membersBefore, await context.queryTeamState(organizationId)),
      "Successful pre-ban team refresh changed team data",
    );

    await context.sql`
      update "user"
      set banned = true, ban_expires = null, updated_at = now()
      where id = ${ownerUser.id}
    `;
    const [retainedAfterBan] = await context.sql`
      select s.id as session_id, m.id as member_id
      from session s
      join member m on m.user_id = s.user_id
      where s.user_id = ${ownerUser.id}
        and m.organization_id = ${organizationId}
      limit 1
    `;
    assert(
      retainedAfterBan?.session_id && retainedAfterBan?.member_id,
      "Ban test did not retain both the session and member rows",
    );
    const bannedActions = await runUiPhase("ban-refresh", () =>
      captureTeamActions(
        ownerPage,
        organizationId,
        () => ownerPage.getByRole("button", { name: "刷新", exact: true }).first().click(),
        { minimum: 2, expectedActionIds: knownActionIds },
      ),
    );
    const bannedRefused = await recordRefusalOutcomes(
      bannedActions,
      "banned user with retained session/member rows",
      "Ban",
    );
    if (bannedRefused) {
      await runUiPhase("ban-error-ui", () =>
        ownerPage.getByText("加载数据失败，请重试。", { exact: true }).first().waitFor({
          state: "visible",
          timeout: UI_TIMEOUT_MS,
        }),
      );
    }
    const membersAfterBannedAction = await context.queryTeamState(organizationId);
    assert(
      sameJson(membersBefore, membersAfterBannedAction),
      "Banned-user team read changed team data",
    );

    await context.sql`
      update "user"
      set banned = false, ban_expires = null, updated_at = now()
      where id = ${ownerUser.id}
    `;
    const unbanRefreshActions = await runUiPhase("unban-recovery", () =>
      captureTeamActions(
        ownerPage,
        organizationId,
        () => ownerPage.reload({ waitUntil: "domcontentloaded" }),
        { minimum: 2, expectedActionIds: knownActionIds },
      ),
    );
    const unbanOutcomes = await Promise.all(
      unbanRefreshActions.map(async (captured) => ({
        captured,
        outcome: await classifyTeamActionResponse(captured, "User not authenticated."),
      })),
    );
    assert(
      unbanOutcomes.every(({ outcome }) => outcome.kind === "success"),
      "Post-unban refresh did not complete both known team actions successfully",
    );
    const unbanOverview = unbanOutcomes.find(
      ({ captured }) => captured.actionId === overviewActionId,
    );
    const unbanHistory = unbanOutcomes.find(
      ({ captured }) => captured.actionId === historyActionId,
    );
    assert(
      unbanOverview?.outcome.result.data?.seats &&
        Array.isArray(unbanHistory?.outcome.result.data?.items),
      "Post-unban success controls did not contain overview and history payloads",
    );
    await runUiPhase("unban-view", () =>
      ownerPage.getByRole("button", { name: "刷新", exact: true }).first().waitFor({
        state: "visible",
        timeout: UI_TIMEOUT_MS,
      }),
    );

    await context.sql`
      delete from session where user_id = ${ownerUser.id}
    `;
    const [revocationState] = await context.sql`
      select count(*)::int as session_count
      from session
      where user_id = ${ownerUser.id}
    `;
    const [retainedAfterRevocation] = await context.sql`
      select m.id as member_id
      from member m
      where m.user_id = ${ownerUser.id}
        and m.organization_id = ${organizationId}
      limit 1
    `;
    assert(
      Number(revocationState?.session_count) === 0,
      "Revoked-session test did not remove every session row",
    );
    assert(
      retainedAfterRevocation?.member_id,
      "Revoked-session test unexpectedly removed the retained member row",
    );
    const beforeRevoked = await context.queryTeamState(organizationId);
    const revokedActions = await runUiPhase("revoke-actions", () =>
      captureTeamActions(
        ownerPage,
        organizationId,
        () => ownerPage.getByRole("button", { name: "刷新", exact: true }).first().click(),
        { minimum: 2, expectedActionIds: knownActionIds },
      ),
    );
    await recordRefusalOutcomes(
      revokedActions,
      "revoked session with a retained signed cookie",
      "Revoke",
    );
    const afterRevoked = await context.queryTeamState(organizationId);
    assert(
      sameJson(beforeRevoked, afterRevoked),
      "Revoked-session team reads changed members, invitations, or sessions",
    );
    const postRevokeUiState = await runUiPhase("post-revoke-ui", waitForPostRevokeUiState);

    if (postRevokeUiState === "team-error-retry") {
      const retryActions = await runUiPhase("retry-refusal", () =>
        captureTeamActions(
          ownerPage,
          organizationId,
          () => ownerPage.getByRole("button", { name: "重试", exact: true }).first().click(),
          { minimum: 1, expectedActionIds: [overviewActionId] },
        ),
      );
      await recordRefusalOutcomes(
        retryActions,
        "retry after session revocation",
        "RetryAfterRevocation",
      );
      assert(
        sameJson(beforeRevoked, await context.queryTeamState(organizationId)),
        "Revoked-session retry changed members, invitations, or sessions",
      );
    } else if (
      postRevokeUiState === "login-ready" ||
      postRevokeUiState === "personal-onboarding" ||
      postRevokeUiState === "public-home"
    ) {
      if (postRevokeUiState === "personal-onboarding") {
        for (const teamViewText of ["共享积分池", "成员与席位", "团队动态"]) {
          assert(
            !(await ownerPage
              .getByText(teamViewText, { exact: true })
              .first()
              .isVisible()
              .catch(() => false)),
            `Personal onboarding still exposed the ${teamViewText} team view`,
          );
        }
        assert(
          sameJson(beforeRevoked, await context.queryTeamState(organizationId)),
          "Personal onboarding after session revocation changed team data",
        );
        await runUiPhase("sign-out", async () => {
          const userMenuTrigger = ownerPage
            .locator("button")
            .filter({ hasText: ownerUser.email })
            .first();
          await userMenuTrigger.click();
          await Promise.all([
            ownerPage.waitForURL((url) => url.pathname.endsWith("/login"), {
              timeout: UI_TIMEOUT_MS,
            }),
            ownerPage.getByRole("menuitem", { name: "退出", exact: true }).click(),
          ]);
        });
      } else if (postRevokeUiState === "public-home") {
        assert(await publicHomeVisible(), "Public-home recovery did not find the real home page");
        assert(
          sameJson(beforeRevoked, await context.queryTeamState(organizationId)),
          "Public-home recovery after session revocation changed team data",
        );
        const header = ownerPage.getByRole("banner").first();
        const avatarTrigger = await firstVisibleLocator(
          header.locator('button:has([data-slot="avatar"])'),
        );
        let loginEntry = await firstVisibleLocator(
          header.getByRole("button", { name: "登录", exact: true }),
        );
        assert(
          avatarTrigger || loginEntry,
          "Public-home header exposed neither the user menu nor the login entry",
        );
        if (avatarTrigger) {
          await runUiPhase("header-sign-out", async () => {
            await avatarTrigger.click();
            await ownerPage.getByRole("menuitem", { name: "退出", exact: true }).click();
            await waitUntil(async () =>
              Boolean(
                await firstVisibleLocator(
                  header.getByRole("button", { name: "登录", exact: true }),
                ),
              ),
            );
          });
          loginEntry = await firstVisibleLocator(
            header.getByRole("button", { name: "登录", exact: true }),
          );
          assert(loginEntry, "Public-home header sign-out did not reveal the login entry");
        }
      }
      const relogin = await runUiPhase("login-recovery", async () => {
        await ownerPage.close();
        return await loginWithOtp(context, ownerUser.email, {
          nextPath: "/dashboard/team",
          label: "owner-relogin",
          browserContext: ownerContext,
        });
      });
      ownerPage = relogin.page;
      assert(ownerRouteIsSameOrigin(), "Fresh UI login left the reference application origin");
      await runUiPhase("personal-workspace", () =>
        ownerPage.getByText("选择团队", { exact: true }).waitFor({
          state: "visible",
          timeout: UI_TIMEOUT_MS,
        }),
      );
      const [personalSession] = await context.sql`
        select active_organization_id
        from session
        where user_id = ${ownerUser.id}
        order by created_at desc
        limit 1
      `;
      assert(
        personalSession?.active_organization_id == null,
        "Fresh UI login did not start in the personal workspace",
      );
      const [organization] = await context.sql`
        select name from organization where id = ${organizationId} limit 1
      `;
      assert(organization?.name, "The original team was not available to the fresh session");
      await runUiPhase("organization-recovery", async () => {
        await ownerPage.getByRole("button", { name: organization.name, exact: true }).click();
        await ownerPage.getByText("成员与席位", { exact: true }).waitFor({
          state: "visible",
          timeout: UI_TIMEOUT_MS,
        });
      });
      const [selectedSession] = await context.sql`
        select active_organization_id
        from session
        where user_id = ${ownerUser.id}
        order by created_at desc
        limit 1
      `;
      assert(
        selectedSession?.active_organization_id === organizationId,
        "The workspace selector did not persist the original team through the real UI",
      );
      const recoveredActions = await runUiPhase("recovered-refresh", () =>
        captureTeamActions(
          ownerPage,
          organizationId,
          () => ownerPage.getByRole("button", { name: "刷新", exact: true }).first().click(),
          { minimum: 2, expectedActionIds: knownActionIds },
        ),
      );
      const recoveredOutcomes = await Promise.all(
        recoveredActions.map((captured) => classifyTeamActionResponse(captured, "unused")),
      );
      assert(
        recoveredOutcomes.every((outcome) => outcome.kind === "success"),
        "Fresh UI login and explicit team selection did not restore team reads",
      );
    } else {
      const error = new Error("The revoked-session page did not reach a supported UI state");
      error.name = `RevokeCore-post-revoke-${postRevokeUiState}`;
      throw error;
    }

    if (issues.length > 0) {
      const error = new Error(issues.join("; "));
      if (firstRefusalFailureType) error.name = firstRefusalFailureType;
      throw error;
    }
  });

  return results;
}
