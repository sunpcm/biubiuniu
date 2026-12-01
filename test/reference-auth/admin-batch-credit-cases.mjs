/** Real admin batch credit grants through the reference application UI. */
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { setTimeout as delay } from "node:timers/promises";

import { createUserFixture } from "./admin-auth-cases.mjs";

const TIMEOUT = 30_000;
const CREDITS_PATH = "/dashboard/admin/credits";
const GRANT = /^(赠送积分|Grant credits)$/;
const GRANT_DIALOG = /^(批量赠送积分|Grant credits to users)$/;
const CANCEL = /^(取消|Cancel)$/;
const CONFIRM = /^(确认赠送|Grant credits)$/;
const EMAILS = /^(收件用户邮箱|Recipient emails)$/;
const AMOUNT = /^(每人赠送积分|Credits per user)$/;
const REASON = /^(原因（必填）|Reason \(required\))$/;

async function waitUntil(check, label) {
  const deadline = Date.now() + TIMEOUT;
  while (Date.now() < deadline) {
    const value = await check();
    if (value) return value;
    await delay(100);
  }
  assert.fail(`${label}: timed out`);
}

async function waitForCount(locator, expected, label) {
  await waitUntil(
    async () => (await locator.count()) === expected,
    `${label}: expected ${expected} match(es)`,
  );
}

async function snapshot(context, fixture) {
  const [balance] = await context.sql`
    select subscription_credits as subscription, purchased_credits as purchased
    from credit_balances
    where user_id = ${fixture.user.id}
  `;
  const ledger = await context.sql`
    select id, type, amount, subscription_delta, purchased_delta,
      subscription_credits_after, purchased_credits_after, note
    from credit_transactions
    where user_id = ${fixture.user.id}
    order by seq
  `;
  return {
    balance: balance ? { ...balance } : { subscription: 0, purchased: 0 },
    ledger: [...ledger],
  };
}

async function openAdminCreditsViaNavigation(page) {
  const accountMenu = page.locator('button[aria-label$=" 的账户菜单"]:visible').first();
  await accountMenu.waitFor({ state: "visible", timeout: TIMEOUT });
  const link = page.getByRole("link", { name: "积分管理", exact: true });
  await link.waitFor({ state: "visible", timeout: TIMEOUT });
  await Promise.all([
    page.waitForURL((url) => url.pathname === CREDITS_PATH, { timeout: TIMEOUT }),
    link.click(),
  ]);
  await page.getByRole("button", { name: GRANT, exact: true }).waitFor({
    state: "visible",
    timeout: TIMEOUT,
  });
}

async function openGrantDialog(page) {
  await page.getByRole("button", { name: GRANT, exact: true }).click({ timeout: TIMEOUT });
  const dialog = page.getByRole("dialog", { name: GRANT_DIALOG });
  await dialog.waitFor({ state: "visible", timeout: TIMEOUT });
  return dialog;
}

async function fillGrant(dialog, emails, amount, reason) {
  await dialog.getByLabel(EMAILS).fill(emails);
  await dialog.getByLabel(AMOUNT).fill(String(amount));
  await dialog.getByLabel(REASON).fill(`  ${reason}  `);
}

async function waitForCreditsTableIdle(page) {
  await waitUntil(async () => {
    const table = page.locator('[data-slot="table"]:visible');
    if ((await table.count()) !== 1) return false;
    const busy = table.locator("xpath=ancestor::div[@aria-busy][1]");
    if ((await busy.getAttribute("aria-busy")) === "true") return false;
    const refresh = page.getByTitle("Refresh", { exact: true });
    return (await refresh.count()) === 1 && !(await refresh.isDisabled());
  }, "credits table idle");
}

async function assertGrantedUi(page, fixtures, amount, note) {
  await waitForCreditsTableIdle(page);
  const rows = page.getByRole("row").filter({
    has: page.getByText(note, { exact: true }),
  });
  await waitForCount(rows, fixtures.length, "batch ledger rows");

  for (const fixture of fixtures) {
    const row = rows.filter({
      has: page.getByText(fixture.email, { exact: true }),
    });
    await waitForCount(row, 1, `${fixture.email} ledger row`);
    await row.getByText(/^(管理员调整|Admin Adjustment)$/, { exact: true }).waitFor({
      state: "visible",
      timeout: TIMEOUT,
    });
    await row.getByText(`+${amount}`, { exact: true }).waitFor({
      state: "visible",
      timeout: TIMEOUT,
    });
  }
}

async function run(context) {
  let stage = "fixtures";
  try {
    const admin = await createUserFixture(context, {
      label: "batch-credit-admin",
      role: "admin",
      displayName: "Synthetic Batch Credit Admin",
    });
    const recipientA = await createUserFixture(context, {
      label: "batch-credit-recipient-a",
      displayName: "Synthetic Batch Credit Recipient A",
    });
    const recipientB = await createUserFixture(context, {
      label: "batch-credit-recipient-b",
      displayName: "Synthetic Batch Credit Recipient B",
    });
    const control = await createUserFixture(context, {
      label: "batch-credit-control",
      displayName: "Synthetic Batch Credit Control",
    });

    const fixtures = [recipientA, recipientB];
    const before = await Promise.all(fixtures.map((fixture) => snapshot(context, fixture)));
    const controlBefore = await snapshot(context, control);
    const amount = 37;
    const token = randomUUID().slice(0, 12);
    const reason = `batch-credit-fixture-${token}`;
    const note = `${reason} (actor ${admin.user.id})`;
    const missingEmail = `batch-credit-missing-${token}@reference-auth.example.invalid`;
    const emails = [
      recipientA.email.toUpperCase(),
      recipientA.email,
      recipientB.email.toUpperCase(),
      recipientB.email,
      missingEmail,
    ].join(", ");

    stage = "admin-navigation";
    await openAdminCreditsViaNavigation(admin.page);

    stage = "grant";
    const dialog = await openGrantDialog(admin.page);
    await fillGrant(dialog, emails, amount, reason);
    await Promise.all([
      dialog.waitFor({ state: "hidden", timeout: TIMEOUT }),
      admin.page
        .getByText(
          new RegExp(
            `^(已为 2 位用户各赠送 ${amount} 积分。|Granted ${amount} credits to 2 user\\(s\\)\\.)$`,
          ),
        )
        .waitFor({ state: "visible", timeout: TIMEOUT }),
      admin.page
        .getByText(
          new RegExp(
            `^(未找到：${missingEmail.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}|Not found: ${missingEmail.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")})$`,
          ),
        )
        .waitFor({ state: "visible", timeout: TIMEOUT }),
      dialog.getByRole("button", { name: CONFIRM, exact: true }).click({ timeout: TIMEOUT }),
    ]);

    stage = "grant-db";
    const after = await Promise.all(fixtures.map((fixture) => snapshot(context, fixture)));
    for (let index = 0; index < fixtures.length; index += 1) {
      const fixtureBefore = before[index];
      const fixtureAfter = after[index];
      const expectedBalance = {
        ...fixtureBefore.balance,
        purchased: fixtureBefore.balance.purchased + amount,
      };
      assert.deepEqual(fixtureAfter.balance, expectedBalance, `${fixtures[index].email}: buckets`);
      assert.deepEqual(
        fixtureAfter.ledger.slice(0, fixtureBefore.ledger.length),
        fixtureBefore.ledger,
        `${fixtures[index].email}: existing ledger changed`,
      );
      const added = fixtureAfter.ledger.slice(fixtureBefore.ledger.length);
      assert.equal(added.length, 1, `${fixtures[index].email}: duplicate grant ledger rows`);
      const { id, ...entry } = added[0];
      assert.ok(id, `${fixtures[index].email}: ledger id is required`);
      assert.deepEqual(
        entry,
        {
          type: "admin_adjustment",
          amount,
          subscription_delta: 0,
          purchased_delta: amount,
          subscription_credits_after: expectedBalance.subscription,
          purchased_credits_after: expectedBalance.purchased,
          note,
        },
        `${fixtures[index].email}: precise ledger entry`,
      );
    }
    assert.deepEqual(await snapshot(context, control), controlBefore, "Control user changed");

    stage = "grant-ui";
    await assertGrantedUi(admin.page, fixtures, amount, note);

    stage = "cancel";
    const beforeCancel = await Promise.all(
      [...fixtures, control].map((fixture) => snapshot(context, fixture)),
    );
    const cancelReason = `batch-credit-cancel-${token}`;
    const cancelNote = `${cancelReason} (actor ${admin.user.id})`;
    const cancelDialog = await openGrantDialog(admin.page);
    await fillGrant(
      cancelDialog,
      `${recipientA.email}, ${recipientB.email}, ${missingEmail}`,
      91,
      cancelReason,
    );
    await cancelDialog.getByRole("button", { name: CANCEL, exact: true }).click({
      timeout: TIMEOUT,
    });
    await cancelDialog.waitFor({ state: "hidden", timeout: TIMEOUT });

    stage = "cancel-db";
    const afterCancel = await Promise.all(
      [...fixtures, control].map((fixture) => snapshot(context, fixture)),
    );
    assert.deepEqual(afterCancel, beforeCancel, "Cancel changed a synthetic user");
    const [{ count }] = await context.sql`
      select count(*)::int as count
      from credit_transactions
      where note = ${cancelNote}
    `;
    assert.equal(count, 0, "Cancel wrote a ledger row");

    stage = "page-errors";
    assert.equal((admin.page.__referenceAuthErrors ?? []).length, 0, "Browser page errors");
  } catch (cause) {
    const error = new Error(`admin-batch-credit failed at ${stage}`, { cause });
    error.name = `AdminBatchCredit-${stage}`;
    throw error;
  }
}

export const extraCases = [{ name: "admin-batch-credit", run }];
