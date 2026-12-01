import assert from "node:assert/strict";
import { fork } from "node:child_process";
import { randomUUID } from "node:crypto";
import { appendFileSync } from "node:fs";
import { writeFile } from "node:fs/promises";
import { createServer } from "node:net";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import test from "node:test";
import { pathToFileURL } from "node:url";
import postgres from "postgres";
import { configuration } from "../gate.mjs";
import { exerciseStdoutChild } from "./observability-stdout-harness.mjs";

async function origin() {
  const reservation = createServer();
  await new Promise((resolve) => reservation.listen(0, "127.0.0.1", resolve));
  const port = reservation.address().port;
  await new Promise((resolve) => reservation.close(resolve));
  return `http://127.0.0.1:${port}`;
}

async function networkProbe() {
  let hits = 0;
  const server = createServer((socket) => {
    hits += 1;
    socket.end();
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const port = server.address().port;
  return {
    base: `http://127.0.0.1:${port}`,
    get hits() {
      return hits;
    },
    close: () =>
      new Promise((resolve, reject) =>
        server.close((error) => (error ? reject(error) : resolve())),
      ),
  };
}

async function launch() {
  const base = await origin();
  const child = fork("./server.mjs", [], {
    env: { ...process.env, SAMPLE_AUTH_ORIGIN: base, NODE_ENV: "production" },
    stdio: ["ignore", "pipe", "pipe", "ipc"],
  });
  const mailbox = new Map();
  const snapshotWaiters = [];
  const emissions = [];
  let latestSnapshot;
  let isReady = false;
  child.on("message", (message) => {
    if (message?.type === "ready") isReady = true;
    if (message?.type === "otp") mailbox.set(message.email, message.otp);
    if (message?.type === "snapshot" || message?.type === "shutdown-complete") {
      latestSnapshot = message.snapshot;
      snapshotWaiters.shift()?.(message.snapshot);
    }
  });
  let stdoutBuffer = "";
  child.stdout.on("data", (chunk) => {
    appendFileSync(join(process.env.SAMPLE_AUTH_EVIDENCE, "browser-server.log"), chunk);
    stdoutBuffer += chunk.toString();
    const lines = stdoutBuffer.split("\n");
    stdoutBuffer = lines.pop() ?? "";
    for (const line of lines) {
      try {
        const record = JSON.parse(line);
        if (record?.kind === "sample-auth.observation") emissions.push(record);
      } catch {
        // Next and custom-server diagnostics share stdout with the JSON sink.
      }
    }
  });
  child.stderr.on("data", (chunk) =>
    appendFileSync(join(process.env.SAMPLE_AUTH_EVIDENCE, "browser-server.log"), chunk),
  );
  const exited = new Promise((resolve) =>
    child.once("exit", (code, signal) => resolve({ code, signal })),
  );
  try {
    for (let attempt = 0; attempt < 400; attempt++) {
      if (isReady || child.exitCode !== null || child.signalCode) break;
      await delay(50);
    }
    assert.equal(isReady, true, "real server did not become ready");
  } catch (error) {
    if (child.exitCode === null && !child.signalCode) child.kill("SIGKILL");
    await exited;
    throw error;
  }

  async function snapshot(timeoutMs = 3000) {
    return await Promise.race([
      new Promise((resolve) => {
        snapshotWaiters.push(resolve);
        child.send({ type: "snapshot" });
      }),
      delay(timeoutMs, undefined, { ref: false }).then(() => {
        throw new Error("observation snapshot timed out");
      }),
    ]);
  }

  let stopPromise;
  return {
    base,
    mailbox,
    emissions,
    snapshot,
    get latestSnapshot() {
      return latestSnapshot;
    },
    stop() {
      stopPromise ??= (async () => {
        if (child.exitCode === null && !child.signalCode) child.send({ type: "shutdown" });
        const result = await Promise.race([
          exited,
          delay(15000, undefined, { ref: false }).then(() => null),
        ]);
        if (!result) {
          child.kill("SIGKILL");
          await exited;
          throw new Error("browser server did not close its resources");
        }
        for (let attempt = 0; attempt < 40 && !latestSnapshot; attempt++) await delay(25);
        return result;
      })();
      return stopPromise;
    },
  };
}

async function waitFor(condition, message, timeoutMs = 10000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (await condition()) return;
    await delay(50);
  }
  throw new Error(message);
}

async function waitForMailbox(server, email) {
  const deadline = Date.now() + 5000;
  while (Date.now() < deadline) {
    const otp = server.mailbox.get(email);
    if (otp) {
      server.mailbox.delete(email);
      return otp;
    }
    await delay(25);
  }
  throw new Error("Synthetic OTP inbox timed out");
}

async function hardenNetwork(context, serverBase) {
  const allowedOrigin = new URL(serverBase).origin;
  await context.route("**/*", async (route) => {
    const url = new URL(route.request().url());
    if ((url.protocol === "http:" || url.protocol === "https:") && url.origin !== allowedOrigin) {
      await route.abort("blockedbyclient");
      return;
    }
    await route.continue();
  });
  if (typeof context.routeWebSocket === "function") {
    await context.routeWebSocket("**/*", async (webSocket) => {
      const url = new URL(webSocket.url());
      url.protocol = url.protocol === "wss:" ? "https:" : "http:";
      if (url.origin !== allowedOrigin) {
        await webSocket.close({ code: 1008, reason: "off-origin-blocked" });
        return;
      }
      webSocket.connectToServer();
    });
  }
}

async function assertNoHorizontalOverflow(page, label) {
  assert.equal(
    await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
    true,
    `${label} must not overflow horizontally`,
  );
}

function textbox(page, name) {
  return page.getByRole("textbox", { name, exact: true });
}

async function assertWorkspaceButton(button, active) {
  const pressed = active ? "true" : "false";
  await waitFor(
    async () =>
      (await button.getAttribute("aria-pressed")) === pressed &&
      (await button.isDisabled()) === active,
    `workspace button did not become ${active ? "active" : "inactive"}`,
  );
}

async function login(page, server, email) {
  await textbox(page, "邮箱").fill(email);
  await page.getByRole("button", { name: "发送验证码", exact: true }).click();
  const otp = await waitForMailbox(server, email);
  await textbox(page, "验证码").fill(otp);
  await page.getByRole("button", { name: "登录或创建账号", exact: true }).click();
  await page.getByRole("heading", { name: email, exact: true }).waitFor();
}

async function clearSignInFields(page) {
  await textbox(page, "邮箱").fill("");
  await textbox(page, "验证码").fill("");
  assert.equal(await textbox(page, "邮箱").inputValue(), "");
  assert.equal(await textbox(page, "验证码").inputValue(), "");
}

test("installed default stdout sink drops a closed read end without disrupting work", async () => {
  const readable = await exerciseStdoutChild();
  assert.equal(readable.records.filter((record) => record.label === "server.start").length, 2);

  const closed = await exerciseStdoutChild({ closeReadEnd: true });
  assert.equal(closed.records.length, 0);
});

test(
  "published Auth organization fixture passes real desktop and mobile browser flows",
  { timeout: 120000 },
  async () => {
    const modulePath = process.env.SAMPLE_AUTH_PLAYWRIGHT_MODULE;
    const executablePath = process.env.SAMPLE_AUTH_BROWSER_EXECUTABLE;
    assert.ok(modulePath, "SAMPLE_AUTH_PLAYWRIGHT_MODULE_REQUIRED");
    assert.ok(executablePath, "SAMPLE_AUTH_BROWSER_EXECUTABLE_REQUIRED");
    const { chromium } = await import(pathToFileURL(modulePath).href);
    const config = configuration();
    let sql;
    let probe;
    let server;
    let browser;
    let desktop;
    let mobile;
    try {
      sql = postgres(config.url, { max: 1 });
      probe = await networkProbe();
      server = await launch();
      browser = await chromium.launch({ executablePath, headless: true });
      desktop = await browser.newContext({
        viewport: { width: 1440, height: 960 },
        locale: "zh-CN",
      });
      mobile = await browser.newContext({
        viewport: { width: 390, height: 844 },
        isMobile: true,
        hasTouch: true,
        locale: "zh-CN",
      });
      await Promise.all([hardenNetwork(desktop, server.base), hardenNetwork(mobile, server.base)]);
      const pageA = await desktop.newPage();
      const pageB = await mobile.newPage();
      const suffix = randomUUID().slice(0, 8);
      const emailA = `browser-a-${suffix}@sample.invalid`;
      const emailB = `browser-b-${suffix}@sample.invalid`;
      const organizationName = `浏览器组织 ${suffix}`;
      let organizationId;

      let releaseSession;
      const sessionGate = new Promise((resolve) => {
        releaseSession = resolve;
      });
      const delayedSession = async (route) => {
        await sessionGate;
        await route.continue();
      };
      await pageA.route("**/api/auth/get-session", delayedSession);
      await pageA.goto(server.base);
      await pageA.getByRole("heading", { name: "加载中", exact: true }).waitFor();
      assert.equal(await pageA.locator("main").getAttribute("aria-busy"), "true");
      releaseSession();
      await pageA.getByRole("heading", { name: "邮箱验证码登录或注册" }).waitFor();
      await pageA.unroute("**/api/auth/get-session", delayedSession);
      assert.equal(await pageA.locator("main").getAttribute("aria-busy"), "false");
      assert.equal(await textbox(pageA, "验证码").inputValue(), "");
      await textbox(pageA, "邮箱").focus();
      await pageA.keyboard.press("Tab");
      assert.equal(
        await pageA.evaluate(() => document.activeElement?.textContent?.trim()),
        "发送验证码",
      );
      assert.equal(
        await pageA.evaluate(() => getComputedStyle(document.activeElement).outlineStyle),
        "solid",
      );
      await pageA.keyboard.press("Shift+Tab");
      assert.equal(await pageA.evaluate(() => document.activeElement?.id), "email");
      const rawSdkError = "raw-sensitive-sdk-error";
      let failedSessionChecks = 0;
      const returnSessionError = async (route) => {
        failedSessionChecks++;
        await route.fulfill({
          status: 503,
          contentType: "application/json",
          body: JSON.stringify({
            code: "FIXTURE_SESSION_UNAVAILABLE",
            message: rawSdkError,
          }),
        });
      };
      await pageA.route("**/api/auth/get-session", returnSessionError);
      await pageA.reload();
      await pageA
        .getByText("暂时无法确认登录状态，请检查网络连接后重试。", { exact: true })
        .waitFor();
      await pageA.getByRole("button", { name: "重新检查会话", exact: true }).waitFor();
      assert.equal(failedSessionChecks, 1);
      assert.equal((await pageA.locator("body").textContent()).includes(rawSdkError), false);
      await pageA.unroute("**/api/auth/get-session", returnSessionError);
      await pageA.getByRole("button", { name: "重新检查会话", exact: true }).click();
      await pageA.getByRole("heading", { name: "邮箱验证码登录或注册" }).waitFor();
      const blockedHttp = await pageA.evaluate(async (target) => {
        try {
          await fetch(target);
          return false;
        } catch {
          return true;
        }
      }, probe.base);
      assert.equal(blockedHttp, true, "a different loopback origin must be blocked");
      const blockedWebSocket = await pageA.evaluate(
        (target) =>
          new Promise((resolve) => {
            const socket = new WebSocket(target.replace(/^http:/, "ws:"));
            socket.onopen = () => resolve(false);
            socket.onerror = () => resolve(true);
            setTimeout(() => resolve(true), 1000);
          }),
        probe.base,
      );
      assert.equal(blockedWebSocket, true, "a different loopback WebSocket must be blocked");
      assert.equal(probe.hits, 0, "off-origin probe must not receive a connection");
      await clearSignInFields(pageA);
      await pageA.screenshot({
        path: join(process.env.SAMPLE_AUTH_EVIDENCE, "desktop-signed-out.png"),
        fullPage: true,
      });

      await textbox(pageA, "邮箱").fill("not-an-email");
      await pageA.getByRole("button", { name: "发送验证码", exact: true }).click();
      await pageA.getByText("请输入有效的邮箱地址。", { exact: true }).waitFor();
      assert.equal(await textbox(pageA, "邮箱").getAttribute("aria-invalid"), "true");
      assert.equal(await textbox(pageA, "邮箱").getAttribute("aria-describedby"), "email-error");

      await textbox(pageA, "邮箱").fill(emailA);
      const networkFailure = async (route) => route.abort("failed");
      await pageA.route("**/api/auth/email-otp/send-verification-otp", networkFailure);
      await pageA.getByRole("button", { name: "发送验证码", exact: true }).click();
      await pageA.getByText("网络连接失败，请检查连接后重试。", { exact: true }).waitFor();
      await pageA.unroute("**/api/auth/email-otp/send-verification-otp", networkFailure);

      let otpRequests = 0;
      let notifyOtpRequestStarted;
      const otpRequestStarted = new Promise((resolve) => {
        notifyOtpRequestStarted = resolve;
      });
      let releaseOtpRequest;
      const otpRequestGate = new Promise((resolve) => {
        releaseOtpRequest = resolve;
      });
      const delayedOtp = async (route) => {
        otpRequests++;
        notifyOtpRequestStarted();
        await otpRequestGate;
        await route.continue();
      };
      let firstOtp;
      await pageA.route("**/api/auth/email-otp/send-verification-otp", delayedOtp);
      try {
        try {
          const sendButton = pageA.getByRole("button", {
            name: "发送验证码",
            exact: true,
          });
          const box = await sendButton.boundingBox();
          assert.ok(box);
          await pageA.mouse.dblclick(box.x + box.width / 2, box.y + box.height / 2);
          await otpRequestStarted;
          const pendingSendButton = pageA.getByRole("button", {
            name: "正在发送…",
            exact: true,
          });
          await pendingSendButton.waitFor();
          assert.equal(await pendingSendButton.isDisabled(), true);
          assert.equal(otpRequests, 1);
        } finally {
          releaseOtpRequest();
        }
        firstOtp = await waitForMailbox(server, emailA);
        await pageA.getByText("验证码已发送。请查看本轮合成收件箱。", { exact: true }).waitFor();
        assert.equal(otpRequests, 1);
      } finally {
        releaseOtpRequest();
        await pageA.unroute("**/api/auth/email-otp/send-verification-otp", delayedOtp);
      }

      await textbox(pageA, "验证码").fill("12");
      await pageA.getByRole("button", { name: "登录或创建账号", exact: true }).click();
      await pageA.getByText("请输入 6 位数字验证码。", { exact: true }).waitFor();
      assert.equal(await textbox(pageA, "验证码").getAttribute("aria-invalid"), "true");
      assert.equal(await textbox(pageA, "验证码").getAttribute("aria-describedby"), "otp-error");

      const incorrectOtp = firstOtp === "000000" ? "000001" : "000000";
      await textbox(pageA, "验证码").fill(incorrectOtp);
      await pageA.getByRole("button", { name: "登录或创建账号", exact: true }).click();
      await pageA.getByText("登录失败，请确认验证码后重试。", { exact: true }).waitFor();
      assert.notEqual(firstOtp, incorrectOtp);
      await pageA.getByRole("button", { name: "发送验证码", exact: true }).click();
      const validOtp = await waitForMailbox(server, emailA);
      await textbox(pageA, "验证码").fill(validOtp);
      await pageA.getByRole("button", { name: "登录或创建账号", exact: true }).click();
      await pageA.getByRole("heading", { name: emailA, exact: true }).waitFor();

      await pageA.getByRole("button", { name: "创建组织", exact: true }).click();
      await pageA.getByText("组织名称至少需要 2 个字符。", { exact: true }).waitFor();
      await textbox(pageA, "组织名称").fill(organizationName);
      await pageA.getByRole("button", { name: "创建组织", exact: true }).click();
      const organizationButton = pageA.getByRole("button", { name: new RegExp(organizationName) });
      await organizationButton.waitFor();
      [organizationId] = await sql`
        select id from organization where name=${organizationName} and slug like 'sample-%'
      `.then((rows) => rows.map((row) => row.id));
      assert.ok(organizationId);
      const createdPersonalWorkspace = pageA.getByRole("button", {
        name: /个人.*仅当前账号/,
      });
      await assertWorkspaceButton(organizationButton, true);
      await createdPersonalWorkspace.click();
      await pageA.getByText("已切换到个人工作区。", { exact: true }).waitFor();
      await assertWorkspaceButton(createdPersonalWorkspace, true);
      await assertWorkspaceButton(organizationButton, false);
      await organizationButton.click();
      await pageA.getByText("已切换到组织工作区。", { exact: true }).waitFor();
      await assertWorkspaceButton(organizationButton, true);
      await assertWorkspaceButton(createdPersonalWorkspace, false);

      const refreshResponses = [];
      const observeRefreshResponse = (response) => {
        const path = new URL(response.url()).pathname;
        if (path === "/api/auth/organization/list" || path === "/api/workspace") {
          refreshResponses.push({ path, status: response.status() });
        }
      };
      pageA.on("response", observeRefreshResponse);
      try {
        const failOrganizationListTransiently = async (route) => {
          await route.fulfill({
            status: 503,
            contentType: "application/json",
            body: JSON.stringify({
              code: "FIXTURE_ORGANIZATION_LIST_UNAVAILABLE",
              message: rawSdkError,
            }),
          });
        };
        await pageA.route("**/api/auth/organization/list", failOrganizationListTransiently);
        try {
          const responseStart = refreshResponses.length;
          await pageA.getByRole("button", { name: "刷新会话与工作区", exact: true }).click();
          await pageA
            .getByText("暂时无法确认工作区状态，请检查网络连接后重试。", { exact: true })
            .waitFor();
          await pageA.getByRole("button", { name: "重新检查会话", exact: true }).waitFor();
          await waitFor(
            () =>
              refreshResponses
                .slice(responseStart)
                .some(
                  (item) => item.path === "/api/auth/organization/list" && item.status === 503,
                ) &&
              refreshResponses
                .slice(responseStart)
                .some((item) => item.path === "/api/workspace" && item.status === 200),
            "organization/list failure did not preserve the successful workspace response",
          );
          const failedRefresh = refreshResponses.slice(responseStart);
          assert.equal(
            failedRefresh.find((item) => item.path === "/api/auth/organization/list")?.status,
            503,
          );
          assert.equal(failedRefresh.find((item) => item.path === "/api/workspace")?.status, 200);
          assert.equal(await pageA.getByRole("heading", { name: emailA }).count(), 0);
          assert.equal(await pageA.getByText(organizationName, { exact: true }).count(), 0);
          await textbox(pageA, "邮箱").waitFor();
          assert.equal((await pageA.locator("body").textContent()).includes(rawSdkError), false);
        } finally {
          await pageA.unroute("**/api/auth/organization/list", failOrganizationListTransiently);
        }
        await pageA.getByRole("button", { name: "重新检查会话", exact: true }).click();
        await pageA.getByRole("heading", { name: emailA, exact: true }).waitFor();
        await pageA.getByRole("definition").filter({ hasText: organizationName }).waitFor();
        await pageA.getByText("会话与工作区已刷新。", { exact: true }).waitFor();

        const failWorkspaceTransiently = async (route) => {
          await route.fulfill({
            status: 429,
            contentType: "application/json",
            body: JSON.stringify({
              code: "FIXTURE_WORKSPACE_UNAVAILABLE",
              message: rawSdkError,
            }),
          });
        };
        await pageA.route("**/api/workspace", failWorkspaceTransiently);
        try {
          const responseStart = refreshResponses.length;
          await pageA.getByRole("button", { name: "刷新会话与工作区", exact: true }).click();
          await pageA
            .getByText("暂时无法确认工作区状态，请检查网络连接后重试。", { exact: true })
            .waitFor();
          await pageA.getByRole("button", { name: "重新检查会话", exact: true }).waitFor();
          await waitFor(
            () =>
              refreshResponses
                .slice(responseStart)
                .some(
                  (item) => item.path === "/api/auth/organization/list" && item.status === 200,
                ) &&
              refreshResponses
                .slice(responseStart)
                .some((item) => item.path === "/api/workspace" && item.status === 429),
            "workspace failure did not preserve the successful organization/list response",
          );
          const failedRefresh = refreshResponses.slice(responseStart);
          assert.equal(
            failedRefresh.find((item) => item.path === "/api/auth/organization/list")?.status,
            200,
          );
          assert.equal(failedRefresh.find((item) => item.path === "/api/workspace")?.status, 429);
          assert.equal(await pageA.getByRole("heading", { name: emailA }).count(), 0);
          assert.equal(await pageA.getByText(organizationName, { exact: true }).count(), 0);
          await textbox(pageA, "邮箱").waitFor();
          assert.equal((await pageA.locator("body").textContent()).includes(rawSdkError), false);
        } finally {
          await pageA.unroute("**/api/workspace", failWorkspaceTransiently);
        }
        await pageA.getByRole("button", { name: "重新检查会话", exact: true }).click();
        await pageA.getByRole("heading", { name: emailA, exact: true }).waitFor();
        await pageA.getByRole("definition").filter({ hasText: organizationName }).waitFor();
        await pageA.getByText("会话与工作区已刷新。", { exact: true }).waitFor();
      } finally {
        pageA.off("response", observeRefreshResponse);
      }

      await pageA.reload();
      await pageA.getByRole("heading", { name: emailA, exact: true }).waitFor();
      await pageA.getByRole("definition").filter({ hasText: organizationName }).waitFor();
      const failSessionNetwork = async (route) => route.abort("failed");
      await pageA.route("**/api/auth/get-session", failSessionNetwork);
      await pageA.getByRole("button", { name: "刷新会话与工作区", exact: true }).click();
      await pageA
        .getByText("暂时无法确认登录状态，请检查网络连接后重试。", { exact: true })
        .waitFor();
      await pageA.getByRole("button", { name: "重新检查会话", exact: true }).waitFor();
      await pageA.unroute("**/api/auth/get-session", failSessionNetwork);
      await pageA.getByRole("button", { name: "重新检查会话", exact: true }).click();
      await pageA.getByRole("heading", { name: emailA, exact: true }).waitFor();
      await pageA.getByRole("definition").filter({ hasText: organizationName }).waitFor();
      const personalWorkspace = pageA.getByRole("button", {
        name: /个人.*仅当前账号/,
      });
      const restoredOrganization = pageA.getByRole("button", {
        name: new RegExp(organizationName),
      });
      await assertWorkspaceButton(restoredOrganization, true);
      await assertWorkspaceButton(personalWorkspace, false);
      await personalWorkspace.click();
      await pageA.getByText("已切换到个人工作区。", { exact: true }).waitFor();
      await assertWorkspaceButton(personalWorkspace, true);
      await assertWorkspaceButton(restoredOrganization, false);
      await restoredOrganization.click();
      await pageA.getByText("已切换到组织工作区。", { exact: true }).waitFor();
      await assertWorkspaceButton(restoredOrganization, true);
      await assertWorkspaceButton(personalWorkspace, false);

      let signOutRequests = 0;
      const failFirstSignOut = async (route) => {
        signOutRequests++;
        if (signOutRequests === 1) {
          await route.fulfill({
            status: 503,
            contentType: "application/json",
            body: JSON.stringify({
              code: "FIXTURE_SIGN_OUT_UNAVAILABLE",
              message: rawSdkError,
            }),
          });
          return;
        }
        await route.continue();
      };
      await pageA.route("**/api/auth/sign-out", failFirstSignOut);
      await pageA.getByRole("button", { name: "退出登录", exact: true }).click();
      await pageA.getByText("退出请求未完成，服务端退出尚未确认。", { exact: true }).waitFor();
      await pageA.getByRole("button", { name: "重试退出", exact: true }).waitFor();
      assert.equal(signOutRequests, 1);
      assert.equal((await pageA.locator("body").textContent()).includes(rawSdkError), false);
      await pageA.getByRole("button", { name: "重试退出", exact: true }).click();
      await pageA.getByText("已退出登录。", { exact: true }).waitFor();
      assert.equal(signOutRequests, 2);
      await pageA.unroute("**/api/auth/sign-out", failFirstSignOut);
      await pageA.getByRole("heading", { name: "邮箱验证码登录或注册" }).waitFor();
      assert.equal(await pageA.getByText(emailA, { exact: true }).count(), 0);
      await login(pageA, server, emailA);

      await pageB.goto(server.base);
      await pageB.getByRole("heading", { name: "邮箱验证码登录或注册" }).waitFor();
      await clearSignInFields(pageB);
      await pageB.screenshot({
        path: join(process.env.SAMPLE_AUTH_EVIDENCE, "mobile-signed-out.png"),
        fullPage: true,
      });
      await login(pageB, server, emailB);
      assert.equal(
        await pageB.getByRole("button", { name: new RegExp(organizationName) }).count(),
        0,
      );
      const deniedSwitch = await pageB.evaluate(async (targetOrganization) => {
        const switchResponse = await fetch("/api/auth/organization/set-active", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ organizationId: targetOrganization }),
        });
        const workspaceResponse = await fetch(
          `/api/workspace?organizationId=${encodeURIComponent(targetOrganization)}`,
        );
        return { switchStatus: switchResponse.status, workspaceStatus: workspaceResponse.status };
      }, organizationId);
      assert.notEqual(deniedSwitch.switchStatus, 200);
      assert.equal(deniedSwitch.workspaceStatus, 403);
      await pageB.getByRole("button", { name: "刷新会话与工作区", exact: true }).click();
      await pageB.getByText("会话与工作区已刷新。", { exact: true }).waitFor();
      await pageB.getByRole("definition").filter({ hasText: "个人" }).waitFor();
      assert.equal(
        await pageB.getByRole("button", { name: new RegExp(organizationName) }).count(),
        0,
      );
      await assertNoHorizontalOverflow(pageB, "signed-in mobile viewport");
      await pageB.screenshot({
        path: join(process.env.SAMPLE_AUTH_EVIDENCE, "mobile-signed-in.png"),
        fullPage: true,
      });

      const invitation = await pageA.evaluate(
        async ({ email, organizationId: targetOrganization }) => {
          const response = await fetch("/api/auth/organization/invite-member", {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({
              email,
              role: "member",
              organizationId: targetOrganization,
            }),
          });
          return { status: response.status, body: await response.json() };
        },
        { email: emailB, organizationId },
      );
      assert.equal(invitation.status, 200);
      const accepted = await pageB.evaluate(async (invitationId) => {
        const response = await fetch("/api/auth/organization/accept-invitation", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ invitationId }),
        });
        return response.status;
      }, invitation.body.id);
      assert.equal(accepted, 200);
      await pageB.reload();
      await pageB.getByRole("heading", { name: emailB, exact: true }).waitFor();
      const mobileOrganization = pageB.getByRole("button", {
        name: new RegExp(organizationName),
      });
      const mobilePersonalWorkspace = pageB.getByRole("button", {
        name: /个人.*仅当前账号/,
      });
      await mobileOrganization.waitFor();
      if ((await mobileOrganization.getAttribute("aria-pressed")) === "true") {
        await assertWorkspaceButton(mobileOrganization, true);
        await mobilePersonalWorkspace.click();
        await pageB.getByText("已切换到个人工作区。", { exact: true }).waitFor();
      }
      await assertWorkspaceButton(mobilePersonalWorkspace, true);
      await assertWorkspaceButton(mobileOrganization, false);
      await mobileOrganization.click();
      await pageB.getByText("已切换到组织工作区。", { exact: true }).waitFor();
      await assertWorkspaceButton(mobileOrganization, true);
      await assertWorkspaceButton(mobilePersonalWorkspace, false);
      await assertNoHorizontalOverflow(pageB, "organization mobile viewport");

      const [userA] = await sql`select id from "user" where email=${emailA}`;
      const [userB] = await sql`select id from "user" where email=${emailB}`;
      assert.ok(userA?.id);
      assert.ok(userB?.id);
      await sql`delete from member where organization_id=${organizationId} and user_id=${userB.id}`;
      await pageB.getByRole("button", { name: "刷新会话与工作区", exact: true }).click();
      await pageB.getByText("会话与工作区已刷新。", { exact: true }).waitFor();
      assert.equal(
        await pageB.getByRole("button", { name: new RegExp(organizationName) }).count(),
        0,
      );
      await pageB.getByRole("definition").filter({ hasText: "个人" }).waitFor();

      await sql`update "user" set banned=true where id=${userA.id}`;
      await pageA.getByRole("button", { name: "刷新会话与工作区", exact: true }).click();
      await pageA.getByRole("heading", { name: "邮箱验证码登录或注册" }).waitFor();
      assert.equal(await pageA.getByText(organizationName, { exact: true }).count(), 0);
      await sql`update "user" set banned=false where id=${userA.id}`;
      await login(pageA, server, emailA);
      await sql`delete from session where user_id=${userA.id}`;
      await pageA.getByRole("button", { name: "刷新会话与工作区", exact: true }).click();
      await pageA.getByRole("heading", { name: "邮箱验证码登录或注册" }).waitFor();
      assert.equal(await pageA.getByText(emailA, { exact: true }).count(), 0);

      assert.equal(await textbox(pageA, "组织名称").count(), 0);
      await clearSignInFields(pageA);
      await pageA.screenshot({
        path: join(process.env.SAMPLE_AUTH_EVIDENCE, "desktop-organization-cleared.png"),
        fullPage: true,
      });

      const beforeStop = await server.snapshot();
      const requiredLabels = [
        "startup.compatibility_check",
        "database.compatibility_check",
        "request.auth",
        "request.workspace",
        "runtime.database.setup",
        "runtime.authentication.setup",
      ];
      for (const label of requiredLabels)
        assert.ok(
          beforeStop.observed.some((item) => item.label === label && item.count > 0),
          `missing observation ${label}`,
        );
      for (const label of requiredLabels)
        assert.ok(
          server.emissions.some(
            (item) =>
              item.schemaVersion === 1 &&
              item.kind === "sample-auth.observation" &&
              item.label === label &&
              item.count > 0,
          ),
          `missing structured output ${label}`,
        );
      assert.ok(beforeStop.observed.find((item) => item.label === "request.auth").errorCount > 0);
      assert.equal(JSON.stringify(beforeStop).match(/https?:|cookie|otp|session_token/), null);
      assert.equal(
        JSON.stringify(server.emissions).match(/https?:|cookie|otp|session_token/),
        null,
      );
      await writeFile(
        join(process.env.SAMPLE_AUTH_EVIDENCE, "browser-observation.json"),
        JSON.stringify(beforeStop, null, 2),
      );
      await clearSignInFields(pageA);
      await pageA.screenshot({
        path: join(process.env.SAMPLE_AUTH_EVIDENCE, "desktop-signed-out-cleared.png"),
        fullPage: true,
      });
    } finally {
      try {
        if (probe) await probe.close();
        await Promise.all([desktop?.close(), mobile?.close()]);
      } finally {
        try {
          if (browser) await browser.close();
          if (server) {
            const stopped = await server.stop();
            assert.equal(stopped.code, 0, "browser server must exit cleanly");
            assert.ok(server.latestSnapshot, "shutdown observation snapshot must be delivered");
            for (const label of [
              "runtime.database.stop",
              "runtime.database.close",
              "runtime.authentication.stop",
              "runtime.authentication.close",
              "server.stop",
            ])
              assert.ok(
                server.latestSnapshot.observed.some(
                  (item) => item.label === label && item.count > 0 && item.errorCount === 0,
                ),
                `missing clean shutdown observation ${label}`,
              );
            for (const label of [
              "runtime.database.stop",
              "runtime.database.close",
              "runtime.authentication.stop",
              "runtime.authentication.close",
              "server.stop",
            ])
              assert.ok(
                server.emissions.some(
                  (item) => item.label === label && item.count > 0 && item.errorCount === 0,
                ),
                `missing structured shutdown observation ${label}`,
              );
          }
        } finally {
          if (sql) await sql.end();
        }
      }
    }
  },
);
