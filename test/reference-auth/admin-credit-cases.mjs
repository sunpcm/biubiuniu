/** Real admin UI credit adjustments on isolated reference-auth fixtures. */
import assert from "node:assert/strict";
import { setTimeout as delay } from "node:timers/promises";
import {
  createUserFixture,
  findUserRow,
  openAdminUsersViaNavigation,
} from "./admin-auth-cases.mjs";

const TIMEOUT = 30_000;
const LIST = "/dashboard/admin/users";
const ADJUST = /^(调整积分|Adjust credits)$/;
const BUCKET = {
  subscription: /^(订阅积分|Subscription credits)$/,
  purchased: /^(购买积分|Purchased credits)$/,
};
const TOTAL = /^(合计|Total)$/;
const OP = {
  add: /^(增加积分|Add credits)$/,
  set: /^(设置积分|Set credits)$/,
  deduct: /^(扣减积分|Deduct credits)$/,
};
const APPLY = /^(应用|Apply)$/;
const sum = (b) => b.subscription + b.purchased;
const normalized = (s) => s.replace(/[\s,]/g, "");

async function waitForText(locator, expected, label) {
  const deadline = Date.now() + TIMEOUT;
  while (Date.now() < deadline) {
    if (
      (await locator.count()) === 1 &&
      (await locator.isVisible()) &&
      normalized(await locator.innerText()) === normalized(String(expected))
    )
      return;
    await delay(100);
  }
  assert.fail(`${label}: expected visible value ${expected}`);
}

async function snapshot(context, target) {
  const [balance] = await context.sql`
    select subscription_credits as subscription, purchased_credits as purchased
    from credit_balances where user_id = ${target.user.id}
  `;
  const ledger = await context.sql`
    select id, type, amount, subscription_delta, purchased_delta,
      subscription_credits_after, purchased_credits_after, note
    from credit_transactions where user_id = ${target.user.id} order by seq
  `;
  return {
    balance: balance ? { ...balance } : { subscription: 0, purchased: 0 },
    ledger: [...ledger],
  };
}

function balanceField(root, label) {
  return root.getByText(label, { exact: true }).locator("xpath=following-sibling::span[1]");
}

async function checkBuckets(root, expected) {
  await waitForText(
    balanceField(root, BUCKET.subscription),
    expected.subscription,
    "subscription balance",
  );
  await waitForText(balanceField(root, BUCKET.purchased), expected.purchased, "purchased balance");
  await waitForText(balanceField(root, TOTAL), sum(expected), "total balance");
}

async function checkList(page, target, expected) {
  const row = await findUserRow(page, target.email);
  const headers = await row
    .locator("xpath=ancestor::table[1]")
    .getByRole("columnheader")
    .allTextContents();
  const index = headers.findIndex((s) => s.trim() === "Credits");
  assert.ok(index >= 0, "Credits column missing");
  const cell = row.getByRole("cell").nth(index);
  await waitForText(cell, sum(expected), "list refreshed total");
  await cell.locator('[data-slot="tooltip-trigger"]').hover();
  const tooltip = page
    .locator('[data-slot="tooltip-content"]:not([data-state="closed"]):visible > div')
    .first();
  await tooltip.waitFor({ state: "visible", timeout: TIMEOUT });
  await waitForText(
    tooltip.locator(":scope > div").nth(0),
    `Subscription: ${expected.subscription}`,
    "list subscription",
  );
  await waitForText(
    tooltip.locator(":scope > div").nth(1),
    `Purchased: ${expected.purchased}`,
    "list purchased",
  );
  await page.mouse.move(0, 0);
}

function detailCard(page) {
  return page.locator('[data-slot="card"]').filter({
    has: page
      .locator('[data-slot="card-title"]')
      .filter({ hasText: /^(积分余额|Credit balance)$/ }),
  });
}

async function openDialog(page, target, surface, before) {
  if (surface === "list") {
    const row = await findUserRow(page, target.email);
    await row.getByRole("button", { name: ADJUST }).click();
  } else {
    await detailCard(page).getByRole("button", { name: ADJUST }).click();
  }
  const dialog = page.getByRole("dialog", { name: ADJUST });
  await dialog.waitFor({ state: "visible", timeout: TIMEOUT });
  await dialog
    .getByText(target.email, { exact: false })
    .waitFor({ state: "visible", timeout: TIMEOUT });
  // Only the balance panel, not the selects that repeat bucket labels.
  const panel = dialog.getByText(/^(当前余额|Current balance)$/).locator("xpath=parent::*");
  await checkBuckets(panel, before);
  return dialog;
}

async function choose(dialog, page, index, label) {
  await dialog.getByRole("combobox").nth(index).click();
  await page.getByRole("option", { name: label, exact: true }).click();
}

async function prepare(dialog, page, bucket, op, amount, reason) {
  await choose(dialog, page, 0, BUCKET[bucket]);
  await choose(dialog, page, 1, OP[op]);
  await dialog.getByLabel(/^(数量|Amount)$/).fill(String(amount));
  await dialog.getByLabel(/^(原因（必填）|Reason \(required\))$/).fill(reason);
}

async function ledgerRow(page, note, delta, after) {
  const tab = page.getByRole("tab", { name: /^(积分流水|Credit history)$/i });
  assert.equal(await tab.getAttribute("aria-selected"), "true", "Credit ledger must remain open");
  const row = page.getByRole("row").filter({ has: page.getByText(note, { exact: true }) });
  await row.waitFor({ state: "visible", timeout: TIMEOUT });
  const cells = row.getByRole("cell");
  await waitForText(
    cells.nth(1),
    (await page.locator("html").getAttribute("lang")).startsWith("zh")
      ? "管理员调整"
      : "Admin Adjustment",
    "ledger type",
  );
  await waitForText(cells.nth(2), delta >= 0 ? `+${delta}` : delta, "ledger signed amount");
  const zh = (await page.locator("html").getAttribute("lang")).startsWith("zh");
  const breakdown = zh
    ? `订阅 ${after.subscription} · 购买 ${after.purchased}`
    : `${after.subscription} sub · ${after.purchased} purchased`;
  await waitForText(cells.nth(3), `${sum(after)}${breakdown}`, "ledger after balances");
}

async function adjust(
  context,
  actor,
  target,
  control,
  controlStart,
  surface,
  bucket,
  op,
  amount,
  label,
) {
  const page = actor.page;
  const before = await snapshot(context, target);
  const after = { ...before.balance };
  after[bucket] =
    op === "add"
      ? after[bucket] + amount
      : op === "set"
        ? amount
        : Math.max(0, after[bucket] - amount);
  const reason = `credit-fixture-${label}`;
  const dialog = await openDialog(page, target, surface, before.balance);
  await prepare(dialog, page, bucket, op, amount, `  ${reason}  `);
  await dialog.getByRole("button", { name: APPLY }).click();
  await dialog.waitFor({ state: "hidden", timeout: TIMEOUT });
  const result = await snapshot(context, target);
  assert.deepEqual(result.balance, after, `${label}: DB bucket balances`);
  const delta = sum(after) - sum(before.balance);
  const note = `[admin:${op}:${bucket}] actor=${actor.user.id} ${reason}`;
  assert.deepEqual(
    result.ledger.slice(0, before.ledger.length),
    before.ledger,
    `${label}: existing ledger changed`,
  );
  const added = result.ledger.slice(before.ledger.length);
  assert.equal(added.length, delta === 0 ? 0 : 1, `${label}: ledger row count`);
  if (delta !== 0) {
    const { id, ...entry } = added[0];
    assert.ok(id);
    assert.deepEqual(
      entry,
      {
        type: "admin_adjustment",
        amount: delta,
        subscription_delta: after.subscription - before.balance.subscription,
        purchased_delta: after.purchased - before.balance.purchased,
        subscription_credits_after: after.subscription,
        purchased_credits_after: after.purchased,
        note,
      },
      `${label}: precise ledger entry`,
    );
  }
  assert.deepEqual(await snapshot(context, control), controlStart, `${label}: control changed`);
  if (surface === "list") await checkList(page, target, after);
  else {
    await checkBuckets(detailCard(page), after);
    if (delta !== 0) await ledgerRow(page, note, delta, after); // no reload or tab switch
  }
  return { note, delta, after };
}

async function cancelAndEmpty(context, actor, target, control, controlStart, surface) {
  const before = await snapshot(context, target);
  const dialog = await openDialog(actor.page, target, surface, before.balance);
  await prepare(dialog, actor.page, "purchased", "add", 17, "");
  const apply = dialog.getByRole("button", { name: APPLY });
  const reasonInput = dialog.getByLabel(/^(原因（必填）|Reason \(required\))$/);
  assert.equal(await apply.isEnabled(), false, "Empty reason must keep Apply disabled");
  await reasonInput.fill("   ");
  assert.equal(await apply.isEnabled(), false, "Whitespace reason must keep Apply disabled");
  await reasonInput.fill("credit-fixture-cancel");
  assert.equal(await apply.isEnabled(), true);
  await dialog.getByRole("button", { name: /^(取消|Cancel)$/ }).click();
  await dialog.waitFor({ state: "hidden", timeout: TIMEOUT });
  assert.deepEqual(
    await snapshot(context, target),
    before,
    "Cancel or blank reason changed target",
  );
  assert.deepEqual(
    await snapshot(context, control),
    controlStart,
    "Cancel or blank reason changed control",
  );
}

async function run(context) {
  let stage = "fixtures";
  try {
    const admin = await createUserFixture(context, {
      label: "credit-admin",
      role: "admin",
      displayName: "Synthetic Credit Admin",
    });
    const superadmin = await createUserFixture(context, {
      label: "credit-superadmin",
      role: "superadmin",
      displayName: "Synthetic Credit Superadmin",
    });
    const targetName = "Synthetic Credit Target";
    const target = await createUserFixture(context, {
      label: "credit-target",
      displayName: targetName,
    });
    const control = await createUserFixture(context, {
      label: "credit-control",
      displayName: "Synthetic Credit Control",
    });
    const controlStart = await snapshot(context, control);
    // Fixture baseline includes any automatic signup grant, not a hard-coded zero.
    stage = "admin-list";
    await openAdminUsersViaNavigation(admin.page);
    const list = (bucket, op, amount, label) => {
      stage = `admin-list-${label}`;
      return adjust(
        context,
        admin,
        target,
        control,
        controlStart,
        "list",
        bucket,
        op,
        amount,
        label,
      );
    };
    await list("subscription", "add", 31, "subscription-add");
    await list("purchased", "add", 43, "purchased-add");
    // Select a value distinct from the live balance for a real set event.
    const baseline = (await snapshot(context, target)).balance;
    const prior = await list("subscription", "set", baseline.subscription + 12, "subscription-set");
    stage = "admin-list-cancel-empty";
    await cancelAndEmpty(context, admin, target, control, controlStart, "list");

    stage = "superadmin-detail-open";
    await openAdminUsersViaNavigation(superadmin.page);
    const row = await findUserRow(superadmin.page, target.email);
    await Promise.all([
      superadmin.page.waitForURL((url) => url.pathname === `${LIST}/${target.user.id}`, {
        timeout: TIMEOUT,
      }),
      row.getByRole("link", { name: targetName, exact: true }).click(),
    ]);
    await checkBuckets(detailCard(superadmin.page), prior.after);
    await ledgerRow(superadmin.page, prior.note, prior.delta, prior.after); // proves history loaded before mutation
    const detail = (bucket, op, amount, label) => {
      stage = `superadmin-detail-${label}`;
      return adjust(
        context,
        superadmin,
        target,
        control,
        controlStart,
        "detail",
        bucket,
        op,
        amount,
        label,
      );
    };
    await detail("subscription", "deduct", 7, "subscription-deduct");
    const p = (await snapshot(context, target)).balance.purchased;
    await detail("purchased", "set", p + 19, "purchased-set");
    await detail("purchased", "deduct", 11, "purchased-deduct");
    const live = (await snapshot(context, target)).balance;
    await detail("purchased", "deduct", live.purchased + 100, "purchased-clamp");
    await detail("purchased", "add", 23, "purchased-restore");
    await detail("subscription", "set", 0, "subscription-explicit-zero");
    await detail("purchased", "add", 0, "purchased-zero-noop");
    stage = "superadmin-detail-cancel-empty";
    await cancelAndEmpty(context, superadmin, target, control, controlStart, "detail");
    assert.equal((admin.page.__referenceAuthErrors ?? []).length, 0, "List browser errors");
    assert.equal((superadmin.page.__referenceAuthErrors ?? []).length, 0, "Detail browser errors");
  } catch (cause) {
    const error = new Error(`admin-credit failed at ${stage}`, { cause });
    error.name = `AdminCredit-${stage}`;
    throw error;
  }
}

export const extraCases = [{ name: "admin-credit", run }];
