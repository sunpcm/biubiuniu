/**
 * Organization-management acceptance for the real reference application.
 *
 * Execution paths by concern:
 * - Browser UI: OTP login and creation of isolated synthetic organizations
 *   through the existing team onboarding page.
 * - Public Better Auth HTTP API: set-active, rename, and delete. The reference
 *   application exposes no product page for renaming or deleting an
 *   organization, so those operations have no browser UI path to exercise.
 * - Isolated PG fixtures: one second member on a subscribed organization, an
 *   active team subscription, an expired subscription representing retained
 *   billing history, and a separate ledger-only history row.
 *
 * The case covers the owner's allowed rename/delete paths, both deletion
 * blockers, member persistence/removal, and an independent control
 * organization. It deliberately does not duplicate invitation acceptance or
 * self-leave flows from the existing core and UI-01 suites.
 *
 * The installed Better Auth delete route clears activeOrganizationId before
 * calling the product's beforeDeleteOrganization hook. A refused deletion is
 * therefore tagged as either still selected or returned to the personal
 * workspace, then explicitly restored through the public set-active endpoint.
 * Those observations are diagnostic side effects, not a new failure contract.
 */

import { randomUUID } from "node:crypto";
import { setTimeout as delay } from "node:timers/promises";

const UI_TIMEOUT_MS = 30_000;
const OTP_TIMEOUT_MS = 30_000;

function assert(condition, message) {
  if (!condition) {
    const error = new Error(message);
    error.name = "OrgManagementAssertion";
    throw error;
  }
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
  const error = new Error("Timed out while waiting for the reference application");
  error.name = "TimeoutError";
  throw error;
}

function uniqueEmail(label) {
  return `${label}-${randomUUID().slice(0, 12)}@reference-auth.example.invalid`;
}

function uniqueTeamName(label) {
  return `orgmgmt-${label}-${randomUUID().slice(0, 8)}`;
}

async function loginWithOtp(context, email, { label, nextPath = "/dashboard/settings" }) {
  const browserContext = await context.newBrowserContext({ label });
  const page = await context.openPage(browserContext);
  const before = context.inbox.sequence;

  await page.goto(`/login?next=${encodeURIComponent(nextPath)}`, {
    waitUntil: "domcontentloaded",
  });
  const emailInput = page.getByLabel("邮箱地址", { exact: true });
  await emailInput.waitFor({ state: "visible", timeout: UI_TIMEOUT_MS });
  const loginForm = emailInput.locator("xpath=ancestor::form[1]");
  await emailInput.fill(email);
  await loginForm.getByRole("button", { name: "发送验证码", exact: true }).click();

  const mail = await context.inbox.waitFor({
    to: email,
    kind: "otp",
    after: before,
    timeoutMs: OTP_TIMEOUT_MS,
  });
  assert(/^\d{6}$/.test(mail.otp ?? ""), "The OTP mail did not contain a six-digit code");

  await loginForm.getByLabel("验证码").fill(mail.otp);
  await Promise.all([
    page.waitForURL((url) => url.pathname !== "/login", {
      timeout: UI_TIMEOUT_MS,
    }),
    loginForm.getByRole("button", { name: "登录", exact: true }).click(),
  ]);
  await page.waitForLoadState("domcontentloaded");

  const user = await waitUntil(() => context.getUserByEmail(email));
  return { browserContext, page, user };
}

async function listOrganizations(context, browserContext) {
  const response = await context.apiRequest(browserContext, "/api/auth/organization/list", {
    method: "GET",
  });
  assert(response.status === 200, "Organization list did not complete successfully");
  const organizations = response.json?.organizations ?? response.json?.data ?? response.json;
  assert(Array.isArray(organizations), "Organization list response has an unexpected shape");
  return organizations;
}

async function organizationByName(context, browserContext, name) {
  return await waitUntil(async () => {
    const organizations = await listOrganizations(context, browserContext);
    return organizations.find((organization) => organization.name === name) ?? null;
  });
}

async function createOrganizationViaUi(context, browserContext, page, name) {
  await page.goto("/dashboard/team?create=1", {
    waitUntil: "domcontentloaded",
  });
  const input = page.getByLabel("团队名称");
  await input.waitFor({ state: "visible", timeout: UI_TIMEOUT_MS });
  await input.fill(name);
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
  return await organizationByName(context, browserContext, name);
}

async function organizationRow(context, organizationId) {
  const [row] = await context.sql`
    select id, name, slug
    from organization
    where id = ${organizationId}
    limit 1
  `;
  return row ?? null;
}

async function memberRows(context, organizationId) {
  return await context.sql`
    select user_id, role
    from member
    where organization_id = ${organizationId}
    order by user_id
  `;
}

async function addSyntheticMember(context, { organizationId, userId }) {
  const [row] = await context.sql`
    insert into member (organization_id, user_id, role)
    values (${organizationId}, ${userId}, 'member')
    returning organization_id, user_id, role
  `;
  return row;
}

async function activeOrganizationForUser(context, userId) {
  const [row] = await context.sql`
    select active_organization_id
    from session
    where user_id = ${userId}
    order by updated_at desc, created_at desc
    limit 1
  `;
  return row?.active_organization_id ?? null;
}

async function setActive(context, actor, organizationId) {
  const response = await context.apiRequest(
    actor.browserContext,
    "/api/auth/organization/set-active",
    {
      body: { organizationId },
    },
  );
  assert(response.status === 200, "Setting the active organization did not succeed");
  await waitUntil(
    async () => (await activeOrganizationForUser(context, actor.user.id)) === organizationId,
  );
}

async function expireSubscription(context, { organizationId, userId }) {
  const now = new Date();
  const [row] = await context.sql`
    insert into subscriptions (
      user_id,
      organization_id,
      plan_id,
      provider,
      provider_subscription_id,
      status,
      interval,
      current_period_start,
      current_period_end
    ) values (
      ${userId},
      ${organizationId},
      'team-monthly',
      'stripe',
      ${`sub_synthetic_${randomUUID()}`},
      'expired',
      'month',
      ${new Date(now.getTime() - 60 * 24 * 60 * 60 * 1000)},
      ${new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000)}
    )
    returning id, status
  `;
  return row;
}

async function addLedgerOnlyHistory(context, { organizationId, userId }) {
  const [row] = await context.sql`
    insert into credit_transactions (
      user_id,
      organization_id,
      type,
      amount,
      subscription_delta,
      purchased_delta,
      subscription_credits_after,
      purchased_credits_after,
      note
    ) values (
      ${userId},
      ${organizationId},
      'purchase',
      1,
      0,
      1,
      0,
      1,
      'synthetic-organization-deletion-history'
    )
    returning id
  `;
  return row;
}

function apiMessage(response) {
  return JSON.stringify(response.json ?? response.text ?? "");
}

async function subscriptionRows(context, organizationId) {
  return await context.sql`
    select id, organization_id, status
    from subscriptions
    where organization_id = ${organizationId}
    order by id
  `;
}

async function ledgerRows(context, organizationId) {
  return await context.sql`
    select id, organization_id, note
    from credit_transactions
    where organization_id = ${organizationId}
    order by id
  `;
}

async function recordBlockedDeletionSelection(
  context,
  { label, ownerUserId, targetOrganizationId, controlOrganizationId },
) {
  const activeOrganizationId = await activeOrganizationForUser(context, ownerUserId);
  const tag =
    activeOrganizationId === targetOrganizationId
      ? "blocked-target-still-selected"
      : activeOrganizationId === null
        ? "blocked-target-returned-personal"
        : null;

  assert(
    tag !== null,
    "A blocked organization deletion selected a third organization instead of the target or personal",
  );
  assert(
    activeOrganizationId !== controlOrganizationId,
    "A blocked organization deletion selected the independent control organization",
  );
  globalThis.console.info(`[ORG-MGMT] ${label}=${tag}`);
  return tag;
}

async function runTracked(operation) {
  let stage = "bootstrap";
  try {
    return await operation((nextStage) => {
      stage = nextStage;
    });
  } catch (cause) {
    if (cause?.orgManagementStageFailure === true) throw cause;
    const error = new Error(`org-management ${stage} failed`);
    error.name = `OrgManagement-${stage}-${cause?.name ?? "Error"}`;
    error.cause = cause;
    Object.defineProperty(error, "orgManagementStageFailure", {
      value: true,
    });
    throw error;
  }
}

const organizationManagement = {
  name: "ORG-MGMT browser creation plus public API rename and delete guards",
  run: (context) =>
    runTracked(async (markStage) => {
      markStage("login");
      const owner = await loginWithOtp(context, uniqueEmail("org-management-owner"), {
        label: "org-management-owner",
      });

      markStage("synthetic-member");
      const secondMember = await loginWithOtp(context, uniqueEmail("org-management-member"), {
        label: "org-management-member",
      });

      markStage("create-organizations");
      const renameTargetName = uniqueTeamName("rename");
      const controlName = uniqueTeamName("control");
      const historyName = uniqueTeamName("history");
      const ledgerOnlyName = uniqueTeamName("ledger-only");
      const liveName = uniqueTeamName("live");

      const renameTarget = await createOrganizationViaUi(
        context,
        owner.browserContext,
        owner.page,
        renameTargetName,
      );
      const control = await createOrganizationViaUi(
        context,
        owner.browserContext,
        owner.page,
        controlName,
      );

      markStage("rename");
      const renamedName = uniqueTeamName("renamed");
      const renameResponse = await context.apiRequest(
        owner.browserContext,
        "/api/auth/organization/update",
        {
          body: {
            organizationId: renameTarget.id,
            data: { name: renamedName },
          },
        },
      );
      assert(renameResponse.status === 200, "Owner organization rename was not allowed");
      assert(
        renameResponse.json?.name === renamedName,
        "Rename response did not contain the persisted organization name",
      );

      const renamedRow = await organizationRow(context, renameTarget.id);
      const controlBefore = await organizationRow(context, control.id);
      const renamedMembers = await memberRows(context, renameTarget.id);
      assert(renamedRow?.name === renamedName, "Renamed organization name did not persist");
      assert(controlBefore?.name === controlName, "Control organization name drifted on rename");
      assert(
        renamedMembers.length === 1 &&
          renamedMembers[0].user_id === owner.user.id &&
          renamedMembers[0].role === "owner",
        "An organization without a subscription did not retain exactly its owner membership",
      );
      assert(
        (await listOrganizations(context, owner.browserContext)).some(
          (organization) =>
            organization.id === renameTarget.id && organization.name === renamedName,
        ),
        "Organization list did not expose the persisted rename",
      );

      markStage("clean-delete");
      const cleanMembersBeforeDelete = await memberRows(context, renameTarget.id);
      assert(
        cleanMembersBeforeDelete.length === 1 &&
          cleanMembersBeforeDelete[0].user_id === owner.user.id,
        "The clean organization was not owner-only before deletion",
      );
      await setActive(context, owner, renameTarget.id);
      const cleanDeleteResponse = await context.apiRequest(
        owner.browserContext,
        "/api/auth/organization/delete",
        {
          body: { organizationId: renameTarget.id },
        },
      );
      assert(cleanDeleteResponse.status === 200, "Owner could not delete a clean organization");
      assert(
        (await organizationRow(context, renameTarget.id)) === null,
        "Clean organization deletion did not remove the organization row",
      );
      assert(
        (await memberRows(context, renameTarget.id)).length === 0,
        "Clean organization deletion left synthetic member rows behind",
      );
      assert(
        (await activeOrganizationForUser(context, owner.user.id)) === null,
        "Deleting the active clean organization did not clear active organization state",
      );
      assert(
        (await organizationRow(context, control.id))?.name === controlName,
        "Clean deletion changed the independent control organization",
      );

      markStage("subscription-fixtures");
      const history = await createOrganizationViaUi(
        context,
        owner.browserContext,
        owner.page,
        historyName,
      );
      const ledgerOnly = await createOrganizationViaUi(
        context,
        owner.browserContext,
        owner.page,
        ledgerOnlyName,
      );
      const live = await createOrganizationViaUi(
        context,
        owner.browserContext,
        owner.page,
        liveName,
      );
      const expiredSubscription = await expireSubscription(context, {
        organizationId: history.id,
        userId: owner.user.id,
      });
      const ledgerOnlyHistory = await addLedgerOnlyHistory(context, {
        organizationId: ledgerOnly.id,
        userId: owner.user.id,
      });
      const liveSubscription = await context.createTeamSubscription({
        organizationId: live.id,
        userId: owner.user.id,
      });
      await addSyntheticMember(context, {
        organizationId: live.id,
        userId: secondMember.user.id,
      });

      markStage("subscribed-multi-member-rename");
      const liveRenamedName = uniqueTeamName("live-renamed");
      const liveRenameResponse = await context.apiRequest(
        owner.browserContext,
        "/api/auth/organization/update",
        {
          body: {
            organizationId: live.id,
            data: { name: liveRenamedName },
          },
        },
      );
      assert(
        liveRenameResponse.status === 200,
        "Owner could not rename an organization with a live subscription",
      );
      assert(
        liveRenameResponse.json?.name === liveRenamedName,
        "Subscribed organization rename response did not contain the new name",
      );
      const liveRenamedRow = await organizationRow(context, live.id);
      const liveRenamedMembers = await memberRows(context, live.id);
      assert(
        liveRenamedRow?.name === liveRenamedName,
        "Subscribed organization rename did not persist",
      );
      assert(
        liveRenamedMembers.some(
          (member) => member.user_id === owner.user.id && member.role === "owner",
        ) &&
          liveRenamedMembers.some(
            (member) => member.user_id === secondMember.user.id && member.role === "member",
          ),
        "Subscribed organization rename did not preserve both synthetic members",
      );
      assert(
        (await listOrganizations(context, owner.browserContext)).some(
          (organization) => organization.id === live.id && organization.name === liveRenamedName,
        ),
        "Organization list did not expose the subscribed organization rename",
      );

      const blockedSelectionTags = [];

      markStage("expired-subscription-history-block");
      await setActive(context, owner, history.id);
      const historyDeleteResponse = await context.apiRequest(
        owner.browserContext,
        "/api/auth/organization/delete",
        {
          body: { organizationId: history.id },
        },
      );
      assert(
        historyDeleteResponse.status === 403 &&
          /billing history/i.test(apiMessage(historyDeleteResponse)),
        "Expired-subscription history was not refused as billing history",
      );
      const historyRowAfterRefusal = await organizationRow(context, history.id);
      const historyMembersAfterRefusal = await memberRows(context, history.id);
      const historySubscriptionsAfterRefusal = await subscriptionRows(context, history.id);
      assert(
        historyRowAfterRefusal?.name === historyName,
        "Expired-subscription refusal removed the organization row",
      );
      assert(
        historyMembersAfterRefusal.some(
          (member) => member.user_id === owner.user.id && member.role === "owner",
        ),
        "Expired-subscription refusal removed the owner membership",
      );
      assert(
        historySubscriptionsAfterRefusal.length === 1 &&
          historySubscriptionsAfterRefusal[0].id === expiredSubscription.id &&
          historySubscriptionsAfterRefusal[0].status === "expired",
        "Expired-subscription refusal changed retained subscription history",
      );
      assert(
        (await organizationRow(context, control.id))?.name === controlName,
        "Expired-subscription refusal changed the control organization",
      );
      blockedSelectionTags.push(
        await recordBlockedDeletionSelection(context, {
          label: "expired-subscription",
          ownerUserId: owner.user.id,
          targetOrganizationId: history.id,
          controlOrganizationId: control.id,
        }),
      );
      await setActive(context, owner, history.id);

      markStage("ledger-only-history-block");
      await setActive(context, owner, ledgerOnly.id);
      const ledgerOnlyDeleteResponse = await context.apiRequest(
        owner.browserContext,
        "/api/auth/organization/delete",
        {
          body: { organizationId: ledgerOnly.id },
        },
      );
      assert(
        ledgerOnlyDeleteResponse.status === 403 &&
          /billing history/i.test(apiMessage(ledgerOnlyDeleteResponse)),
        "Ledger-only history was not refused as billing history",
      );
      const ledgerOnlyRowAfterRefusal = await organizationRow(context, ledgerOnly.id);
      const ledgerOnlyMembersAfterRefusal = await memberRows(context, ledgerOnly.id);
      const ledgerOnlySubscriptionsAfterRefusal = await subscriptionRows(context, ledgerOnly.id);
      const ledgerRowsAfterRefusal = await ledgerRows(context, ledgerOnly.id);
      assert(
        ledgerOnlyRowAfterRefusal?.name === ledgerOnlyName,
        "Ledger-only refusal removed the organization row",
      );
      assert(
        ledgerOnlyMembersAfterRefusal.some(
          (member) => member.user_id === owner.user.id && member.role === "owner",
        ),
        "Ledger-only refusal removed the owner membership",
      );
      assert(
        ledgerOnlySubscriptionsAfterRefusal.length === 0,
        "The ledger-only blocker fixture unexpectedly gained a subscription",
      );
      assert(
        ledgerRowsAfterRefusal.length === 1 &&
          ledgerRowsAfterRefusal[0].id === ledgerOnlyHistory.id,
        "Ledger-only refusal removed retained credit history",
      );
      assert(
        (await organizationRow(context, control.id))?.name === controlName,
        "Ledger-only refusal changed the control organization",
      );
      blockedSelectionTags.push(
        await recordBlockedDeletionSelection(context, {
          label: "ledger-only",
          ownerUserId: owner.user.id,
          targetOrganizationId: ledgerOnly.id,
          controlOrganizationId: control.id,
        }),
      );
      await setActive(context, owner, ledgerOnly.id);

      markStage("active-subscription-block");
      await setActive(context, owner, live.id);
      const liveDeleteResponse = await context.apiRequest(
        owner.browserContext,
        "/api/auth/organization/delete",
        {
          body: { organizationId: live.id },
        },
      );
      assert(
        liveDeleteResponse.status === 403 &&
          /active subscription/i.test(apiMessage(liveDeleteResponse)),
        "A live team subscription was not refused as an active subscription",
      );
      const liveRowAfterRefusal = await organizationRow(context, live.id);
      const liveMembersAfterRefusal = await memberRows(context, live.id);
      const liveSubscriptionsAfterRefusal = await subscriptionRows(context, live.id);
      assert(
        liveRowAfterRefusal?.name === liveRenamedName,
        "Live-subscription refusal removed the organization row",
      );
      assert(
        liveMembersAfterRefusal.some(
          (member) => member.user_id === owner.user.id && member.role === "owner",
        ) &&
          liveMembersAfterRefusal.some(
            (member) => member.user_id === secondMember.user.id && member.role === "member",
          ),
        "Live-subscription refusal changed the organization memberships",
      );
      assert(
        liveSubscriptionsAfterRefusal.length === 1 &&
          liveSubscriptionsAfterRefusal[0].id === liveSubscription.id &&
          liveSubscriptionsAfterRefusal[0].status === "active",
        "Live-subscription refusal changed the active subscription",
      );
      assert(
        (await organizationRow(context, control.id))?.name === controlName,
        "Live-subscription refusal changed the control organization",
      );
      blockedSelectionTags.push(
        await recordBlockedDeletionSelection(context, {
          label: "active-subscription",
          ownerUserId: owner.user.id,
          targetOrganizationId: live.id,
          controlOrganizationId: control.id,
        }),
      );
      await setActive(context, owner, live.id);

      markStage("persistence");
      assert(
        blockedSelectionTags.length === 3 &&
          blockedSelectionTags.every((tag) =>
            ["blocked-target-still-selected", "blocked-target-returned-personal"].includes(tag),
          ),
        "Blocked deletion selection tags were not recorded for all three blockers",
      );
      assert(
        (await organizationRow(context, history.id))?.name === historyName &&
          (await organizationRow(context, ledgerOnly.id))?.name === ledgerOnlyName &&
          (await organizationRow(context, live.id))?.name === liveRenamedName &&
          (await organizationRow(context, control.id))?.name === controlName,
        "A blocked deletion changed an organization row",
      );
      const controlMembers = await memberRows(context, control.id);
      assert(
        controlMembers.length === 1 &&
          controlMembers[0].user_id === owner.user.id &&
          controlMembers[0].role === "owner",
        "A blocked deletion changed the independent control organization membership",
      );
      assert(
        (await activeOrganizationForUser(context, owner.user.id)) === live.id,
        "Public set-active did not restore the subscribed target after refusal",
      );

      markStage("browser-health");
      assert(
        owner.page.__referenceAuthErrors.length === 0 &&
          secondMember.page.__referenceAuthErrors.length === 0,
        "Organization-management case emitted browser page errors",
      );
    }),
};

export const extraCases = [organizationManagement];
