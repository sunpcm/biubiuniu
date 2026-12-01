/**
 * OPS-04: normal reference-app task history consumption in an isolated PG16
 * reference-auth context. Run via the existing CLI with:
 *   --skip-core --extra-case=./test/reference-auth/team-resource-read-cases.mjs
 *
 * Use actual OTP sessions, ordinary workspace/role operations and terminal
 * synthetic rows. The linked usage ledger identifies the original actor;
 * organization ownership and the actor are distinct. Never generate images,
 * call payment/storage providers, or request a detail/result not present in
 * the caller's freshly validated list.
 */
import { Buffer } from "node:buffer";
import { randomUUID } from "node:crypto";
import { URL, URLSearchParams } from "node:url";
import { crc32, deflateSync } from "node:zlib";

import { createUserFixture } from "./admin-auth-cases.mjs";

const TASKS = "/api/nano/tasks";
const PRODUCT_ID = "BiuBiuNiu";
const FEATURE = "nano-image";
const PAGE_TIMEOUT = 30_000;
// A valid 1x1 RGB PNG, distinct for each synthetic task.
function pngChunk(type, bytes) {
  const payload = Buffer.concat([Buffer.from(type, "ascii"), bytes]);
  const length = Buffer.alloc(4);
  const checksum = Buffer.alloc(4);
  length.writeUInt32BE(bytes.length);
  checksum.writeUInt32BE(crc32(payload));
  return Buffer.concat([length, payload, checksum]);
}

function tinyPng(taskId) {
  const header = Buffer.alloc(13);
  header.writeUInt32BE(1, 0);
  header.writeUInt32BE(1, 4);
  header[8] = 8;
  header[9] = 2;
  const scanline = Buffer.concat([Buffer.from([0]), Buffer.from(taskId.slice(0, 6), "hex")]);
  return Buffer.concat([
    Buffer.from("89504e470d0a1a0a", "hex"),
    pngChunk("IHDR", header),
    pngChunk("IDAT", deflateSync(scanline)),
    pngChunk("IEND", Buffer.alloc(0)),
  ]).toString("base64");
}

function check(condition, stage) {
  if (!condition) {
    // Only static stage labels reach diagnostics, never response bodies/IDs.
    const error = new Error(stage);
    error.name = `TeamResourceRead_${stage}`;
    throw error;
  }
}

async function expectSiteRole(context, actor, role) {
  const response = await context.apiRequest(actor.browserContext, "/api/auth/get-session", {
    method: "GET",
  });
  check(
    response.status === 200 &&
      response.json?.user?.id === actor.user.id &&
      response.json.user.role === role,
    "site_role",
  );
}

async function createTeam(context, owner) {
  const slug = `ops04-${randomUUID()}`;
  const response = await context.apiRequest(owner.browserContext, "/api/auth/organization/create", {
    body: { name: slug, slug },
  });
  check(response.status === 200 && typeof response.json?.id === "string", "create_team");
  const id = response.json.id;
  const state = await context.queryTeamState(id);
  check(
    state.members.some((row) => row.userId === owner.user.id && row.role === "owner"),
    "owner_membership",
  );
  return id;
}

async function addMember(context, organizationId, userId, role) {
  const [member] = await context.sql`
    insert into member (organization_id, user_id, role)
    values (${organizationId}, ${userId}, ${role})
    returning id
  `;
  check(member?.id, "fixture_member");
  return member.id;
}

async function selectWorkspace(context, actor, organizationId) {
  const response = await context.apiRequest(
    actor.browserContext,
    "/api/auth/organization/set-active",
    { body: { organizationId } },
  );
  check(response.status === 200, "select_workspace");
  const [row] = await context.sql`
    select active_organization_id
    from session
    where user_id = ${actor.user.id}
    order by updated_at desc, created_at desc
    limit 1
  `;
  check(row?.active_organization_id === organizationId, "selected_workspace");
}

async function changeRole(context, owner, organizationId, memberId, role) {
  const response = await context.apiRequest(
    owner.browserContext,
    "/api/auth/organization/update-member-role",
    { body: { organizationId, memberId, role } },
  );
  check(response.status === 200, "change_role");
  const state = await context.queryTeamState(organizationId);
  check(
    state.members.some((row) => row.id === memberId && row.role === role),
    "changed_role",
  );
}

/** A completed task with the same owner/actor relationship as normal admission. */
async function seedTask(context, { organizationId = null, actorId, noUsage = false, time }) {
  const taskId = randomUUID();
  const text = `synthetic OPS-04 result ${taskId}`;
  const result = { images: [{ mimeType: "image/png", dataBase64: tinyPng(taskId) }], text };
  // Keep the six-digit ISO string intact. A direct timestamptz parameter can
  // select postgres-js's Date serializer (millisecond precision); bind as
  // text first and let PostgreSQL parse the original six-digit value.
  const createdAt =
    typeof time === "string" ? time : new Date(time).toISOString().replace("Z", "000Z");
  const subjectKey = organizationId ? `org:${organizationId}` : `user:${actorId}`;

  let spendTxId = null;
  if (!noUsage) {
    const [usage] = await context.sql`
      insert into credit_transactions (
        user_id, organization_id, type, amount, subscription_delta, purchased_delta,
        subscription_credits_after, purchased_credits_after, note, created_at
      ) values (
        ${actorId}, ${organizationId}, 'usage', -1, 0, -1, 0, 0,
        ${`nano:${FEATURE}`}, ${createdAt}::text::timestamptz
      )
      returning id
    `;
    spendTxId = usage.id;
  }

  const [inserted] = await context.sql`
    insert into nano_tasks (
      id, product_id, subject_key, feature, request_key, content_summary,
      status, cost, user_id, organization_id, spend_tx_id, result_ref, result_summary,
      created_at, updated_at
    ) values (
      ${taskId}, ${PRODUCT_ID}, ${subjectKey}, ${FEATURE}, ${randomUUID()}, 'synthetic history',
      'succeeded', 1, ${organizationId ? null : actorId}, ${organizationId}, ${spendTxId},
      ${JSON.stringify(result)}, '1 image(s)', ${createdAt}::text::timestamptz, ${createdAt}::text::timestamptz
    )
    returning to_char(created_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') as created_at_iso
  `;
  check(inserted?.created_at_iso === createdAt, "fixture_timestamp_precision");
  return { taskId, time: createdAt, result, actorId };
}

function sorted(rows) {
  return [...rows].sort((a, b) => b.time.localeCompare(a.time) || b.taskId.localeCompare(a.taskId));
}

/** Exact page membership, order, page count and terminal cursor. */
async function readHistory(context, actor, expected, pageSize, stage) {
  const ordered = sorted(expected);
  const pageCount = Math.max(1, Math.ceil(ordered.length / pageSize));
  let cursor = null;
  const seen = new Set();
  const visible = [];
  for (let page = 0; page < pageCount; page += 1) {
    const query = new URLSearchParams({ pageSize: String(pageSize) });
    if (cursor !== null) query.set("nextCursor", cursor);
    const response = await context.apiRequest(actor.browserContext, `${TASKS}?${query}`, {
      method: "GET",
    });
    check(response.status === 200 && response.json?.success === true, `${stage}_list`);
    const data = response.json.data;
    const slice = ordered.slice(page * pageSize, (page + 1) * pageSize);
    check(Array.isArray(data?.tasks) && data.tasks.length === slice.length, `${stage}_page_size`);
    check(
      data.tasks.every(
        (task, index) => task.taskId === slice[index].taskId && task.status === "succeeded",
      ),
      `${stage}_visible_order`,
    );
    visible.push(...data.tasks);
    if (page + 1 < pageCount) {
      check(
        typeof data.nextCursor === "string" &&
          data.nextCursor.length > 0 &&
          !seen.has(data.nextCursor),
        `${stage}_next_cursor`,
      );
      seen.add(data.nextCursor);
    } else {
      check(data.nextCursor === null, `${stage}_terminal_cursor`);
    }
    cursor = data.nextCursor;
  }
  check(visible.length === expected.length, `${stage}_total`);
  return visible;
}

/** Open only rows from this actor's validated history response. */
async function readVisibleResults(context, actor, visible, expected, stage) {
  const byId = new Map(expected.map((task) => [task.taskId, task]));
  for (const item of visible) {
    const fixture = byId.get(item.taskId);
    check(fixture, `${stage}_listed_fixture`);
    const path = `${TASKS}/${encodeURIComponent(item.taskId)}`;
    const detail = await context.apiRequest(actor.browserContext, path, { method: "GET" });
    const data = detail.json?.data;
    check(
      detail.status === 200 &&
        detail.json?.success === true &&
        data?.taskId === item.taskId &&
        data.status === "succeeded" &&
        data.cost === 1 &&
        data.result?.text === fixture.result.text &&
        data.result.images?.length === 1,
      `${stage}_detail`,
    );
    const image = data.result.images[0];
    const expectedImage = fixture.result.images[0].dataBase64;
    check(
      image.kind === "inline" &&
        image.mimeType === "image/png" &&
        image.dataBase64 === expectedImage,
      `${stage}_inline_image`,
    );
    // The documented same-origin image read API for the listed result.
    const response = await actor.browserContext.request.get(
      new URL(`${path}/result/0`, context.baseUrl).href,
      { failOnStatusCode: false, maxRedirects: 0 },
    );
    try {
      check(response.status() === 200, `${stage}_image_status`);
      check(
        response.headers()["content-type"]?.split(";")[0] === "image/png",
        `${stage}_image_mime`,
      );
      const cacheDirectives = (response.headers()["cache-control"] ?? "")
        .split(",")
        .map((directive) => directive.trim().toLowerCase());
      check(
        cacheDirectives.includes("private") && cacheDirectives.includes("no-store"),
        `${stage}_image_cache_control`,
      );
      check(
        (await response.body()).equals(Buffer.from(expectedImage, "base64")),
        `${stage}_image_bytes`,
      );
    } finally {
      await response.dispose();
    }
  }
}

async function expectWorkspace(context, actor, expected, pageSize, stage) {
  const visible = await readHistory(context, actor, expected, pageSize, stage);
  await readVisibleResults(context, actor, visible, expected, stage);
}

// The page renders history even when new Nano generation is disabled.
// Observe requests only as a consequence of real navigation/button clicks.
function waitForPageRead(context, page, pathname) {
  const origin = new URL(context.baseUrl).origin;
  return page.waitForResponse(
    (response) => {
      const url = new URL(response.url());
      return (
        url.origin === origin && url.pathname === pathname && response.request().method() === "GET"
      );
    },
    { timeout: PAGE_TIMEOUT },
  );
}

function nanoCards(page) {
  const cards = page.locator('[data-slot="card"]');
  return {
    history: cards.filter({ has: page.getByText(/^(任务历史|Task history)$/) }),
    result: cards.filter({ has: page.getByText(/^(任务结果|Task result)$/) }),
  };
}

async function expectHistoryRows(history, expected, stage) {
  for (const fixture of expected) {
    await history.getByRole("button", { name: fixture.taskId, exact: true }).waitFor({
      state: "visible",
      timeout: PAGE_TIMEOUT,
    });
  }
  check((await history.getByRole("listitem").count()) === expected.length, stage);
}

async function openPromotedHistoryResult(context, actor, expected, fixture) {
  const { page } = actor;
  const [historyResponse] = await Promise.all([
    waitForPageRead(context, page, TASKS),
    page.goto("/nano", { waitUntil: "domcontentloaded" }),
  ]);
  check(historyResponse.ok(), "promoted_page_history");
  const { history, result } = nanoCards(page);
  await expectHistoryRows(history, expected, "promoted_page_history_rows");

  const row = history.getByRole("listitem").filter({
    has: page.getByRole("button", { name: fixture.taskId, exact: true }),
  });
  // The task is selected from its visible completed-history row, not by
  // navigating to an independently constructed resource request.
  await row.getByText(/^(已完成|Succeeded)$/).waitFor({
    state: "visible",
    timeout: PAGE_TIMEOUT,
  });
  const [detailResponse] = await Promise.all([
    waitForPageRead(context, page, `${TASKS}/${fixture.taskId}`),
    row.getByRole("button", { name: /^(查看|Open)$/ }).click(),
  ]);
  check(detailResponse.ok(), "promoted_page_detail");
  await result.getByText(fixture.result.text, { exact: true }).waitFor({
    state: "visible",
    timeout: PAGE_TIMEOUT,
  });
}

async function refreshDemotedHistory(context, actor, expected, previous) {
  const { page } = actor;
  const { history, result } = nanoCards(page);
  const [historyResponse] = await Promise.all([
    waitForPageRead(context, page, TASKS),
    history.getByRole("button", { name: /^(刷新|Refresh)$/ }).click(),
  ]);
  check(historyResponse.ok(), "demoted_page_history");
  await expectHistoryRows(history, expected, "demoted_page_history_rows");
  // The current page reports that the previously selected result is no
  // longer available. Wait for this user-visible completion, not merely the
  // transient empty panel while the ordinary refresh is still pending.
  await page
    .getByRole("alert")
    .filter({
      hasText:
        /没有找到该任务。|没有访问该任务的权限。|The task was not found\.|You do not have access to this task\./,
    })
    .waitFor({ state: "visible", timeout: PAGE_TIMEOUT });
  await result
    .getByText(/^(选择或创建一个任务后显示结果。|Select a task or create one to see its result\.)$/)
    .waitFor({ state: "visible", timeout: PAGE_TIMEOUT });
  await result.getByText(previous.result.text, { exact: true }).waitFor({
    state: "hidden",
    timeout: PAGE_TIMEOUT,
  });
  await history.getByRole("button", { name: previous.taskId, exact: true }).waitFor({
    state: "hidden",
    timeout: PAGE_TIMEOUT,
  });
}

async function run(context) {
  // Site role and team role are intentionally independent. Site admin
  // remains a normal member of this team; site user can be a team admin.
  const owner = await createUserFixture(context, {
    label: "ops04-owner",
    role: "user",
    displayName: "OPS-04 Team Owner",
  });
  const admin = await createUserFixture(context, {
    label: "ops04-team-admin",
    role: "user",
    displayName: "OPS-04 Team Admin",
  });
  const member = await createUserFixture(context, {
    label: "ops04-team-member",
    role: "admin",
    displayName: "OPS-04 Team Member",
  });
  await expectSiteRole(context, owner, "user");
  await expectSiteRole(context, admin, "user");
  await expectSiteRole(context, member, "admin");
  const team = await createTeam(context, owner);
  const otherTeam = await createTeam(context, owner);
  await addMember(context, team, admin.user.id, "admin");
  const memberId = await addMember(context, team, member.user.id, "member");

  // Deliberately interleave authors, including hidden rows older than the last
  // visible member row. Two of the member's records share one millisecond
  // but differ within it, across a page boundary. A third author's row
  // shares the later timestamp. Keep the ISO microseconds in the seed SQL.
  const base = Math.floor((Date.now() - 60_000) / 1_000) * 1_000;
  const fractionalSecond = new Date(base + 5_000).toISOString().slice(0, 19);
  const earlier = `${fractionalSecond}.123200Z`;
  const later = `${fractionalSecond}.123800Z`;
  const authors = [
    owner.user.id,
    member.user.id,
    admin.user.id,
    member.user.id,
    owner.user.id,
    member.user.id,
    admin.user.id,
    member.user.id,
    owner.user.id,
    member.user.id,
    admin.user.id,
  ];
  const teamRows = [];
  for (const [index, actorId] of authors.entries()) {
    teamRows.push(
      await seedTask(context, {
        organizationId: team,
        actorId,
        time: index === 5 ? earlier : index === 6 || index === 7 ? later : base + index * 1_000,
      }),
    );
  }

  // Known team ownership, unknown author: visible to team management only,
  // never attributed to an ordinary member. Cover both absent usage and
  // retained usage whose actor is no longer known.
  for (const noUsage of [true, false]) {
    teamRows.push(
      await seedTask(context, {
        organizationId: team,
        actorId: null,
        noUsage,
        time: base + (noUsage ? 2_500 : 12_000),
      }),
    );
  }

  const otherRows = [
    await seedTask(context, {
      organizationId: otherTeam,
      actorId: owner.user.id,
      time: base + 13_000,
    }),
  ];
  const personal = new Map();
  for (const actor of [owner, admin, member]) {
    personal.set(actor.user.id, [
      await seedTask(context, {
        actorId: actor.user.id,
        time: base + 14_000,
      }),
    ]);
  }
  const ownTeamRows = teamRows.filter((task) => task.actorId === member.user.id);
  check(ownTeamRows.length === 5, "member_fixture_count");

  for (const actor of [owner, admin, member]) {
    await selectWorkspace(context, actor, team);
  }
  await expectWorkspace(context, member, ownTeamRows, 2, "member_team");
  await readHistory(context, member, ownTeamRows, 5, "member_exact_page");
  await expectWorkspace(context, owner, teamRows, 4, "owner_team");
  await expectWorkspace(context, admin, teamRows, 4, "admin_team");

  // No sign-out, session replacement, or role spoofing. After the owner's
  // ordinary role action, the existing member session reloads its own history.
  await changeRole(context, owner, team, memberId, "admin");
  await expectSiteRole(context, member, "admin");
  await expectWorkspace(context, member, teamRows, 2, "promoted_admin");
  const previouslyVisible = teamRows.find((task) => task.actorId === owner.user.id);
  check(previouslyVisible, "promoted_page_fixture");
  await openPromotedHistoryResult(context, member, teamRows, previouslyVisible);
  await changeRole(context, owner, team, memberId, "member");
  await expectSiteRole(context, member, "admin");
  await refreshDemotedHistory(context, member, ownTeamRows, previouslyVisible);
  await expectWorkspace(context, member, ownTeamRows, 2, "demoted_member");

  await selectWorkspace(context, owner, otherTeam);
  await expectWorkspace(context, owner, otherRows, 2, "owner_other_team");
  for (const [actor, label] of [
    [owner, "owner"],
    [admin, "admin"],
    [member, "member"],
  ]) {
    await selectWorkspace(context, actor, null);
    await expectWorkspace(context, actor, personal.get(actor.user.id), 2, `${label}_personal`);
  }
  await selectWorkspace(context, member, team);
  await expectWorkspace(context, member, ownTeamRows, 2, "member_team_return");
}

export const extraCases = [{ name: "OPS-04 team resource reads", run }];
