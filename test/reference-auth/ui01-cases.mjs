/**
 * UI-01 browser acceptance for the real apps/web Auth and organization flows.
 *
 * These cases are loaded through --extra-case, so the existing twelve P1 core
 * cases and the harness isolation/cleanup contract stay unchanged. They use
 * the real login form, team UI, Better Auth endpoints, isolated PG16 data, and
 * Playwright browser. Synthetic HTTP failures are injected only in the browser
 * to exercise recovery states; no product test route or mocked session exists.
 */

/* global document, getComputedStyle, URL */

import { randomUUID } from "node:crypto";
import { setTimeout as delay } from "node:timers/promises";

const UI_TIMEOUT_MS = 30_000;
const OTP_TIMEOUT_MS = 30_000;

function assert(condition, message) {
  if (!condition) {
    const error = new Error(message);
    error.name = "UI01Assertion";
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

function failureSource(cause) {
  return cause?.name === "TimeoutError"
    ? "TimeoutError"
    : cause?.name === "UI01Assertion"
      ? "UI01Assertion"
      : "Error";
}

async function runCaseWithDiagnostics(operation) {
  let stage = "bootstrap";
  try {
    return await operation((nextStage) => {
      stage = nextStage;
    });
  } catch (cause) {
    if (cause?.ui01StageFailure === true) throw cause;
    const error = new Error(`ui01 ${stage} failed`);
    error.name = `UI01-${stage}-${failureSource(cause)}`;
    error.cause = cause;
    Object.defineProperty(error, "ui01StageFailure", { value: true });
    throw error;
  }
}

function uniqueEmail(label) {
  return `${label}-${randomUUID().slice(0, 12)}@reference-auth.example.invalid`;
}

function uniqueTeamName(label) {
  return `${label}-${randomUUID().slice(0, 8)}`;
}

async function loginWithOtp(
  context,
  email,
  { nextPath = "/", label = "identity", mobile = false } = {},
) {
  const browserContext = await context.newBrowserContext({ label, mobile });
  const page = await context.openPage(browserContext);
  const before = context.inbox.sequence;

  await page.goto(`/login?next=${encodeURIComponent(nextPath)}`, {
    waitUntil: "domcontentloaded",
  });
  const emailInput = page.getByLabel("邮箱地址", { exact: true });
  await emailInput.waitFor({ state: "visible", timeout: UI_TIMEOUT_MS });
  const loginPanel = emailInput.locator("xpath=ancestor::form[1]");
  await emailInput.fill(email);
  await loginPanel.getByRole("button", { name: "发送验证码", exact: true }).click();

  const mail = await context.inbox.waitFor({
    to: email,
    kind: "otp",
    after: before,
    timeoutMs: OTP_TIMEOUT_MS,
  });
  assert(/^\d{6}$/.test(mail.otp ?? ""), "The OTP mail did not contain a six-digit code");

  await loginPanel.getByLabel("验证码").fill(mail.otp);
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

async function listOrganizations(context, browserContext) {
  const response = await context.apiRequest(browserContext, "/api/auth/organization/list", {
    method: "GET",
  });
  assert(response.status === 200, "Organization list did not complete successfully");
  const payload = response.json?.organizations ?? response.json?.data ?? response.json;
  assert(Array.isArray(payload), "Organization list response has an unexpected shape");
  return payload;
}

async function organizationByName(context, browserContext, name) {
  return await waitUntil(async () => {
    const organizations = await listOrganizations(context, browserContext);
    return organizations.find((organization) => organization.name === name) ?? null;
  });
}

async function createTeamViaUi(context, browserContext, page, name) {
  await page.goto("/dashboard/team?create=1", { waitUntil: "domcontentloaded" });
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

async function activeSession(context, organizationId) {
  const state = await context.queryTeamState(organizationId);
  return state.sessions.at(0) ?? null;
}

function dashboardSidebar(page, { mobile = false } = {}) {
  return page.locator(
    mobile
      ? '[data-slot="sidebar"][data-mobile="true"]'
      : '[data-slot="sidebar"]:not([data-mobile="true"])',
  );
}

async function assertVisibleWithPositiveBox(locator, label) {
  await locator.waitFor({ state: "visible", timeout: 5_000 });
  const box = await locator.boundingBox();
  assert(box && box.width > 0 && box.height > 0, `${label} has no visible layout box`);
  const display = await locator.evaluate((element) => getComputedStyle(element).display);
  assert(display !== "none", `${label} is hidden by its computed display`);
}

function buttonByAriaLabel(scope, accessibleName) {
  return scope.locator(`button[aria-label=${JSON.stringify(accessibleName)}]`);
}

async function assertVisibleBackgroundControl(locator, accessibleName, label) {
  await waitUntil(
    async () => {
      if ((await locator.getAttribute("aria-label")) !== accessibleName) return false;
      const box = await locator.boundingBox();
      return Boolean(box && box.width > 0 && box.height > 0);
    },
    { timeoutMs: UI_TIMEOUT_MS },
  );
  await assertVisibleWithPositiveBox(locator, label);
}

async function assertDesktopSidebarComposition(page) {
  const sidebar = dashboardSidebar(page);
  await assertVisibleWithPositiveBox(sidebar, "Desktop sidebar wrapper");
  await assertVisibleWithPositiveBox(
    sidebar.locator('[data-slot="sidebar-container"]'),
    "Desktop sidebar container",
  );
  await assertVisibleWithPositiveBox(
    sidebar.locator('[data-slot="sidebar-inner"]'),
    "Desktop sidebar content",
  );
}

async function assertHeaderResponsiveState(page, { mobile }) {
  const header = page.getByRole("banner");
  await header.waitFor({ state: "visible", timeout: UI_TIMEOUT_MS });

  const loginEntries = header.getByRole("button", {
    name: "登录",
    exact: true,
    includeHidden: true,
  });
  const visibility = await waitUntil(async () => {
    const states = await loginEntries.evaluateAll((elements) =>
      elements.map((element) => {
        const box = element.getBoundingClientRect();
        return box.width > 0 && box.height > 0 && getComputedStyle(element).visibility !== "hidden";
      }),
    );
    return states.length === 2 ? states : null;
  });
  assert(
    visibility.filter(Boolean).length === 1,
    `Header login controls did not expose exactly one responsive variant at ${mobile ? "390px" : "1440px"}`,
  );

  const mobileMenu = header.getByRole("button", {
    name: "打开导航菜单",
    exact: true,
    includeHidden: true,
  });
  await mobileMenu.waitFor({
    state: mobile ? "visible" : "hidden",
    timeout: UI_TIMEOUT_MS,
  });
}

async function openTriggerAssociatedMenu(page, trigger, label) {
  await trigger.waitFor({ state: "visible", timeout: UI_TIMEOUT_MS });
  const triggerId = (await trigger.getAttribute("id"))?.trim();
  assert(triggerId, `${label} trigger is missing a stable DOM id`);
  const triggerById = page.locator(`[id=${JSON.stringify(triggerId)}]`);
  await trigger.click();

  const triggerState = await waitUntil(async () => {
    const state = await triggerById.evaluate((element) => ({
      id: element.id.trim(),
      controls: element.getAttribute("aria-controls")?.trim() ?? "",
      expanded: element.getAttribute("aria-expanded"),
    }));
    return state.expanded === "true" && state.id && state.controls ? state : null;
  });

  const menu = page.locator(`[role="menu"][id=${JSON.stringify(triggerState.controls)}]`);
  await menu.waitFor({ state: "visible", timeout: UI_TIMEOUT_MS });
  const relation = await menu.evaluate((element) => {
    const labelledBy = (element.getAttribute("aria-labelledby") ?? "")
      .trim()
      .split(/\s+/)
      .filter(Boolean);
    return {
      id: element.id,
      labelledBy,
      missingLabelledByIds: labelledBy.filter((id) => !document.getElementById(id)),
    };
  });
  assert(
    relation.id === triggerState.controls,
    `${label} popup id did not match the current trigger aria-controls`,
  );
  assert(
    relation.labelledBy.includes(triggerState.id),
    `${label} popup aria-labelledby did not reference the current trigger id`,
  );
  assert(
    relation.missingLabelledByIds.length === 0,
    `${label} popup aria-labelledby referenced missing elements`,
  );

  const namedMenuIds = await waitUntil(async () => {
    const currentTriggerState = await triggerById.evaluate((element) => ({
      id: element.id.trim(),
      controls: element.getAttribute("aria-controls")?.trim() ?? "",
      expanded: element.getAttribute("aria-expanded"),
      accessibleName: element.getAttribute("aria-label")?.trim() ?? "",
    }));
    if (
      currentTriggerState.expanded !== "true" ||
      currentTriggerState.id !== triggerState.id ||
      currentTriggerState.controls !== triggerState.controls ||
      !currentTriggerState.accessibleName
    ) {
      return null;
    }
    const ids = await page
      .getByRole("menu", { name: currentTriggerState.accessibleName, exact: true })
      .evaluateAll((elements) => elements.map((element) => element.id));
    return ids.includes(triggerState.controls) ? ids : null;
  });
  assert(namedMenuIds.length === 1, `${label} popup did not expose one non-empty accessible name`);
  return { menu, trigger: triggerById, relation };
}

async function openMobileNavigationMenu(page) {
  const header = page.getByRole("banner");
  const trigger = header.getByRole("button", { name: "打开导航菜单", exact: true });
  return await openTriggerAssociatedMenu(page, trigger, "Mobile navigation");
}

async function openSidebarWhenMobile(page, mobile) {
  if (!mobile) return;
  const sidebar = dashboardSidebar(page, { mobile: true });
  if (await sidebar.isVisible().catch(() => false)) {
    await assertVisibleWithPositiveBox(sidebar, "Mobile sidebar sheet");
    return;
  }
  await page.locator('button[data-sidebar="trigger"]').click();
  await assertVisibleWithPositiveBox(sidebar, "Mobile sidebar sheet");
}

async function openWorkspaceSwitcher(page, { mobile = false } = {}) {
  await openSidebarWhenMobile(page, mobile);
  const sidebar = dashboardSidebar(page, { mobile });
  if (!mobile) await assertDesktopSidebarComposition(page);
  const trigger = sidebar.locator('button[data-sidebar="menu-button"][aria-label^="工作区："]');
  await trigger.waitFor({ state: "visible", timeout: UI_TIMEOUT_MS });
  const { menu } = await openTriggerAssociatedMenu(page, trigger, "Workspace");
  return { menu, sidebar, trigger };
}

async function openDashboardSidebarAccountMenu(page, email, { mobile = false } = {}) {
  await openSidebarWhenMobile(page, mobile);
  const sidebar = dashboardSidebar(page, { mobile });
  const accountButton = buttonByAriaLabel(sidebar, `${email} 的账户菜单`);
  await accountButton.waitFor({ state: "visible", timeout: UI_TIMEOUT_MS });
  const { menu } = await openTriggerAssociatedMenu(page, accountButton, "Sidebar account");
  return { accountButton, menu };
}

async function injectHttpFailure(browserContext, pathPattern, status, { delayMs = 0 } = {}) {
  await browserContext.route(pathPattern, async (route) => {
    if (delayMs > 0) await delay(delayMs);
    await route.fulfill({
      status,
      contentType: "application/json",
      body: JSON.stringify({
        code: status === 401 ? "UNAUTHORIZED" : status === 403 ? "FORBIDDEN" : "SYNTHETIC",
        message: "Synthetic browser acceptance failure",
      }),
    });
  });
  return async () => {
    await browserContext.unroute(pathPattern);
  };
}

async function injectForwardedResponseDrop(browserContext, pathPattern) {
  const handler = async (route) => {
    if (route.request().method() !== "POST") {
      await route.continue();
      return;
    }
    await route.fetch();
    await route.abort("failed");
  };
  await browserContext.route(pathPattern, handler);
  return async () => {
    await browserContext.unroute(pathPattern, handler);
  };
}

async function injectTeamActionFailure(browserContext) {
  const pathPattern = "**/*";
  const handler = async (route) => {
    const request = route.request();
    const pathname = new URL(request.url()).pathname;
    if (
      request.method() === "POST" &&
      /\/dashboard\/team\/?$/.test(pathname) &&
      request.headers()["next-action"]
    ) {
      await route.fulfill({
        status: 500,
        contentType: "text/plain",
        body: "Synthetic browser acceptance failure",
      });
      return;
    }
    await route.continue();
  };
  await browserContext.route(pathPattern, handler);
  return async () => {
    await browserContext.unroute(pathPattern, handler);
  };
}

async function assertNoHorizontalOverflow(page, label) {
  const metrics = await page.evaluate(() => ({
    clientWidth: document.documentElement.clientWidth,
    scrollWidth: document.documentElement.scrollWidth,
  }));
  assert(
    metrics.scrollWidth <= metrics.clientWidth + 1,
    `${label} has horizontal overflow: ${metrics.scrollWidth}/${metrics.clientWidth}`,
  );
}

async function focusWithKeyboard(page, target, maxTabs = 40) {
  await page.evaluate(() => document.activeElement?.blur());
  for (let index = 0; index < maxTabs; index += 1) {
    await page.keyboard.press("Tab");
    if (await target.evaluate((element) => element === document.activeElement)) return;
  }
  throw new Error("Target control was not reachable with Tab");
}

async function assertNoPageErrors(page) {
  const errors = page.__referenceAuthErrors ?? [];
  assert(errors.length === 0, "The browser reported an uncaught page error");
}

const desktopCreateAndSignOut = {
  name: "UI-01 desktop create/set-active/sign-out recovery",
  async run(context) {
    const ownerEmail = uniqueEmail("ui01-desktop-owner");
    const owner = await loginWithOtp(context, ownerEmail, {
      nextPath: "/dashboard/team?create=1",
      label: "ui01-desktop-owner",
    });
    const { page, browserContext, user } = owner;
    const teamName = uniqueTeamName("ui01-desktop");

    await page.goto("/dashboard/team?create=1", { waitUntil: "domcontentloaded" });
    await assertDesktopSidebarComposition(page);
    const input = page.getByLabel("团队名称");
    await input.waitFor({ state: "visible", timeout: UI_TIMEOUT_MS });
    await input.fill(teamName);

    const removeFailure = await injectHttpFailure(
      browserContext,
      "**/api/auth/organization/set-active",
      500,
    );
    await page.getByRole("button", { name: "创建团队", exact: true }).click();
    const activationAlert = page.getByRole("alert").filter({
      hasText: "团队已创建，但工作区未能打开",
    });
    await activationAlert.waitFor({ state: "visible", timeout: UI_TIMEOUT_MS });

    const organizationsAfterFailure = await listOrganizations(context, browserContext);
    assert(
      organizationsAfterFailure.filter((organization) => organization.name === teamName).length ===
        1,
      "A failed activation duplicated the confirmed team creation",
    );

    await removeFailure();
    await activationAlert.getByRole("button", { name: "重试打开团队", exact: true }).click();
    await page.waitForURL((url) => !url.searchParams.has("create"), {
      timeout: UI_TIMEOUT_MS,
    });
    await page.getByText("成员与席位", { exact: true }).waitFor({
      state: "visible",
      timeout: UI_TIMEOUT_MS,
    });

    const organization = await organizationByName(context, browserContext, teamName);
    assert(organization?.id, "The activated team could not be resolved");
    assert(
      (await activeSession(context, organization.id))?.activeOrganizationId === organization.id,
      "The retry did not activate the existing team",
    );

    const removeSessionReadFailure = await injectHttpFailure(
      browserContext,
      "**/api/auth/get-session",
      500,
    );
    const {
      menu: sessionFailureMenu,
      sidebar,
      trigger: workspaceTrigger,
    } = await openWorkspaceSwitcher(page);
    const sessionReadAlert = sessionFailureMenu.getByRole("alert").filter({
      hasText: "加载工作区失败",
    });
    await sessionReadAlert.waitFor({ state: "visible", timeout: UI_TIMEOUT_MS });
    await assertVisibleBackgroundControl(
      buttonByAriaLabel(sidebar, `${ownerEmail} 的账户菜单`),
      `${ownerEmail} 的账户菜单`,
      "Sidebar account control",
    );
    await assertVisibleBackgroundControl(
      workspaceTrigger,
      "工作区：工作区不可用",
      "Workspace trigger",
    );
    assert(
      (await sessionFailureMenu
        .getByRole("menuitem", { name: "个人", exact: true })
        .getAttribute("aria-current")) === null,
      "A failed session read incorrectly marked the personal workspace as current",
    );

    await removeSessionReadFailure();
    await sessionReadAlert.getByRole("menuitem", { name: "重试", exact: true }).click();
    await assertVisibleBackgroundControl(
      workspaceTrigger,
      `工作区：${teamName}`,
      "Recovered workspace trigger",
    );
    await page.keyboard.press("Escape");
    await sessionFailureMenu.waitFor({ state: "hidden", timeout: UI_TIMEOUT_MS });

    const removeSwitchFailure = await injectHttpFailure(
      browserContext,
      "**/api/auth/organization/set-active",
      500,
    );
    const { menu: switchMenu } = await openWorkspaceSwitcher(page);
    await switchMenu.getByRole("menuitem", { name: "个人", exact: true }).click();
    const switchAlert = switchMenu.getByRole("alert").filter({
      hasText: "暂时无法确认工作区是否已切换",
    });
    await switchAlert.waitFor({ state: "visible", timeout: UI_TIMEOUT_MS });
    assert(
      (await activeSession(context, organization.id))?.activeOrganizationId === organization.id,
      "A failed workspace switch changed the active organization",
    );

    await removeSwitchFailure();
    await switchAlert.getByRole("menuitem", { name: "重试", exact: true }).click();
    await waitUntil(async () => {
      const session = await activeSession(context, organization.id);
      return session?.activeOrganizationId === null;
    });
    await switchMenu.waitFor({ state: "hidden", timeout: UI_TIMEOUT_MS });
    await assertVisibleBackgroundControl(
      workspaceTrigger,
      "工作区：个人",
      "Workspace trigger after successful switch to personal",
    );
    const { menu: personalWorkspaceMenu } = await openWorkspaceSwitcher(page);
    await personalWorkspaceMenu.getByRole("menuitem", { name: teamName, exact: true }).click();
    await waitUntil(async () => {
      const session = await activeSession(context, organization.id);
      return session?.activeOrganizationId === organization.id;
    });
    await page.getByText("成员与席位", { exact: true }).waitFor({
      state: "visible",
      timeout: UI_TIMEOUT_MS,
    });

    const removeSignOutFailure = await injectHttpFailure(
      browserContext,
      "**/api/auth/sign-out",
      500,
    );
    const { menu: accountMenu } = await openDashboardSidebarAccountMenu(page, ownerEmail);
    await accountMenu.getByRole("menuitem", { name: "退出", exact: true }).click();
    const signOutAlert = accountMenu.getByRole("alert").filter({
      hasText: "暂时无法确认退出结果",
    });
    await signOutAlert.waitFor({ state: "visible", timeout: UI_TIMEOUT_MS });
    assert(
      new URL(page.url()).pathname.includes("/dashboard/team"),
      "A failed sign-out navigated away from the signed-in page",
    );
    assert(
      (await activeSession(context, organization.id))?.activeOrganizationId === organization.id,
      "A failed sign-out changed the current workspace",
    );

    await removeSignOutFailure();
    await signOutAlert.getByRole("menuitem", { name: "重试", exact: true }).click();
    await page.waitForURL((url) => !url.pathname.includes("/dashboard/team"), {
      timeout: UI_TIMEOUT_MS,
    });
    await assertNoHorizontalOverflow(page, "desktop public page after sign-out");
    assert(user?.id, "OTP login did not persist the owner identity");
    await assertNoPageErrors(page);
  },
};

const desktopKeyboardAndSessionFailure = {
  name: "UI-01 keyboard/labels and session-check recovery",
  async run(context) {
    const browserContext = await context.newBrowserContext({ label: "ui01-keyboard" });
    const page = await context.openPage(browserContext);
    const removeSessionFailure = await injectHttpFailure(
      browserContext,
      "**/api/auth/get-session",
      500,
    );

    await page.goto("/login", { waitUntil: "domcontentloaded" });
    const sessionAlert = page.getByRole("alert").filter({
      hasText: "无法检查登录状态",
    });
    await sessionAlert.waitFor({ state: "visible", timeout: UI_TIMEOUT_MS });
    assert(
      (await page.getByLabel("邮箱地址", { exact: true }).count()) === 0,
      "A failed session check was incorrectly rendered as a signed-out login form",
    );

    await removeSessionFailure();
    await sessionAlert.getByRole("button", { name: "重新检查", exact: true }).click();
    const email = page.getByLabel("邮箱地址", { exact: true });
    await email.waitFor({ state: "visible", timeout: UI_TIMEOUT_MS });
    const otp = page.getByLabel("验证码");

    await assertHeaderResponsiveState(page, { mobile: false });
    assert(await email.getAttribute("autocomplete"), "Email autocomplete attribute is missing");
    assert(await otp.getAttribute("inputmode"), "OTP inputmode attribute is missing");
    assert(await otp.getAttribute("autocomplete"), "OTP autocomplete attribute is missing");
    await focusWithKeyboard(page, email);
    await page.keyboard.press("Tab");
    assert(
      await otp.evaluate((element) => element === document.activeElement),
      "Tab did not move from email to OTP",
    );
    await page.keyboard.press("Shift+Tab");
    assert(
      await email.evaluate((element) => element === document.activeElement),
      "Shift+Tab did not return from OTP to email",
    );

    await assertNoHorizontalOverflow(page, "desktop login");

    const mobileContext = await context.newBrowserContext({
      label: "ui01-mobile-login",
      mobile: true,
    });
    const mobilePage = await context.openPage(mobileContext);
    await mobilePage.goto("/login", { waitUntil: "domcontentloaded" });
    await mobilePage.getByLabel("邮箱地址", { exact: true }).waitFor({
      state: "visible",
      timeout: UI_TIMEOUT_MS,
    });
    await assertHeaderResponsiveState(mobilePage, { mobile: true });
    await assertNoHorizontalOverflow(mobilePage, "390px login");
    const { menu: mobileNavigationMenu } = await openMobileNavigationMenu(mobilePage);
    await mobileNavigationMenu.getByText("语言", { exact: true }).waitFor({
      state: "visible",
      timeout: UI_TIMEOUT_MS,
    });
    await mobileNavigationMenu.getByText("主题", { exact: true }).waitFor({
      state: "visible",
      timeout: UI_TIMEOUT_MS,
    });
    await assertNoPageErrors(page);
    await assertNoPageErrors(mobilePage);
  },
};

const mobileInviteAndSwitch = {
  name: "UI-01 390px invite/seats and workspace switching",
  async run(context) {
    const ownerEmail = uniqueEmail("ui01-mobile-owner");
    const owner = await loginWithOtp(context, ownerEmail, {
      nextPath: "/dashboard/team?create=1",
      label: "ui01-mobile-owner",
      mobile: true,
    });
    const { page, browserContext, user } = owner;
    const viewport = page.viewportSize();
    assert(
      viewport?.width === 390,
      `Mobile invite case expected a 390px viewport, got ${viewport?.width}px`,
    );
    const teamName = uniqueTeamName("ui01-mobile");
    const organization = await createTeamViaUi(context, browserContext, page, teamName);

    await context.createTeamSubscription({
      organizationId: organization.id,
      userId: user.id,
      planId: "team-monthly",
    });
    await page.reload({ waitUntil: "domcontentloaded" });

    const inviteEmail = uniqueEmail("ui01-mobile-invitee");
    const emailField = page.getByLabel("受邀人邮箱");
    await emailField.waitFor({ state: "visible", timeout: UI_TIMEOUT_MS });
    assert(
      await page.getByRole("combobox", { name: "受邀人角色", exact: true }).isVisible(),
      "Invite-role selector is missing an accessible name",
    );
    await emailField.fill(inviteEmail);
    const before = context.inbox.sequence;
    let inviteRequests = 0;
    page.on("request", (request) => {
      if (
        request.method() === "POST" &&
        request.url().includes("/api/auth/organization/invite-member")
      ) {
        inviteRequests += 1;
      }
    });
    const removeRefreshFailure = await injectTeamActionFailure(browserContext);
    await page.getByRole("button", { name: "邀请", exact: true }).click();
    const staleAlert = page.getByRole("alert").filter({
      hasText: "操作已成功，但页面刷新失败",
    });
    await staleAlert.waitFor({ state: "visible", timeout: UI_TIMEOUT_MS });
    assert(inviteRequests === 1, "Invite did not execute exactly once");
    assert(
      await emailField.isDisabled(),
      "Invite stayed enabled after a confirmed invite and failed refresh",
    );
    assert(
      await page.getByRole("button", { name: "邀请", exact: true }).isDisabled(),
      "Invite submit stayed enabled after a confirmed invite",
    );

    await removeRefreshFailure();
    await staleAlert.getByRole("button", { name: "刷新", exact: true }).click();
    await context.inbox.waitFor({
      to: inviteEmail,
      kind: "invitation",
      after: before,
      timeoutMs: UI_TIMEOUT_MS,
    });
    await page.getByText(inviteEmail, { exact: true }).waitFor({
      state: "visible",
      timeout: UI_TIMEOUT_MS,
    });
    await page.getByText("1/5 席位", { exact: true }).waitFor({
      state: "visible",
      timeout: UI_TIMEOUT_MS,
    });
    assert(inviteRequests === 1, "Recovery retried the confirmed invite");

    let orgReadRequests = 0;
    page.on("request", (request) => {
      if (
        request.method() === "GET" &&
        request.url().includes("/api/auth/organization/get-full-organization")
      ) {
        orgReadRequests += 1;
      }
    });
    const orgReadFailureEmail = uniqueEmail("ui01-mobile-org-read");
    await emailField.fill(orgReadFailureEmail);
    const removeOrgReadFailure = await injectHttpFailure(
      browserContext,
      "**/api/auth/organization/get-full-organization*",
      500,
      { delayMs: 250 },
    );
    const orgReadRequestsBeforeMutation = orgReadRequests;
    await page.getByRole("button", { name: "邀请", exact: true }).click();
    await staleAlert.waitFor({ state: "visible", timeout: UI_TIMEOUT_MS });
    assert(inviteRequests === 2, "The organization-read failure retried the confirmed invite");
    assert(
      orgReadRequests > orgReadRequestsBeforeMutation,
      "The organization-read failure did not exercise the active-organization read",
    );
    assert(
      await emailField.isDisabled(),
      "Invite unlocked when the confirmed invite's organization read failed",
    );

    const orgReadRequestsBeforeRecovery = orgReadRequests;
    await staleAlert.getByRole("button", { name: "刷新", exact: true }).click();
    await staleAlert.waitFor({ state: "hidden", timeout: UI_TIMEOUT_MS });
    await waitUntil(() => orgReadRequests > orgReadRequestsBeforeRecovery);
    await staleAlert.waitFor({ state: "visible", timeout: UI_TIMEOUT_MS });
    await page.getByText("成员与席位", { exact: true }).waitFor({
      state: "visible",
      timeout: UI_TIMEOUT_MS,
    });
    assert(
      await emailField.isDisabled(),
      "A repeated organization-read failure unlocked the confirmed invite",
    );
    assert(inviteRequests === 2, "A repeated read failure retried the confirmed invite");

    await removeOrgReadFailure();
    await staleAlert.getByRole("button", { name: "刷新", exact: true }).click();
    await page.getByText(orgReadFailureEmail, { exact: true }).waitFor({
      state: "visible",
      timeout: UI_TIMEOUT_MS,
    });
    assert(inviteRequests === 2, "Organization-read recovery retried the confirmed invite");
    const invitedTeamState = await context.queryTeamState(organization.id);
    assert(
      invitedTeamState.invitations.filter(
        (invitation) =>
          invitation.email === inviteEmail || invitation.email === orgReadFailureEmail,
      ).length === 2,
      "Organization-read recovery did not preserve both confirmed invitations",
    );

    const { menu: personalWorkspaceMenu } = await openWorkspaceSwitcher(page, { mobile: true });
    await personalWorkspaceMenu.getByRole("menuitem", { name: "个人", exact: true }).click();
    await waitUntil(async () => {
      const session = await activeSession(context, organization.id);
      return session?.activeOrganizationId === null;
    });

    const { menu: teamWorkspaceMenu } = await openWorkspaceSwitcher(page, { mobile: true });
    await teamWorkspaceMenu.getByRole("menuitem", { name: teamName, exact: true }).click();
    await waitUntil(async () => {
      const session = await activeSession(context, organization.id);
      return session?.activeOrganizationId === organization.id;
    });

    await page.getByText("成员与席位", { exact: true }).waitFor({
      state: "visible",
      timeout: UI_TIMEOUT_MS,
    });
    await assertNoHorizontalOverflow(page, "390px team dashboard");
    await assertNoPageErrors(page);
  },
};

async function runInvitationActivationAndLeave(context, markStage) {
  markStage("owner-login");
  const ownerEmail = uniqueEmail("ui01-invite-owner");
  const owner = await loginWithOtp(context, ownerEmail, {
    nextPath: "/dashboard/team?create=1",
    label: "ui01-invite-owner",
  });
  markStage("owner-create-team");
  const teamName = uniqueTeamName("ui01-invite");
  const organization = await createTeamViaUi(context, owner.browserContext, owner.page, teamName);

  markStage("team-subscription");
  const subscription = await context.createTeamSubscription({
    organizationId: organization.id,
    userId: owner.user.id,
    planId: "team-monthly",
  });
  assert(
    subscription.plan_id === "team-monthly",
    "The synthetic team subscription did not use the team-monthly plan",
  );
  markStage("owner-team-ready");
  await owner.page.reload({ waitUntil: "domcontentloaded" });
  await owner.page.getByText("1/5 席位", { exact: true }).waitFor({
    state: "visible",
    timeout: UI_TIMEOUT_MS,
  });

  markStage("invitee-login");
  const inviteeEmail = uniqueEmail("ui01-invite-accept");
  const invitation = await context.insertInvitation({
    organizationId: organization.id,
    inviterId: owner.user.id,
    email: inviteeEmail,
  });
  const invitee = await loginWithOtp(context, inviteeEmail, {
    nextPath: `/accept-invitation/${invitation.id}`,
    label: "ui01-invite-accept",
  });
  const { page, browserContext, user: inviteeUser } = invitee;

  let acceptRequests = 0;
  page.on("request", (request) => {
    if (
      request.method() === "POST" &&
      request.url().includes("/api/auth/organization/accept-invitation")
    ) {
      acceptRequests += 1;
    }
  });

  markStage("accept-confirm");
  const removeActivationFailure = await injectHttpFailure(
    browserContext,
    "**/api/auth/organization/set-active",
    500,
  );
  await page.getByRole("button", { name: "接受邀请", exact: true }).click();
  const activationAlert = page.getByRole("alert").filter({
    hasText: "邀请已接受，但团队工作区未能打开",
  });
  await activationAlert.waitFor({ state: "visible", timeout: UI_TIMEOUT_MS });

  let state = await context.queryTeamState(organization.id);
  assert(
    state.members.some((member) => member.userId === inviteeUser.id),
    "The accepted invitation did not create the member",
  );
  assert(
    state.invitations.find((entry) => entry.id === invitation.id)?.status === "accepted",
    "The accepted invitation was not persisted",
  );
  assert(acceptRequests === 1, "Accept did not execute exactly once");
  assert(
    await page.getByRole("button", { name: "拒绝", exact: true }).isDisabled(),
    "Decline stayed available after the invitation was already accepted",
  );

  markStage("accept-retry");
  await removeActivationFailure();
  const [acceptActivationResult] = await Promise.all([
    page.waitForResponse(
      (response) => {
        if (response.request().method() !== "POST") return false;
        return new URL(response.url()).pathname === "/api/auth/organization/set-active";
      },
      { timeout: UI_TIMEOUT_MS },
    ),
    activationAlert.getByRole("button", { name: "重试打开团队", exact: true }).click(),
  ]);
  assert(acceptActivationResult.ok(), "The accepted invitation retry did not activate the team");
  await page.getByText("成员与席位", { exact: true }).waitFor({
    state: "visible",
    timeout: UI_TIMEOUT_MS,
  });
  const activatedSession = await waitUntil(async () => {
    const [session] = await context.db`
        select active_organization_id
        from session
        where user_id = ${inviteeUser.id}
        order by id
        limit 1
      `;
    return session?.active_organization_id === organization.id ? session : null;
  });
  assert(
    activatedSession.active_organization_id === organization.id,
    "Team activation was not persisted",
  );
  assert(acceptRequests === 1, "Activation retry repeated the confirmed acceptance");

  markStage("leave-confirm");
  let leaveRequests = 0;
  page.on("request", (request) => {
    if (request.method() === "POST" && request.url().includes("/api/auth/organization/leave")) {
      leaveRequests += 1;
    }
  });
  const removeLeaveActivationFailure = await injectHttpFailure(
    browserContext,
    "**/api/auth/organization/set-active",
    500,
  );
  const selfRow = page.locator("li").filter({ hasText: inviteeEmail }).first();
  await selfRow.waitFor({ state: "visible", timeout: UI_TIMEOUT_MS });
  await selfRow.getByRole("button", { name: "离开团队", exact: true }).click();
  const leaveDialog = page.getByRole("alertdialog");
  await leaveDialog.waitFor({ state: "visible", timeout: UI_TIMEOUT_MS });
  await leaveDialog.getByRole("button", { name: "离开", exact: true }).click();

  const leaveAlert = page.getByRole("alert").filter({
    hasText: "已离开团队，但个人工作区未能打开",
  });
  await leaveAlert.waitFor({ state: "visible", timeout: UI_TIMEOUT_MS });
  assert(
    (await page.getByText("成员与席位", { exact: true }).count()) === 0,
    "Confirmed self-leave recovery restored the unavailable member card",
  );
  assert(
    (await page.getByRole("button", { name: "邀请", exact: true }).count()) === 0,
    "Confirmed self-leave recovery exposed team invitation controls",
  );
  state = await context.queryTeamState(organization.id);
  assert(
    !state.members.some((member) => member.userId === inviteeUser.id),
    "The leave mutation was not persisted before activation recovery",
  );
  assert(leaveRequests === 1, "Leave did not execute exactly once");
  // Membership is invalidated server-side on leave, so the self member row
  // (and its leave control) must disappear — not stay as a disabled stale
  // sensitive row. The recovery entry must survive the membership loss.
  await waitUntil(async () => {
    const leaveButton = page.getByRole("button", { name: "离开团队", exact: true });
    return (await leaveButton.count()) === 0;
  });
  const leaveRecoveryButton = page.getByRole("button", {
    name: "重试打开个人工作区",
    exact: true,
  });
  await leaveRecoveryButton.waitFor({ state: "visible", timeout: UI_TIMEOUT_MS });
  assert(
    (await leaveRecoveryButton.count()) === 1,
    "The self-leave recovery entry was not unique across the page",
  );

  markStage("leave-retry-in-flight");
  await removeLeaveActivationFailure();
  const leaveActivationPath = "**/api/auth/organization/set-active";
  let leaveActivationRetries = 0;
  let releaseLeaveActivation;
  const leaveActivationGate = new Promise((resolve) => {
    releaseLeaveActivation = resolve;
  });
  const delayLeaveActivation = async (route) => {
    if (route.request().method() !== "POST") {
      await route.continue();
      return;
    }
    leaveActivationRetries += 1;
    await leaveActivationGate;
    await route.continue();
  };
  let leaveActivationRouteInstalled = false;
  let leaveActivationSettlement;
  let leaveActivationOperationError = null;
  let leaveActivationCleanupError = null;
  try {
    await browserContext.route(leaveActivationPath, delayLeaveActivation);
    leaveActivationRouteInstalled = true;
    leaveActivationSettlement = page
      .waitForResponse(
        (response) => {
          if (response.request().method() !== "POST") return false;
          return new URL(response.url()).pathname === "/api/auth/organization/set-active";
        },
        { timeout: UI_TIMEOUT_MS },
      )
      .then(
        (response) => ({ response, error: null }),
        (error) => ({ response: null, error }),
      );
    await leaveRecoveryButton.click();
    await waitUntil(() => leaveActivationRetries === 1);
    await waitUntil(() => leaveRecoveryButton.isDisabled());
    assert(
      (await leaveRecoveryButton.count()) === 1,
      "The in-flight activation retry did not keep one recovery control",
    );
    assert(
      leaveActivationRetries === 1,
      "Activation retry issued duplicate set-active requests while pending",
    );
    assert(leaveRequests === 1, "Activation retry repeated the confirmed leave");
  } catch (error) {
    leaveActivationOperationError = error;
    throw error;
  } finally {
    releaseLeaveActivation();
    if (leaveActivationRouteInstalled) {
      try {
        await browserContext.unroute(leaveActivationPath, delayLeaveActivation);
      } catch (cleanupError) {
        leaveActivationCleanupError = cleanupError;
        if (leaveActivationOperationError) {
          Object.defineProperty(leaveActivationOperationError, "leaveActivationCleanupFailure", {
            value: cleanupError,
          });
        }
      }
    }
  }
  if (leaveActivationCleanupError) throw leaveActivationCleanupError;

  markStage("leave-retry-response");
  const { response: leaveActivationResult, error: leaveActivationError } =
    await leaveActivationSettlement;
  if (leaveActivationError) throw leaveActivationError;
  assert(leaveActivationResult.ok(), "The personal workspace retry did not complete successfully");
  await waitUntil(async () => {
    const [session] = await context.db`
        select active_organization_id
        from session
        where user_id = ${inviteeUser.id}
        order by id
        limit 1
      `;
    return session?.active_organization_id === null;
  });

  markStage("leave-final-personal-page");
  await page.getByText("当前处于个人工作区", { exact: false }).waitFor({
    state: "visible",
    timeout: UI_TIMEOUT_MS,
  });
  const { menu: finalWorkspaceMenu, trigger: finalWorkspaceTrigger } =
    await openWorkspaceSwitcher(page);
  await assertVisibleBackgroundControl(
    finalWorkspaceTrigger,
    "工作区：个人",
    "Workspace trigger after personal recovery",
  );
  await page.keyboard.press("Escape");
  await finalWorkspaceMenu.waitFor({ state: "hidden", timeout: UI_TIMEOUT_MS });
  assert(leaveActivationRetries === 1, "Activation retry issued duplicate set-active requests");
  assert(leaveRequests === 1, "Activation retry repeated the confirmed leave");
  assert(acceptRequests === 1, "Acceptance recovery replayed the confirmed accept request");
  markStage("page-errors");
  await assertNoPageErrors(page);
}

const invitationActivationAndLeave = {
  name: "UI-01 accept/leave retry only unfinished activation",
  run(context) {
    return runCaseWithDiagnostics((markStage) =>
      runInvitationActivationAndLeave(context, markStage),
    );
  },
};

const organizationPermissionRecovery = {
  name: "UI-01 organization list 403 and 401 stay distinct",
  async run(context) {
    const ownerEmail = uniqueEmail("ui01-permission-owner");
    const owner = await loginWithOtp(context, ownerEmail, {
      nextPath: "/dashboard/team?create=1",
      label: "ui01-permission-owner",
    });
    const { page, browserContext } = owner;
    const teamName = uniqueTeamName("ui01-permission");
    await createTeamViaUi(context, browserContext, page, teamName);

    const removeForbidden = await injectHttpFailure(
      browserContext,
      "**/api/auth/organization/list",
      403,
    );
    await page.reload({ waitUntil: "domcontentloaded" });
    const { menu: forbiddenMenu, trigger: forbiddenWorkspaceTrigger } =
      await openWorkspaceSwitcher(page);
    const forbiddenAlert = forbiddenMenu.getByRole("alert").filter({
      hasText: "无法访问组织",
    });
    await forbiddenAlert.waitFor({ state: "visible", timeout: UI_TIMEOUT_MS });
    await assertVisibleBackgroundControl(
      forbiddenWorkspaceTrigger,
      "工作区：工作区不可用",
      "Workspace trigger after organization 403",
    );
    assert(
      (await forbiddenMenu
        .getByRole("menuitem", { name: "个人", exact: true })
        .getAttribute("aria-current")) === null,
      "An organization-list failure incorrectly marked the personal workspace as current",
    );
    assert(
      (await forbiddenMenu.getByRole("menuitem", { name: teamName, exact: true }).count()) === 0,
      "An unreadable organization list was rendered as known workspace entries",
    );
    assert(
      new URL(page.url()).pathname.includes("/dashboard/team"),
      "An organization 403 incorrectly removed the global session",
    );

    await removeForbidden();
    await forbiddenAlert.getByRole("menuitem", { name: "重试", exact: true }).click();
    await assertVisibleBackgroundControl(
      forbiddenWorkspaceTrigger,
      `工作区：${teamName}`,
      "Recovered workspace trigger after organization 403",
    );
    assert(
      (await forbiddenMenu
        .getByRole("menuitem", { name: teamName, exact: true })
        .getAttribute("aria-current")) === "true",
      "Recovering the organization list did not restore the current-workspace marker",
    );
    await page.getByText("暂无团队订阅", { exact: true }).waitFor({
      state: "visible",
      timeout: UI_TIMEOUT_MS,
    });

    const removeUnauthorized = await injectHttpFailure(
      browserContext,
      "**/api/auth/organization/list",
      401,
    );
    await page.reload({ waitUntil: "domcontentloaded" });
    const { menu: expiredMenu, trigger: expiredWorkspaceTrigger } =
      await openWorkspaceSwitcher(page);
    const expiredAlert = expiredMenu.getByRole("alert").filter({
      hasText: "登录会话已失效",
    });
    await expiredAlert.waitFor({ state: "visible", timeout: UI_TIMEOUT_MS });
    await assertVisibleBackgroundControl(
      expiredWorkspaceTrigger,
      "工作区：工作区不可用",
      "Workspace trigger after organization 401",
    );
    assert(
      (await expiredMenu
        .getByRole("menuitem", { name: "个人", exact: true })
        .getAttribute("aria-current")) === null,
      "A 401 organization-list failure incorrectly marked the personal workspace as current",
    );
    await expiredAlert
      .getByRole("menuitem", { name: "重新登录", exact: true })
      .waitFor({ state: "visible", timeout: UI_TIMEOUT_MS });
    await removeUnauthorized();
    await assertNoPageErrors(page);
  },
};

const firstDashboardSessionFailureAndUnknownSignOut = {
  name: "UI-01 first dashboard session failure and unknown sign-out",
  async run(context) {
    const email = uniqueEmail("ui01-dashboard-first-failure");
    const { page, browserContext, user } = await loginWithOtp(context, email, {
      nextPath: "/",
      label: "ui01-dashboard-first-failure",
    });

    const removeFirstSessionFailure = await injectHttpFailure(
      browserContext,
      "**/api/auth/get-session",
      500,
    );
    await page.goto("/dashboard", { waitUntil: "domcontentloaded" });
    const {
      menu: firstFailureMenu,
      sidebar,
      trigger: firstFailureWorkspaceTrigger,
    } = await openWorkspaceSwitcher(page);
    const firstFailureAlert = firstFailureMenu.getByRole("alert").filter({
      hasText: "加载工作区失败",
    });
    await firstFailureAlert.waitFor({ state: "visible", timeout: UI_TIMEOUT_MS });
    await assertVisibleBackgroundControl(
      firstFailureWorkspaceTrigger,
      "工作区：工作区不可用",
      "Workspace trigger after first session failure",
    );
    assert(
      (await buttonByAriaLabel(sidebar, `${email} 的账户菜单`).count()) === 0,
      "A first failed session read rendered an unconfirmed account identity",
    );

    await removeFirstSessionFailure();
    await firstFailureAlert.getByRole("menuitem", { name: "重试", exact: true }).click();
    await assertVisibleBackgroundControl(
      firstFailureWorkspaceTrigger,
      "工作区：个人",
      "Recovered workspace trigger after first session failure",
    );
    await page.keyboard.press("Escape");
    await firstFailureMenu.waitFor({ state: "hidden", timeout: UI_TIMEOUT_MS });

    let signOutRequests = 0;
    page.on("request", (request) => {
      if (request.method() === "POST" && request.url().includes("/api/auth/sign-out")) {
        signOutRequests += 1;
      }
    });
    const removeDroppedSignOutResponse = await injectForwardedResponseDrop(
      browserContext,
      "**/api/auth/sign-out",
    );
    const { accountButton, menu: accountMenu } = await openDashboardSidebarAccountMenu(page, email);
    await accountMenu.getByRole("menuitem", { name: "退出", exact: true }).click();
    const unknownSignOutAlert = accountMenu.getByRole("alert").filter({
      hasText: "暂时无法确认退出结果",
    });
    await unknownSignOutAlert.waitFor({ state: "visible", timeout: UI_TIMEOUT_MS });
    assert(signOutRequests === 1, "Unknown sign-out did not reach the server exactly once");

    const sessionAfterDroppedResponse = await context.apiRequest(
      browserContext,
      "/api/auth/get-session",
      { method: "GET" },
    );
    assert(
      sessionAfterDroppedResponse.status === 200 && sessionAfterDroppedResponse.json === null,
      "The forwarded sign-out did not revoke the server session",
    );
    await assertVisibleBackgroundControl(
      firstFailureWorkspaceTrigger,
      "工作区：工作区不可用",
      "Workspace trigger after dropped sign-out response",
    );
    await assertVisibleBackgroundControl(
      accountButton,
      `${email} 的账户菜单`,
      "Sidebar account control after dropped sign-out response",
    );
    assert(
      new URL(page.url()).pathname.includes("/dashboard"),
      "An unconfirmed sign-out incorrectly navigated as though it had succeeded",
    );

    await removeDroppedSignOutResponse();
    await unknownSignOutAlert.getByRole("menuitem", { name: "重试", exact: true }).click();
    await page.waitForURL((url) => !url.pathname.includes("/dashboard"), {
      timeout: UI_TIMEOUT_MS,
    });
    assert(signOutRequests === 2, "Sign-out recovery did not retry exactly once");
    assert(user?.id, "OTP login did not persist the recovering identity");
    await assertNoPageErrors(page);
  },
};

export const extraCases = [
  desktopCreateAndSignOut,
  firstDashboardSessionFailureAndUnknownSignOut,
  desktopKeyboardAndSessionFailure,
  mobileInviteAndSwitch,
  invitationActivationAndLeave,
  organizationPermissionRecovery,
];
