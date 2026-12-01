/**
 * F02 user lifecycle acceptance for the real reference application.
 *
 * This module is loaded through --extra-case. It uses synthetic identities,
 * the real settings/admin UI, public Better Auth endpoints, protected Server
 * Actions, and isolated PG16 data. The reference harness leaves R2
 * unconfigured, so successful deletion covers the existing no-bucket path;
 * it does not claim real R2 object cleanup.
 */

/* global URL */

import { randomUUID } from "node:crypto";
import { setTimeout as delay } from "node:timers/promises";

import {
  createUserFixture,
  findUserRow,
  openAdminUsersViaNavigation,
  openRowMenu,
  sessionCount,
  userState,
} from "./admin-auth-cases.mjs";

const UI_TIMEOUT_MS = 30_000;
const SETTINGS_SETTLE_TIMEOUT_MS = 10_000;
const SETTINGS_PATH = "/dashboard/settings";
const ADMIN_USERS_PATH = "/dashboard/admin/users";

function assert(condition, message) {
  if (!condition) {
    const error = new Error(message);
    error.name = "UserLifecycleAssertion";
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
  const error = new Error("Timed out while waiting for the user lifecycle state");
  error.name = "TimeoutError";
  throw error;
}

function failureSource(cause) {
  return cause?.settingsFailureCode
    ? cause.settingsFailureCode
    : cause?.name === "TimeoutError"
      ? "TimeoutError"
      : cause?.name === "UserLifecycleAssertion"
        ? "UserLifecycleAssertion"
        : "Error";
}

function settingsFailure(code, message) {
  const error = new Error(message);
  error.name = "UserLifecycleSettingsFailure";
  error.settingsFailureCode = code;
  return error;
}

async function runCaseWithDiagnostics(operation) {
  let stage = "bootstrap";
  try {
    return await operation((nextStage) => {
      stage = nextStage;
    });
  } catch (cause) {
    if (cause?.userLifecycleStageFailure === true) throw cause;
    const error = new Error(`user-lifecycle ${stage} failed`);
    error.name = `UserLifecycle-${stage}-${failureSource(cause)}`;
    error.cause = cause;
    Object.defineProperty(error, "userLifecycleStageFailure", { value: true });
    throw error;
  }
}

function uniqueTeamName(label) {
  return `Synthetic lifecycle ${label} ${randomUUID().slice(0, 8)}`;
}

async function waitForSettings(page) {
  await page.getByRole("heading", { name: /^(个人设置|Settings)$/ }).waitFor({
    state: "visible",
    timeout: UI_TIMEOUT_MS,
  });
}

async function sessionEndpoint(context, browserContext, { fresh = false } = {}) {
  const path = fresh ? "/api/auth/get-session?disableCookieCache=true" : "/api/auth/get-session";
  return context.apiRequest(browserContext, path, {
    method: "GET",
  });
}

async function assertLiveSession(context, browserContext, email) {
  const response = await sessionEndpoint(context, browserContext, { fresh: true });
  assert(response.status === 200, "The fresh session endpoint did not return 200");
  assert(response.json?.user?.email === email, "The fresh session belonged to another user");
  return response.json;
}

async function assertDeletedSession(context, browserContext, userId) {
  // Observe the default cookie-aware request and the explicit live-DB request
  // separately. The latter disables the Better Auth cookie cache.
  const cached = await sessionEndpoint(context, browserContext);
  assert(cached.status === 200, "The cookie-aware session endpoint did not return 200");
  assert(
    cached.json === null || cached.json.user?.id === userId,
    "The deleted user's cookie cache belonged to another user",
  );

  const fresh = await sessionEndpoint(context, browserContext, { fresh: true });
  assert(
    fresh.status === 200 && fresh.json === null,
    "A deleted user's retained cookie resolved to a fresh session",
  );
  return { cached, fresh };
}

async function userExists(context, userId) {
  const [row] = await context.sql`
    select id
    from "user"
    where id = ${userId}
    limit 1
  `;
  return Boolean(row);
}

async function relatedCounts(context, userId) {
  const [row] = await context.sql`
    select
      (select count(*)::int from "user" where id = ${userId}) as user_count,
      (select count(*)::int from account where user_id = ${userId}) as account_count,
      (select count(*)::int from session where user_id = ${userId}) as session_count,
      (select count(*)::int from member where user_id = ${userId}) as member_count,
      (select count(*)::int from user_source where user_id = ${userId}) as source_count,
      (select count(*)::int from credit_balances where user_id = ${userId}) as balance_count
  `;
  return {
    user: Number(row?.user_count ?? 0),
    account: Number(row?.account_count ?? 0),
    session: Number(row?.session_count ?? 0),
    member: Number(row?.member_count ?? 0),
    source: Number(row?.source_count ?? 0),
    balance: Number(row?.balance_count ?? 0),
  };
}

function isSettingsPostRequest(request) {
  if (request.method() !== "POST") return false;
  try {
    const { pathname } = new URL(request.url());
    return pathname === SETTINGS_PATH || pathname.endsWith(SETTINGS_PATH);
  } catch {
    return false;
  }
}

async function updateNameFromSettings(context, page, userId, initialName, name) {
  const freshSession = await sessionEndpoint(context, page.context(), { fresh: true });
  if (freshSession.status !== 200 || freshSession.json?.user?.name !== initialName) {
    throw settingsFailure(
      "initial-session-unavailable",
      "The browser session did not refresh to the fixture's initial name",
    );
  }

  await page.goto(SETTINGS_PATH, { waitUntil: "domcontentloaded" });
  await waitForSettings(page);

  // The visible Label has no htmlFor association; target the form's own
  // localized placeholder instead.
  const namePlaceholder = /^(输入你的全名|Enter your full name)$/;
  const nameInput = page.getByPlaceholder(namePlaceholder);
  try {
    await waitUntil(
      async () => {
        if ((await nameInput.count()) !== 1 || !(await nameInput.isEditable())) return false;
        return (await nameInput.inputValue()) === initialName;
      },
      { timeoutMs: SETTINGS_SETTLE_TIMEOUT_MS },
    );
  } catch {
    throw settingsFailure(
      "initial-hydration-missing",
      "The settings form did not hydrate to the expected initial name",
    );
  }

  await nameInput.fill(name);
  if ((await nameInput.inputValue()) !== name) {
    throw settingsFailure(
      "submitted-value-lost",
      "The settings form lost the submitted name before submission",
    );
  }

  const submitButtonName = /^(提交更新|Update Settings)$/;
  const submitButton = page.getByRole("button", { name: submitButtonName });
  let settingsPostSeen = false;
  const observeSettingsPost = (request) => {
    if (isSettingsPostRequest(request)) settingsPostSeen = true;
  };
  page.on("request", observeSettingsPost);

  let response;
  try {
    [response] = await Promise.all([
      page.waitForResponse((candidate) => isSettingsPostRequest(candidate.request()), {
        timeout: SETTINGS_SETTLE_TIMEOUT_MS,
      }),
      submitButton.click(),
    ]);
    const finishError = await response.finished();
    if (finishError) {
      throw settingsFailure("request-failed", "The settings POST response did not finish");
    }
  } catch (cause) {
    if (cause?.settingsFailureCode) throw cause;
    throw settingsFailure(
      settingsPostSeen ? "request-failed" : "request-not-sent",
      settingsPostSeen
        ? "The settings POST did not complete"
        : "The settings form did not issue its normal POST",
    );
  } finally {
    page.off("request", observeSettingsPost);
  }

  if (!response.ok()) {
    throw settingsFailure(
      `http-status-${response.status()}`,
      `The settings POST returned HTTP ${response.status()}`,
    );
  }

  const errorNotice = page.getByText(/^(更新失败|Update Failed|更新エラー)$/);
  let submitState;
  try {
    submitState = await waitUntil(
      async () => {
        if ((await errorNotice.count()) > 0 && (await errorNotice.first().isVisible())) {
          return "error";
        }
        return (await submitButton.count()) === 1 && (await submitButton.isEnabled())
          ? "idle"
          : null;
      },
      { timeoutMs: SETTINGS_SETTLE_TIMEOUT_MS },
    );
  } catch {
    throw settingsFailure("request-failed", "The settings submit did not settle");
  }
  if (submitState === "error") {
    throw settingsFailure(
      "error-notice-visible",
      "The settings form showed its existing error notice",
    );
  }

  let persisted;
  try {
    persisted = await waitUntil(
      async () => {
        const [user] = await context.sql`
          select name
          from "user"
          where id = ${userId}
          limit 1
        `;
        return user?.name === name ? user : null;
      },
      { timeoutMs: SETTINGS_SETTLE_TIMEOUT_MS },
    );
  } catch {
    throw settingsFailure("db-not-persisted", "The settings update did not persist the new name");
  }
  assert(persisted.name === name, "The settings update persisted an unexpected name");

  await page.reload({ waitUntil: "domcontentloaded" });
  await waitForSettings(page);
  const refreshedNameInput = page.getByPlaceholder(namePlaceholder);
  try {
    await waitUntil(
      async () =>
        (await refreshedNameInput.count()) === 1 &&
        (await refreshedNameInput.isEditable()) &&
        (await refreshedNameInput.inputValue()) === name,
      { timeoutMs: SETTINGS_SETTLE_TIMEOUT_MS },
    );
  } catch {
    throw settingsFailure(
      "refreshed-value-mismatch",
      "The refreshed settings form did not show the persisted name",
    );
  }
}

async function openAdminDetailViaUi(page, userId, name, email) {
  const row = await findUserRow(page, email);
  await Promise.all([
    page.waitForURL((url) => url.pathname === `${ADMIN_USERS_PATH}/${userId}`, {
      timeout: UI_TIMEOUT_MS,
    }),
    row.getByRole("link", { name: /^(查看详情|View details)$/ }).click(),
  ]);

  const balanceTitle = page
    .locator('[data-slot="card-title"]')
    .filter({ hasText: /^(积分余额|Credit balance)$/ });
  await balanceTitle.waitFor({
    state: "visible",
    timeout: UI_TIMEOUT_MS,
  });
  assert((await balanceTitle.count()) === 1, "The admin detail had no unique balance card");

  const profileCards = page.locator('[data-slot="card"]').filter({
    has: page.locator('[data-slot="avatar"]'),
  });
  await profileCards.waitFor({
    state: "visible",
    timeout: UI_TIMEOUT_MS,
  });
  assert((await profileCards.count()) === 1, "The admin detail had no unique profile card");
  const profileCard = profileCards.first();
  const profileName = profileCard.getByText(name, { exact: true });
  const profileEmail = profileCard.getByText(email, { exact: true });
  await profileName.waitFor({ state: "visible", timeout: UI_TIMEOUT_MS });
  await profileEmail.waitFor({ state: "visible", timeout: UI_TIMEOUT_MS });
  assert(
    (await profileName.count()) === 1,
    "The admin detail did not show the updated profile name",
  );
  assert((await profileEmail.count()) === 1, "The admin detail did not show the target email");

  const subscriptionTitle = page
    .locator('[data-slot="card-title"]')
    .filter({ hasText: /^(订阅|Subscription)$/ });
  await subscriptionTitle.waitFor({
    state: "visible",
    timeout: UI_TIMEOUT_MS,
  });
  assert(
    (await subscriptionTitle.count()) === 1,
    "The admin detail had no unique subscription card",
  );
  const subscriptionCard = subscriptionTitle.locator('xpath=ancestor::*[@data-slot="card"][1]');
  await subscriptionCard.getByText(/^(无有效订阅|No active subscription)$/).waitFor({
    state: "visible",
    timeout: UI_TIMEOUT_MS,
  });

  await Promise.all([
    page.waitForURL((url) => url.pathname === ADMIN_USERS_PATH, {
      timeout: UI_TIMEOUT_MS,
    }),
    page.getByRole("link", { name: /^(返回用户列表|Back to users)$/ }).click(),
  ]);
  await page.getByPlaceholder("Search by Email, Name...", { exact: true }).waitFor({
    state: "visible",
    timeout: UI_TIMEOUT_MS,
  });
}

async function createOrganization(context, browserContext, name) {
  const response = await context.apiRequest(browserContext, "/api/auth/organization/create", {
    body: {
      name,
      slug: `synthetic-lifecycle-${randomUUID()}`,
    },
  });
  assert(response.status === 200, "The public organization create endpoint failed");
  assert(typeof response.json?.id === "string", "The created organization had no id");
  return response.json;
}

async function assertOwnerMembership(context, organizationId, userId) {
  const [row] = await context.sql`
    select id, role
    from member
    where organization_id = ${organizationId}
      and user_id = ${userId}
    limit 1
  `;
  assert(
    row?.role === "owner",
    "The public organization create path did not make its caller owner",
  );
}

async function insertActivePersonalSubscription(context, userId) {
  const providerSubscriptionId = `sub_synthetic_lifecycle_${randomUUID()}`;
  const [row] = await context.sql`
    insert into subscriptions (
      user_id,
      plan_id,
      provider,
      provider_subscription_id,
      status,
      interval
    ) values (
      ${userId},
      'pro-monthly',
      'stripe',
      ${providerSubscriptionId},
      'active',
      'month'
    )
    returning id
  `;
  return row.id;
}

async function deleteOwnAccount(context, browserContext) {
  return await context.apiRequest(browserContext, "/api/auth/delete-user", {
    body: { callbackURL: "/" },
  });
}

async function openDeleteDialog(page, email) {
  const menu = (await openRowMenu(page, email)).menu;
  await menu.getByRole("menuitem", { name: "Delete account", exact: true }).click();

  const dialog = page.getByRole("dialog", { name: "Delete account", exact: true });
  await dialog.waitFor({ state: "visible", timeout: UI_TIMEOUT_MS });
  const input = dialog.getByPlaceholder(email, { exact: true });
  const confirm = dialog.getByRole("button", {
    name: "Delete permanently",
    exact: true,
  });
  await input.fill(email);
  await waitUntil(() => confirm.isEnabled());
  return { dialog, input, confirm };
}

async function cancelAdminDelete(page, email) {
  const { dialog, confirm } = await openDeleteDialog(page, email);
  assert(await confirm.isEnabled(), "The typed delete confirmation did not enable its action");
  await dialog.getByRole("button", { name: "Cancel", exact: true }).click();
  await dialog.waitFor({ state: "hidden", timeout: UI_TIMEOUT_MS });
}

async function expectAdminDeleteFailure(page, email, reason) {
  const { confirm } = await openDeleteDialog(page, email);
  await Promise.all([
    page
      .getByText("Failed to delete account", { exact: true })
      .waitFor({ state: "visible", timeout: UI_TIMEOUT_MS }),
    page.getByText(reason, { exact: true }).waitFor({
      state: "visible",
      timeout: UI_TIMEOUT_MS,
    }),
    confirm.click(),
  ]);
  await findUserRow(page, email);
}

async function seedAdminDeleteRelations(context, { candidate, ownerOrganizationId }) {
  const fixture = randomUUID();
  await context.sql`
    insert into account (user_id, account_id, provider_id)
    values (
      ${candidate.user.id},
      ${`synthetic-account-${fixture}`},
      'synthetic-otp'
    )
  `;
  await context.sql`
    delete from user_source
    where user_id = ${candidate.user.id}
  `;
  await context.sql`
    insert into user_source (user_id, metadata)
    values (${candidate.user.id}, jsonb_build_object('fixture', ${fixture}::text))
  `;
  await context.sql`
    insert into credit_balances (
      user_id,
      subscription_credits,
      purchased_credits
    ) values (
      ${candidate.user.id},
      0,
      250
    )
    on conflict (user_id) do update
    set subscription_credits = excluded.subscription_credits,
        purchased_credits = excluded.purchased_credits
  `;
  await context.sql`
    insert into member (organization_id, user_id, role)
    values (${ownerOrganizationId}, ${candidate.user.id}, 'member')
  `;

  const [terminalSubscription] = await context.sql`
    insert into subscriptions (
      user_id,
      plan_id,
      provider,
      provider_subscription_id,
      status,
      interval,
      canceled_at,
      ended_at
    ) values (
      ${candidate.user.id},
      'pro-monthly',
      'stripe',
      ${`sub_synthetic_terminal_${fixture}`},
      'canceled',
      'month',
      now() - interval '2 days',
      now() - interval '1 day'
    )
    returning id
  `;
  const [order] = await context.sql`
    insert into orders (
      user_id,
      plan_id,
      order_type,
      status,
      amount_total,
      currency,
      provider,
      provider_order_id
    ) values (
      ${candidate.user.id},
      'credits-250',
      'one_time',
      'completed',
      1200,
      'usd',
      'stripe',
      ${`order_synthetic_lifecycle_${fixture}`}
    )
    returning id
  `;
  const [ledger] = await context.sql`
    insert into credit_transactions (
      user_id,
      type,
      amount,
      subscription_delta,
      purchased_delta,
      subscription_credits_after,
      purchased_credits_after,
      note,
      order_id
    ) values (
      ${candidate.user.id},
      'purchase',
      250,
      0,
      250,
      0,
      250,
      ${`anonymous-ledger-${fixture}`},
      ${order.id}
    )
    returning id
  `;

  return {
    terminalSubscriptionId: terminalSubscription.id,
    orderId: order.id,
    ledgerId: ledger.id,
  };
}

async function assertDeletedPersonalData(context, userId) {
  const counts = await relatedCounts(context, userId);
  for (const [name, count] of Object.entries(counts)) {
    assert(count === 0, `Deletion retained the user's ${name} row`);
  }
}

async function assertAnonymousFinancialHistory(
  context,
  { terminalSubscriptionId, orderId, ledgerId },
) {
  const [terminalSubscription] = await context.sql`
    select id, user_id
    from subscriptions
    where id = ${terminalSubscriptionId}
    limit 1
  `;
  const [order] = await context.sql`
    select id, user_id
    from orders
    where id = ${orderId}
    limit 1
  `;
  const [ledger] = await context.sql`
    select id, user_id
    from credit_transactions
    where id = ${ledgerId}
    limit 1
  `;

  assert(
    terminalSubscription?.id === terminalSubscriptionId,
    "The terminal subscription disappeared",
  );
  assert(terminalSubscription.user_id === null, "The terminal subscription was not anonymized");
  assert(order?.id === orderId, "The completed order disappeared");
  assert(order.user_id === null, "The completed order was not anonymized");
  assert(ledger?.id === ledgerId, "The credit ledger row disappeared");
  assert(ledger.user_id === null, "The credit ledger row was not anonymized");
}

async function assertDeleteResult(context, browserContext, email, response, expectedReason) {
  assert(response.status === 400, `Self-delete returned HTTP ${response.status}`);
  assert(
    new RegExp(expectedReason, "i").test(response.text),
    "Self-delete did not return the documented blocker",
  );
  const user = await userState(context, email);
  assert(user, "A blocked self-delete removed the user row");
  await assertLiveSession(context, browserContext, email);
  assert((await sessionCount(context, email)) > 0, "A blocked self-delete removed sessions");
  return user;
}

function assertNoPageErrors(page, label) {
  const errors = page.__referenceAuthErrors ?? [];
  assert(errors.length === 0, `${label} emitted browser page errors`);
}

async function runUserLifecycleAcceptance(context, markStage) {
  markStage("fixture-lifecycle-target");
  const targetInitialName = "Target Start";
  const target = await createUserFixture(context, {
    label: "lifecycle-target",
    displayName: targetInitialName,
  });
  markStage("fixture-owner");
  const owner = await createUserFixture(context, {
    label: "lifecycle-owner",
    displayName: "Team Owner",
  });
  markStage("fixture-subscriber");
  const subscriber = await createUserFixture(context, {
    label: "lifecycle-subscriber",
    displayName: "Subscriber",
  });
  markStage("fixture-self-delete");
  const selfDelete = await createUserFixture(context, {
    label: "lifecycle-self-delete",
    displayName: "Self Delete",
  });
  markStage("fixture-admin");
  const admin = await createUserFixture(context, {
    label: "lifecycle-admin",
    role: "admin",
    displayName: "Admin User",
  });
  markStage("fixture-superadmin");
  const superAdmin = await createUserFixture(context, {
    label: "lifecycle-superadmin",
    role: "superadmin",
    displayName: "Super Admin",
  });

  markStage("settings-persist");
  const updatedName = `Updated ${randomUUID().slice(0, 6)}`;
  await updateNameFromSettings(
    context,
    target.page,
    target.user.id,
    targetInitialName,
    updatedName,
  );
  const updatedSession = await assertLiveSession(context, target.browserContext, target.email);
  assert(
    updatedSession.user.name === updatedName,
    "The fresh session did not expose the updated name",
  );

  markStage("owner-organization");
  const ownerOrganization = await createOrganization(
    context,
    owner.browserContext,
    uniqueTeamName("owner"),
  );
  await assertOwnerMembership(context, ownerOrganization.id, owner.user.id);

  markStage("subscriber-active-subscription");
  const activeSubscriptionId = await insertActivePersonalSubscription(context, subscriber.user.id);
  assert(activeSubscriptionId, "The active subscription fixture was not created");

  markStage("admin-role-menu");
  await openAdminUsersViaNavigation(admin.page);
  const adminTargetMenu = (await openRowMenu(admin.page, target.email)).menu;
  assert(
    (await adminTargetMenu
      .getByRole("menuitem", { name: "Delete account", exact: true })
      .count()) === 0,
    "An admin could see the superadmin-only account deletion action",
  );
  await admin.page.keyboard.press("Escape");
  await adminTargetMenu.waitFor({ state: "hidden", timeout: UI_TIMEOUT_MS });

  markStage("superadmin-detail");
  await openAdminUsersViaNavigation(superAdmin.page);
  await openAdminDetailViaUi(superAdmin.page, target.user.id, updatedName, target.email);
  const superadminSelfMenu = (await openRowMenu(superAdmin.page, superAdmin.email)).menu;
  assert(
    (await superadminSelfMenu
      .getByRole("menuitem", { name: "Delete account", exact: true })
      .count()) === 0,
    "The UI exposed deletion for a superadmin account",
  );
  await superAdmin.page.keyboard.press("Escape");
  await superadminSelfMenu.waitFor({ state: "hidden", timeout: UI_TIMEOUT_MS });

  markStage("owner-self-delete-block");
  const ownerDelete = await deleteOwnAccount(context, owner.browserContext);
  await assertDeleteResult(
    context,
    owner.browserContext,
    owner.email,
    ownerDelete,
    "own a team|transfer ownership",
  );

  markStage("owner-admin-delete-block");
  await expectAdminDeleteFailure(
    superAdmin.page,
    owner.email,
    "User owns a team. Transfer ownership or wind the team down first.",
  );
  assert(await userExists(context, owner.user.id), "The owner vanished after the admin guard");
  await assertLiveSession(context, owner.browserContext, owner.email);

  markStage("owner-team-subscription");
  const ownerTeamSubscription = await context.createTeamSubscription({
    organizationId: ownerOrganization.id,
    userId: owner.user.id,
    planId: "team-monthly",
  });
  assert(
    ownerTeamSubscription.plan_id === "team-monthly" && ownerTeamSubscription.status === "active",
    "The member-cascade fixture team did not receive an active seat-bearing subscription",
  );

  markStage("subscription-self-delete-block");
  const subscriberDelete = await deleteOwnAccount(context, subscriber.browserContext);
  await assertDeleteResult(
    context,
    subscriber.browserContext,
    subscriber.email,
    subscriberDelete,
    "active subscription",
  );

  markStage("subscription-admin-delete-block");
  await expectAdminDeleteFailure(
    superAdmin.page,
    subscriber.email,
    "User has a live subscription (active, trialing, or in dunning). Cancel it first.",
  );
  assert(
    await userExists(context, subscriber.user.id),
    "The subscriber vanished after the admin guard",
  );
  await assertLiveSession(context, subscriber.browserContext, subscriber.email);

  markStage("admin-delete-cancel");
  await cancelAdminDelete(superAdmin.page, target.email);
  assert(await userExists(context, target.user.id), "Canceling the dialog deleted the target");
  await assertLiveSession(context, target.browserContext, target.email);

  markStage("seed-admin-delete-relations");
  const retained = await seedAdminDeleteRelations(context, {
    candidate: target,
    ownerOrganizationId: ownerOrganization.id,
  });
  const beforeDelete = await relatedCounts(context, target.user.id);
  assert(beforeDelete.account > 0, "The lifecycle target had no linked account row");
  assert(beforeDelete.session > 0, "The lifecycle target had no session row");
  assert(beforeDelete.member === 1, "The lifecycle target had no membership to cascade");
  assert(beforeDelete.source === 1, "The lifecycle target had no source row to cascade");
  assert(beforeDelete.balance === 1, "The lifecycle target had no balance row to cascade");

  markStage("admin-delete-success");
  const { confirm } = await openDeleteDialog(superAdmin.page, target.email);
  await confirm.click();
  await waitUntil(async () => !(await userExists(context, target.user.id)));

  markStage("admin-delete-cascade");
  await assertDeletedPersonalData(context, target.user.id);
  await assertAnonymousFinancialHistory(context, retained);
  await assertDeletedSession(context, target.browserContext, target.user.id);
  await target.page.goto(SETTINGS_PATH, { waitUntil: "domcontentloaded" });
  await target.page.waitForURL((url) => url.pathname === "/login", {
    timeout: UI_TIMEOUT_MS,
  });

  markStage("self-delete-success");
  const selfAccountFixture = randomUUID();
  await context.sql`
    insert into account (user_id, account_id, provider_id)
    values (
      ${selfDelete.user.id},
      ${`synthetic-account-${selfAccountFixture}`},
      'synthetic-otp'
    )
  `;
  const selfBefore = await relatedCounts(context, selfDelete.user.id);
  assert(selfBefore.account > 0, "The self-delete fixture had no linked account row");
  assert(selfBefore.session > 0, "The self-delete fixture had no session row");
  const selfResponse = await deleteOwnAccount(context, selfDelete.browserContext);
  assert(
    selfResponse.status === 200,
    `Successful self-delete returned HTTP ${selfResponse.status}`,
  );
  assert(selfResponse.json?.success === true, "Successful self-delete returned no success marker");
  assert(
    selfResponse.json?.message === "User deleted",
    "Successful self-delete did not return the documented completion message",
  );
  await waitUntil(async () => !(await userExists(context, selfDelete.user.id)));
  await assertDeletedPersonalData(context, selfDelete.user.id);
  await assertDeletedSession(context, selfDelete.browserContext, selfDelete.user.id);
  await selfDelete.page.goto(SETTINGS_PATH, { waitUntil: "domcontentloaded" });
  await selfDelete.page.waitForURL((url) => url.pathname === "/login", {
    timeout: UI_TIMEOUT_MS,
  });

  markStage("page-errors");
  for (const fixture of [admin, superAdmin, owner, subscriber, target, selfDelete]) {
    assertNoPageErrors(fixture.page, fixture.email);
  }
}

export async function userLifecycleAcceptance(context) {
  return runCaseWithDiagnostics((markStage) => runUserLifecycleAcceptance(context, markStage));
}

export const extraCases = [
  {
    name: "user-lifecycle-settings-admin-self-delete",
    run: userLifecycleAcceptance,
  },
];
