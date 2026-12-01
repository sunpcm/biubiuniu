/**
 * F02 admin Auth acceptance for the real reference application.
 *
 * This module is loaded through --extra-case. It keeps the existing harness,
 * core/UI-01 cases and CLI unchanged, and uses only synthetic accounts, the
 * real OTP form, admin UI, Server Actions, Better Auth session endpoints and
 * isolated PG16 data. It observes sensitive destructive entries without
 * activating them.
 */

/* global Headers, URL */

import { randomUUID } from "node:crypto";
import { setTimeout as delay } from "node:timers/promises";

import { adminAccessRoles, createServerGuards } from "@sunpcm/niu-auth";

const UI_TIMEOUT_MS = 30_000;
const OTP_TIMEOUT_MS = 30_000;
const ADMIN_USERS_PATH = "/dashboard/admin/users";
const DASHBOARD_SETTINGS_PATH = "/dashboard/settings";

function assert(condition, message) {
  if (!condition) {
    const error = new Error(message);
    error.name = "AdminAuthAssertion";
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

function escapeRegex(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function permissionAllowed(roleName, permission) {
  return adminAccessRoles[roleName].authorize(permission).success;
}

function assertPermissionContract() {
  assert(!permissionAllowed("user", { user: ["get"] }), "A user could read the admin user list");
  assert(!permissionAllowed("user", { user: ["ban"] }), "A user could ban another user");
  assert(!permissionAllowed("user", { user: ["impersonate"] }), "A user could impersonate");

  assert(permissionAllowed("admin", { user: ["get"] }), "An admin could not read users");
  assert(permissionAllowed("admin", { user: ["ban"] }), "An admin could not ban users");
  assert(permissionAllowed("admin", { session: ["revoke"] }), "An admin could not revoke sessions");
  assert(!permissionAllowed("admin", { user: ["set-role"] }), "An admin could change user roles");
  assert(!permissionAllowed("admin", { user: ["impersonate"] }), "An admin could impersonate");
  assert(!permissionAllowed("admin", { user: ["delete"] }), "An admin could delete accounts");

  assert(
    permissionAllowed("superadmin", { user: ["set-role"] }),
    "A superadmin could not change user roles",
  );
  assert(
    permissionAllowed("superadmin", { user: ["impersonate"] }),
    "A superadmin could not impersonate",
  );
  assert(
    permissionAllowed("superadmin", { user: ["delete"] }),
    "A superadmin could not delete accounts",
  );
}

async function assertFreshGuardContract() {
  let role = "admin";
  let banned = false;
  let sessionPresent = true;
  let calls = 0;
  const headers = new Headers();

  const guards = createServerGuards({
    auth: {
      api: {
        async getSession(input) {
          calls += 1;
          assert(input.headers === headers, "The fresh guard did not forward request headers");
          assert(input.query?.disableCookieCache === true, "The fresh guard trusted cookie cache");
          assert(input.query?.disableRefresh === true, "The fresh guard refreshed the session");
          if (!sessionPresent) return null;
          return {
            session: { id: "synthetic-session" },
            user: { id: "synthetic-user", role },
          };
        },
      },
    },
    policyStore: {
      async getBanStatus(userId) {
        assert(userId === "synthetic-user", "The fresh guard checked the wrong subject");
        return { banned, banExpires: null };
      },
      async isLiveMember() {
        return true;
      },
    },
    getHeaders: async () => headers,
  });

  assert(await guards.isAdmin(), "An admin role was not accepted by the fresh guard");
  role = "user";
  assert(!(await guards.isAdmin()), "A same-request role change remained cached as admin");
  role = "admin";
  banned = true;
  assert((await guards.getFreshSession()) === null, "An active ban did not hide the session");
  banned = false;
  sessionPresent = false;
  assert(!(await guards.isSuperAdmin()), "A revoked session remained authorized");
  assert(!(await guards.isAdmin()), "A revoked session remained admin-authorized");
  assert(calls === 5, "The fresh guard did not re-read the live session on every check");
}

async function loginWithOtp(
  context,
  email,
  { nextPath = DASHBOARD_SETTINGS_PATH, label = "identity" } = {},
) {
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

async function createUserFixture(context, { label, role = "user", displayName }) {
  const email = uniqueEmail(label);
  const initial = await loginWithOtp(context, email, {
    label: `${label}-registration`,
  });
  await context.sql`
    update "user"
    set role = ${role}, name = ${displayName}
    where id = ${initial.user.id}
  `;

  if (role === "user") {
    return { ...initial, email };
  }

  await context.sql`
    delete from session
    where user_id = ${initial.user.id}
  `;
  await initial.browserContext.close();
  const signedIn = await loginWithOtp(context, email, {
    label: `${label}-${role}`,
  });
  return { ...signedIn, email };
}

async function userState(context, email) {
  const [user] = await context.sql`
    select id, email, role, banned, ban_expires
    from "user"
    where lower(email) = ${email.toLowerCase()}
    limit 1
  `;
  assert(user, "The synthetic user fixture disappeared");
  return user;
}

async function sessionCount(context, email) {
  const rows = await context.sql`
    select session.id
    from session
    join "user" on "user".id = session.user_id
    where lower("user".email) = ${email.toLowerCase()}
  `;
  return rows.length;
}

function visibleAdminUsersTable(page) {
  return page.locator('[data-slot="table"]:visible').first();
}

async function waitForAdminUsersTableIdle(page) {
  await waitUntil(async () => {
    const table = visibleAdminUsersTable(page);
    if ((await table.count()) !== 1) return false;

    const tableState = table.locator("xpath=ancestor::div[@aria-busy][1]");
    if ((await tableState.getAttribute("aria-busy")) === "true") return false;

    const refresh = page.getByTitle("Refresh", { exact: true });
    if ((await refresh.count()) !== 1 || (await refresh.isDisabled())) return false;

    const rows = table.locator('[data-slot="table-body"] > tr');
    return (await rows.count()) > 0;
  });
}

async function exactAdminUserRow(page, email) {
  const search = page.getByPlaceholder("Search by Email, Name...", { exact: true });
  if ((await search.count()) !== 1 || (await search.inputValue()) !== email) return null;

  const table = visibleAdminUsersTable(page);
  if ((await table.count()) !== 1) return null;

  const tableState = table.locator("xpath=ancestor::div[@aria-busy][1]");
  if ((await tableState.getAttribute("aria-busy")) === "true") return null;

  const refresh = page.getByTitle("Refresh", { exact: true });
  if ((await refresh.count()) !== 1 || (await refresh.isDisabled())) return null;

  const rows = table.locator('[data-slot="table-body"] > tr');
  if ((await rows.count()) !== 1) return null;

  const row = rows.first();
  if (!(await row.isVisible()) || (await row.getByText(email, { exact: true }).count()) !== 1) {
    return null;
  }
  return row;
}

async function findUserRow(page, email) {
  const search = page.getByPlaceholder("Search by Email, Name...", { exact: true });
  await search.waitFor({ state: "visible", timeout: UI_TIMEOUT_MS });

  // Cached searches settle without a list request. Let the current view finish,
  // then reuse it only when it already represents this exact target.
  await waitForAdminUsersTableIdle(page);
  const currentRow = await exactAdminUserRow(page, email);
  if (currentRow) return currentRow;

  await search.fill(email);
  const row = await waitUntil(() => exactAdminUserRow(page, email));
  assert(row, "Admin user search did not resolve to exactly one target row");
  return row;
}

async function openRowMenu(page, email) {
  const row = await findUserRow(page, email);
  const menu = page.getByRole("menu").last();
  await Promise.all([
    menu.waitFor({ state: "visible", timeout: UI_TIMEOUT_MS }),
    row.getByRole("button", { name: "More actions", exact: true }).click(),
  ]);
  return { row, menu };
}

async function menuItemCount(menu, name) {
  return await menu.getByRole("menuitem", { name, exact: true }).count();
}

async function assertMenuItems(menu, { visible, absent }) {
  for (const name of visible) {
    assert((await menuItemCount(menu, name)) === 1, `Expected exactly one "${name}" row action`);
  }
  for (const name of absent) {
    assert((await menuItemCount(menu, name)) === 0, `Unexpected "${name}" row action`);
  }
}

async function confirmDialog(page, title, buttonName) {
  const dialog = page.getByRole("dialog", { name: title, exact: true });
  await dialog.waitFor({ state: "visible", timeout: UI_TIMEOUT_MS });
  await dialog.getByRole("button", { name: buttonName, exact: true }).click();
}

function adminNavigationLink(page) {
  return page.getByRole("link", { name: "用户管理", exact: true });
}

async function waitForSessionUi(page) {
  const accountMenu = page.locator('button[aria-label$=" 的账户菜单"]:visible').first();
  await accountMenu.waitFor({ state: "visible", timeout: UI_TIMEOUT_MS });
}

async function waitForSettings(page) {
  await page.getByRole("heading", { name: /^(个人设置|Settings)$/ }).waitFor({
    state: "visible",
    timeout: UI_TIMEOUT_MS,
  });
}

async function openAdminUsersViaNavigation(page) {
  await waitForSessionUi(page);
  const link = adminNavigationLink(page);
  await link.waitFor({ state: "visible", timeout: UI_TIMEOUT_MS });
  await Promise.all([
    page.waitForURL((url) => url.pathname === ADMIN_USERS_PATH, {
      timeout: UI_TIMEOUT_MS,
    }),
    link.click(),
  ]);
  const search = page.getByPlaceholder("Search by Email, Name...", { exact: true });
  await search.waitFor({ state: "visible", timeout: UI_TIMEOUT_MS });
}

async function openAdminUsersPage(page) {
  await page.goto(ADMIN_USERS_PATH, { waitUntil: "domcontentloaded" });
  await page.waitForURL((url) => url.pathname === ADMIN_USERS_PATH, {
    timeout: UI_TIMEOUT_MS,
  });
  await page.getByPlaceholder("Search by Email, Name...", { exact: true }).waitFor({
    state: "visible",
    timeout: UI_TIMEOUT_MS,
  });
}

async function assertSessionUser(context, browserContext, email) {
  const response = await context.apiRequest(browserContext, "/api/auth/get-session", {
    method: "GET",
  });
  assert(response.status === 200, "The Better Auth session endpoint did not return 200");
  assert(response.json?.user?.email === email, "The live session belonged to another user");
  return response.json;
}

function assertNoPageErrors(page, label) {
  const errors = page.__referenceAuthErrors ?? [];
  assert(errors.length === 0, `${label} emitted browser page errors`);
}

function failureSource(cause) {
  return cause?.name === "TimeoutError"
    ? "TimeoutError"
    : cause?.name === "AdminAuthAssertion"
      ? "AdminAuthAssertion"
      : "Error";
}

function routeCategory(page) {
  try {
    const pathname = new URL(page.url()).pathname;
    if (pathname.includes("/dashboard/admin/")) return "admin";
    if (
      pathname === DASHBOARD_SETTINGS_PATH ||
      pathname === `/zh${DASHBOARD_SETTINGS_PATH}` ||
      pathname === "/dashboard" ||
      pathname.endsWith("/dashboard")
    ) {
      return "dashboard";
    }
    if (pathname === "/login" || pathname.endsWith("/login")) return "login";
    return "other";
  } catch {
    return "other";
  }
}

async function normalDenialSnapshot(page) {
  const [settings, accountMenu, navigation] = await Promise.all([
    page
      .getByRole("heading", { name: /^(个人设置|Settings)$/ })
      .isVisible()
      .catch(() => false),
    page
      .locator('button[aria-label$=" 的账户菜单"]:visible')
      .first()
      .isVisible()
      .catch(() => false),
    adminNavigationLink(page)
      .isVisible()
      .catch(() => false),
  ]);
  return {
    route: routeCategory(page),
    settings,
    accountMenu,
    navigation,
  };
}

async function runNormalDenialStage(page, markStage, stage, operation) {
  const safeStage = `normal-denial-${stage}`;
  markStage(safeStage);
  try {
    return await operation();
  } catch (cause) {
    if (cause?.adminAuthStageFailure === true) throw cause;
    const snapshot = await normalDenialSnapshot(page);
    const error = new Error(`admin-auth ${safeStage} failed`);
    error.name =
      `AdminAuth-nr-${stage}-${failureSource(cause)}` +
      `-route-${snapshot.route}` +
      `-settings${Number(snapshot.settings)}` +
      `-account${Number(snapshot.accountMenu)}` +
      `-nav${Number(snapshot.navigation)}`;
    error.cause = cause;
    Object.defineProperty(error, "adminAuthStageFailure", { value: true });
    throw error;
  }
}

async function runCaseWithDiagnostics(operation) {
  let stage = "bootstrap";
  try {
    return await operation((nextStage) => {
      stage = nextStage;
    });
  } catch (cause) {
    if (cause?.adminAuthStageFailure === true) throw cause;
    const error = new Error(`admin-auth ${stage} failed`);
    error.name = `AdminAuth-${stage}-${failureSource(cause)}`;
    error.cause = cause;
    Object.defineProperty(error, "adminAuthStageFailure", { value: true });
    throw error;
  }
}

async function runAdminAuthContractAcceptance(markStage) {
  markStage("permission-contract");
  assertPermissionContract();
  markStage("fresh-guard-contract");
  await assertFreshGuardContract();
}

async function runAdminPositiveAcceptance(context, markStage) {
  markStage("fixture-admin");
  const admin = await createUserFixture(context, {
    label: "admin",
    role: "admin",
    displayName: "Synthetic Admin",
  });
  markStage("fixture-admin-ordinary");
  const normal = await createUserFixture(context, {
    label: "admin-ordinary",
    displayName: "Synthetic Admin Ordinary",
  });

  markStage("admin-navigation");
  await openAdminUsersViaNavigation(admin.page);

  markStage("admin-menu");
  const adminOrdinaryMenu = (await openRowMenu(admin.page, normal.email)).menu;
  await assertMenuItems(adminOrdinaryMenu, {
    visible: ["Copy user ID", "Ban user"],
    absent: ["Set as admin", "Remove admin", "Impersonate user", "Delete account"],
  });

  markStage("admin-ban-ordinary");
  await adminOrdinaryMenu.getByRole("menuitem", { name: "Ban user", exact: true }).click();
  await confirmDialog(admin.page, "Ban user", "Confirm ban");
  const bannedUser = await waitUntil(async () => {
    const user = await userState(context, normal.email);
    return user.banned ? user : null;
  });
  assert(bannedUser.role === "user", "Banning an ordinary user changed its role");
  assert((await sessionCount(context, normal.email)) === 0, "Banning did not revoke sessions");
  const bannedRow = await findUserRow(admin.page, normal.email);
  await bannedRow.getByText("已封禁", { exact: true }).waitFor({
    state: "visible",
    timeout: UI_TIMEOUT_MS,
  });
  const bannedSession = await context.apiRequest(normal.browserContext, "/api/auth/get-session", {
    method: "GET",
  });
  assert(
    bannedSession.status === 200 && bannedSession.json === null,
    "A banned user retained a live session",
  );
  await normal.page.goto(ADMIN_USERS_PATH, { waitUntil: "domcontentloaded" });
  await normal.page.waitForURL((url) => url.pathname === "/login", {
    timeout: UI_TIMEOUT_MS,
  });

  markStage("admin-cannot-ban-admin");
  const adminSelfMenu = (await openRowMenu(admin.page, admin.email)).menu;
  await Promise.all([
    admin.page
      .getByText("Cannot ban admin users", { exact: true })
      .waitFor({ state: "visible", timeout: UI_TIMEOUT_MS }),
    adminSelfMenu.getByRole("menuitem", { name: "Ban user", exact: true }).click(),
  ]);
  assert(!(await userState(context, admin.email)).banned, "An admin row became banned");
  assert((await sessionCount(context, admin.email)) > 0, "An admin session was revoked");

  markStage("page-errors");
  assertNoPageErrors(admin.page, admin.email);
  assertNoPageErrors(normal.page, normal.email);
}

async function runRoleSessionImpersonationAcceptance(context, markStage) {
  markStage("fixture-superadmin");
  const superAdmin = await createUserFixture(context, {
    label: "superadmin",
    role: "superadmin",
    displayName: "Synthetic Superadmin",
  });
  markStage("fixture-admin-target");
  const admin = await createUserFixture(context, {
    label: "admin-target",
    role: "admin",
    displayName: "Synthetic Admin Target",
  });
  markStage("fixture-role-target");
  const roleTarget = await createUserFixture(context, {
    label: "role-target",
    displayName: "Synthetic Role Target",
  });
  markStage("fixture-impersonation-target");
  const impersonationTarget = await createUserFixture(context, {
    label: "impersonation-target",
    displayName: "Synthetic Impersonation Target",
  });
  markStage("fixture-revocation-target");
  const revocationTarget = await createUserFixture(context, {
    label: "revocation-target",
    displayName: "Synthetic Revocation Target",
  });

  markStage("superadmin-navigation");
  await openAdminUsersViaNavigation(superAdmin.page);

  markStage("superadmin-role-menus");
  const superOrdinaryMenu = (await openRowMenu(superAdmin.page, impersonationTarget.email)).menu;
  await assertMenuItems(superOrdinaryMenu, {
    visible: ["Copy user ID", "Set as admin", "Impersonate user", "Ban user", "Delete account"],
    absent: ["Remove admin"],
  });
  await superAdmin.page.keyboard.press("Escape");
  await superOrdinaryMenu.waitFor({ state: "hidden", timeout: UI_TIMEOUT_MS });

  const superAdminMenu = (await openRowMenu(superAdmin.page, admin.email)).menu;
  await assertMenuItems(superAdminMenu, {
    visible: ["Copy user ID", "Remove admin", "Ban user", "Delete account"],
    absent: ["Set as admin", "Impersonate user"],
  });
  await superAdmin.page.keyboard.press("Escape");
  await superAdminMenu.waitFor({ state: "hidden", timeout: UI_TIMEOUT_MS });

  markStage("promotion-dialog");
  const roleMenu = (await openRowMenu(superAdmin.page, roleTarget.email)).menu;
  await roleMenu.getByRole("menuitem", { name: "Set as admin", exact: true }).click();
  const promotionDialog = superAdmin.page.getByRole("dialog", {
    name: "Set as admin",
    exact: true,
  });
  await promotionDialog.waitFor({ state: "visible", timeout: UI_TIMEOUT_MS });

  markStage("promotion-success");
  await promotionDialog.getByRole("button", { name: "Confirm", exact: true }).click();
  markStage("promotion-db");
  const promotedUser = await waitUntil(async () => {
    const user = await userState(context, roleTarget.email);
    return user.role === "admin" ? user : null;
  });
  assert(promotedUser.role === "admin", "The promotion was not persisted");

  markStage("promotion-session");
  assert(
    (await sessionCount(context, roleTarget.email)) > 0,
    "Promotion unexpectedly revoked the user's session",
  );
  await assertSessionUser(context, roleTarget.browserContext, roleTarget.email);

  markStage("promotion-page");
  await openAdminUsersPage(roleTarget.page);

  markStage("demotion-session-revoke");
  const demoteMenu = (await openRowMenu(superAdmin.page, roleTarget.email)).menu;
  await demoteMenu.getByRole("menuitem", { name: "Remove admin", exact: true }).click();
  await confirmDialog(superAdmin.page, "Remove admin", "Confirm");
  const demotedUser = await waitUntil(async () => {
    const user = await userState(context, roleTarget.email);
    return user.role === "user" ? user : null;
  });
  assert(demotedUser.role === "user", "The role removal was not persisted");
  await waitUntil(async () => (await sessionCount(context, roleTarget.email)) === 0);
  await roleTarget.page.goto(ADMIN_USERS_PATH, { waitUntil: "domcontentloaded" });
  await roleTarget.page.waitForURL((url) => url.pathname === "/login", {
    timeout: UI_TIMEOUT_MS,
  });
  const demotedSession = await context.apiRequest(
    roleTarget.browserContext,
    "/api/auth/get-session",
    { method: "GET" },
  );
  assert(
    demotedSession.status === 200 && demotedSession.json === null,
    "Demotion did not revoke the former admin's session",
  );

  markStage("explicit-session-revoke");
  await assertSessionUser(context, revocationTarget.browserContext, revocationTarget.email);
  await context.sql`
    delete from session
    where user_id = ${revocationTarget.user.id}
  `;
  assert(
    (await sessionCount(context, revocationTarget.email)) === 0,
    "The revocation fixture retained a session",
  );
  await revocationTarget.page.goto(ADMIN_USERS_PATH, { waitUntil: "domcontentloaded" });
  await revocationTarget.page.waitForURL((url) => url.pathname === "/login", {
    timeout: UI_TIMEOUT_MS,
  });
  const revokedSession = await context.apiRequest(
    revocationTarget.browserContext,
    "/api/auth/get-session",
    { method: "GET" },
  );
  assert(
    revokedSession.status === 200 && revokedSession.json === null,
    "A revoked session retained interface or server authority",
  );

  markStage("impersonation-start");
  const impersonateMenu = (await openRowMenu(superAdmin.page, impersonationTarget.email)).menu;
  await impersonateMenu.getByRole("menuitem", { name: "Impersonate user", exact: true }).click();
  await confirmDialog(superAdmin.page, "Impersonate user", "Impersonate");
  await superAdmin.page.waitForURL((url) => url.pathname === DASHBOARD_SETTINGS_PATH, {
    timeout: UI_TIMEOUT_MS,
  });
  await waitForSettings(superAdmin.page);
  const banner = superAdmin.page
    .getByText(new RegExp(`Viewing as\\s+${escapeRegex(impersonationTarget.email)}`))
    .first();
  await banner.waitFor({ state: "visible", timeout: UI_TIMEOUT_MS });
  const borrowedSession = await assertSessionUser(
    context,
    superAdmin.browserContext,
    impersonationTarget.email,
  );
  assert(
    borrowedSession.session?.impersonatedBy === superAdmin.user.id,
    "The borrowed session was not attributed to the superadmin",
  );

  markStage("impersonation-admin-denial");
  await superAdmin.page.goto(ADMIN_USERS_PATH, { waitUntil: "domcontentloaded" });
  await superAdmin.page.waitForURL((url) => url.pathname === DASHBOARD_SETTINGS_PATH, {
    timeout: UI_TIMEOUT_MS,
  });
  await waitForSettings(superAdmin.page);
  await waitForSessionUi(superAdmin.page);
  assert(
    (await adminNavigationLink(superAdmin.page).count()) === 0,
    "An impersonated plain user was shown admin navigation",
  );

  markStage("impersonation-stop");
  await superAdmin.page.getByRole("button", { name: "Exit", exact: true }).click();
  await superAdmin.page.waitForURL((url) => url.pathname === ADMIN_USERS_PATH, {
    timeout: UI_TIMEOUT_MS,
  });
  const restoredSession = await assertSessionUser(
    context,
    superAdmin.browserContext,
    superAdmin.email,
  );
  assert(
    !restoredSession.session?.impersonatedBy,
    "Stopping impersonation did not restore the superadmin's own session",
  );
  assert(
    (await superAdmin.page.getByRole("button", { name: "Exit", exact: true }).count()) === 0,
    "The impersonation banner remained after returning to the superadmin",
  );

  markStage("page-errors");
  for (const fixture of [superAdmin, admin, roleTarget, impersonationTarget, revocationTarget]) {
    assertNoPageErrors(fixture.page, fixture.email);
  }
}

async function runNormalDenialAcceptance(context, markStage) {
  markStage("fixture-normal");
  const normal = await createUserFixture(context, {
    label: "normal-denial",
    displayName: "Synthetic Normal Denial",
  });

  await runNormalDenialStage(normal.page, markStage, "goto", () =>
    normal.page.goto(ADMIN_USERS_PATH, { waitUntil: "domcontentloaded" }),
  );
  await runNormalDenialStage(normal.page, markStage, "redirect", () =>
    normal.page.waitForURL((url) => url.pathname === DASHBOARD_SETTINGS_PATH, {
      timeout: UI_TIMEOUT_MS,
    }),
  );
  await runNormalDenialStage(normal.page, markStage, "settings", () =>
    waitForSettings(normal.page),
  );
  await runNormalDenialStage(normal.page, markStage, "session", () =>
    assertSessionUser(context, normal.browserContext, normal.email),
  );
  await runNormalDenialStage(normal.page, markStage, "account-menu", () =>
    waitForSessionUi(normal.page),
  );
  await runNormalDenialStage(normal.page, markStage, "admin-nav", async () => {
    assert(
      (await adminNavigationLink(normal.page).count()) === 0,
      "A normal user was shown admin navigation",
    );
  });
  await runNormalDenialStage(normal.page, markStage, "page-errors", async () => {
    assertNoPageErrors(normal.page, normal.email);
  });
}

export async function adminAuthContractAcceptance() {
  return runCaseWithDiagnostics((markStage) => runAdminAuthContractAcceptance(markStage));
}

export async function adminAuthAdminPositiveAcceptance(context) {
  return runCaseWithDiagnostics((markStage) => runAdminPositiveAcceptance(context, markStage));
}

export async function adminAuthRoleSessionImpersonationAcceptance(context) {
  return runCaseWithDiagnostics((markStage) =>
    runRoleSessionImpersonationAcceptance(context, markStage),
  );
}

export async function adminAuthNormalDenialAcceptance(context) {
  return runCaseWithDiagnostics((markStage) => runNormalDenialAcceptance(context, markStage));
}

export {
  createUserFixture,
  findUserRow,
  openAdminUsersViaNavigation,
  openRowMenu,
  sessionCount,
  userState,
};

export const extraCases = [
  {
    name: "admin-auth-contract",
    run: adminAuthContractAcceptance,
  },
  {
    name: "admin-auth-admin-positive",
    run: adminAuthAdminPositiveAcceptance,
  },
  {
    name: "admin-auth-role-session-impersonation",
    run: adminAuthRoleSessionImpersonationAcceptance,
  },
  {
    name: "admin-auth-normal-denial",
    run: adminAuthNormalDenialAcceptance,
  },
];
