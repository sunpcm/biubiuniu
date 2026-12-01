/** Local PG16 acceptance: synthetic orders and real Commerce SDK credit usage/refunds, no payment provider. */
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { createCommerce } from "@sunpcm/niu-commerce";
import { createPgCommerceStore } from "@sunpcm/niu-persistence-pg/commerce";
import { drizzle } from "drizzle-orm/postgres-js";
import {
  createUserFixture,
  findUserRow,
  openAdminUsersViaNavigation,
} from "./admin-auth-cases.mjs";

const TIMEOUT = 30_000;
const LIST = "/dashboard/admin/users";
const GROSS_USAGE = 13;

async function order(context, target, cents, currency, status = "completed") {
  const [created] = await context.sql`
    insert into orders (user_id, plan_id, order_type, status, amount_total,
      currency, provider, provider_order_id)
    values (${target.user.id}, 'credits-250', 'one_time', ${status}, ${cents},
      ${currency}, 'stripe', ${`net-spend-fixture-${randomUUID()}`})
    returning id
  `;
  assert.ok(created?.id);
  return created.id;
}

async function refundOrder(context, target, id, before, after, status) {
  const rows = await context.sql`
    update orders set amount_refunded = ${after}, status = ${status},
      refunded_at = now(), updated_at = now()
    where id = ${id} and user_id = ${target.user.id}
      and amount_refunded = ${before}
    returning id, amount_refunded, status
  `;
  assert.equal(rows.length, 1, "Expected exactly one owned fixture order to change");
  assert.equal(rows[0].amount_refunded, after);
  assert.equal(rows[0].status, status);
}

// Credit fixtures use the actual domain and PG adapter on the harness's
// isolated connection; no provider, process configuration or app wiring.
export function fixtureCommerce(context) {
  return createCommerce({
    productId: "reference-admin-net-spend",
    catalog: { getPlanById: () => undefined, findPlanByProviderPriceId: () => undefined },
    clock: { now: () => new Date() },
    identity: { getFreshPrincipal: async () => null, isLiveMember: async () => false },
    store: createPgCommerceStore(drizzle(context.sql)),
    logger: { warn() {}, error() {} },
    purchasesEnabled: false,
    schedulePostCommit() {
      assert.fail("Credit-only fixture unexpectedly scheduled post-commit work");
    },
  });
}

async function readBalance(context, userId) {
  const [balance] = await context.sql`
    select subscription_credits as subscription, purchased_credits as purchased
    from credit_balances where user_id = ${userId}
  `;
  assert.ok(balance, "Expected the funded synthetic user's balance");
  return { ...balance };
}

async function assertRefundedUsage(context, userId, txId, before) {
  const pair = await context.sql`
    select id, type, amount, subscription_delta, purchased_delta, refunded_transaction_id
    from credit_transactions where user_id = ${userId}
      and (id = ${txId} or refunded_transaction_id = ${txId})
    order by seq
  `;
  assert.deepEqual(
    pair.map((entry) => [entry.type, entry.amount]),
    [
      ["usage", -GROSS_USAGE],
      ["usage_refund", GROSS_USAGE],
    ],
    "Exactly one usage and its linked full refund",
  );
  assert.equal(pair[0].id, txId);
  assert.equal(pair[1].refunded_transaction_id, txId);
  for (const field of ["amount", "subscription_delta", "purchased_delta"]) {
    assert.equal(pair[0][field] + pair[1][field], 0, `Refund pair net ${field}`);
  }
  assert.deepEqual(await readBalance(context, userId), before, "Refund restores both buckets");
}

const compact = (value) => value.replace(/\s/g, "");
const currencyText = (cents, currency, locale) =>
  new Intl.NumberFormat(locale, { style: "currency", currency }).format(cents / 100);

async function spendCell(page, target) {
  const row = await findUserRow(page, target.email);
  const table = row.locator("xpath=ancestor::table[1]");
  const headers = await table.getByRole("columnheader").allTextContents();
  const index = headers.findIndex((value) => value.trim() === "Total Spent");
  assert.ok(index >= 0, "Total Spent column not found");
  return row.getByRole("cell").nth(index);
}

async function checkSpend(page, target, cents, others = 0) {
  const cell = await spendCell(page, target);
  const locale = await page.locator("html").getAttribute("lang");
  assert.equal(
    compact(await cell.innerText()),
    cents === null
      ? "-"
      : compact(`${currencyText(cents, "USD", locale)}${others ? `+${others}` : ""}`),
    "Unexpected default-currency net spend",
  );
  return { cell, locale };
}

const DETAIL_TEXT = {
  en: {
    revenue: "Net revenue",
    empty: "No settled orders",
    orders: "Orders",
    usage: "Credits consumed",
    hint: "Includes credits consumed and later returned.",
  },
  zh: {
    revenue: "净收入",
    empty: "无已结算订单",
    orders: "订单数",
    usage: "累计消耗积分",
    hint: "包含消耗后又退回的积分。",
  },
  ja: {
    revenue: "純収益",
    empty: "決済済みの注文なし",
    orders: "注文数",
    usage: "累計消費クレジット",
    hint: "消費後に返還されたクレジットも含みます。",
  },
};

async function detail(page, target, label, expectedOrders, expectedSpend, expectedUsage = 0) {
  const row = await findUserRow(page, target.email);
  await Promise.all([
    page.waitForURL((url) => url.pathname === `${LIST}/${target.user.id}`, { timeout: TIMEOUT }),
    row.getByRole("link", { name: target.displayName, exact: true }).click(),
  ]);
  const locale = await page.locator("html").getAttribute("lang");
  const labels = DETAIL_TEXT[locale.split("-")[0]];
  assert.ok(labels, `Unexpected detail locale: ${locale}`);
  const field = (name) =>
    page
      .locator("dt")
      .filter({ hasText: new RegExp(`^${name}$`) })
      .locator("xpath=following-sibling::dd[1]");
  const revenue = field(labels.revenue);
  await revenue.waitFor({ state: "visible", timeout: TIMEOUT });
  const expected = expectedSpend.map(([code, cents]) =>
    new Intl.NumberFormat(locale, {
      style: "currency",
      currency: code,
      currencyDisplay: "code",
    }).format(cents / 100),
  );
  if (expected.length === 0) {
    assert.equal(await revenue.innerText(), labels.empty, `${label}: empty settled spend`);
  } else {
    const entries = await revenue.locator(":scope > div").allTextContents();
    assert.deepEqual(
      entries.map(compact).sort(),
      expected.map(compact).sort(),
      `${label}: exactly the expected per-currency net revenues`,
    );
    assert.equal(
      compact(await revenue.innerText()),
      compact(entries.join("")),
      `${label}: no extra total or currency`,
    );
  }
  const number = (value) => new Intl.NumberFormat(locale).format(value);
  assert.equal(
    await field(labels.orders).innerText(),
    number(expectedOrders),
    `${label}: all-status order count`,
  );
  const usage = field(labels.usage);
  assert.equal(await usage.innerText(), number(expectedUsage), `${label}: gross usage`);
  assert.equal(
    await usage.locator("xpath=following-sibling::dd[1]").innerText(),
    labels.hint,
    `${label}: gross usage explanation`,
  );
  await Promise.all([
    page.waitForURL((url) => url.pathname === LIST, { timeout: TIMEOUT }),
    page.getByRole("link", { name: /^(返回用户列表|Back to users|ユーザー一覧に戻る)$/ }).click(),
  ]);
}

async function run(context) {
  const admin = await createUserFixture(context, {
    label: "net-spend-admin",
    role: "admin",
    displayName: "Synthetic Spend Admin",
  });
  const displayName = "Synthetic Spend Target";
  const target = {
    ...(await createUserFixture(context, { label: "net-spend-target", displayName })),
    displayName,
  };
  const controlName = "Synthetic Spend Control";
  const control = {
    ...(await createUserFixture(context, { label: "net-spend-control", displayName: controlName })),
    displayName: controlName,
  };
  const page = admin.page;
  await order(context, control, 9876, "USD");
  await openAdminUsersViaNavigation(page);
  await checkSpend(page, target, null);
  await detail(page, target, "no orders", 0, []);
  await checkSpend(page, control, 9876);
  await detail(page, control, "control before", 1, [["USD", 9876]]);

  // Independent credit fixture: fund and consume via the real SDK, then
  // refund the original txId. This must not create an order or net revenue.
  const commerce = fixtureCommerce(context);
  const userId = target.user.id;
  await commerce.grantPurchasedCredits({
    userId,
    amount: GROSS_USAGE,
    note: "synthetic usage funding",
  });
  const before = await readBalance(context, userId);
  const usage = await commerce.spendCredits({
    userId,
    amount: GROSS_USAGE,
    note: "synthetic gross usage",
  });
  assert.ok(usage.txId, "SDK must return the original usage transaction ID");
  await page.reload({ waitUntil: "domcontentloaded" });
  await detail(page, target, "nonzero usage", 0, [], GROSS_USAGE);
  await commerce.refundSpentCredits({
    userId,
    spendTxId: usage.txId,
    note: "synthetic gross usage refund",
  });
  await assertRefundedUsage(context, userId, usage.txId, before);
  await page.reload({ waitUntil: "domcontentloaded" });
  await detail(page, target, "fully returned usage still gross", 0, [], GROSS_USAGE);

  // Separate order fixtures exercise net revenue; credit usage stays gross.
  await order(context, target, 7000, "USD", "pending");
  await order(context, target, 8000, "usd", "failed");
  await page.reload({ waitUntil: "domcontentloaded" });
  await checkSpend(page, target, null);
  await detail(page, target, "unsettled only", 2, [], GROSS_USAGE);

  const id = await order(context, target, 1234, "usd");
  await page.reload({ waitUntil: "domcontentloaded" });
  await checkSpend(page, target, 1234);
  await detail(page, target, "completed with unsettled", 3, [["USD", 1234]], GROSS_USAGE);
  await checkSpend(page, control, 9876);

  // Update the SAME settled fixture order, with monotonically increasing refunds.
  await refundOrder(context, target, id, 0, 400, "partially_refunded");
  await page.reload({ waitUntil: "domcontentloaded" });
  await checkSpend(page, target, 834);
  await detail(page, target, "partial", 3, [["USD", 834]], GROSS_USAGE);
  await checkSpend(page, control, 9876);

  await refundOrder(context, target, id, 400, 1234, "refunded");
  await page.reload({ waitUntil: "domcontentloaded" });
  await checkSpend(page, target, 0);
  await detail(page, target, "full", 3, [["USD", 0]], GROSS_USAGE);
  await checkSpend(page, control, 9876);

  await order(context, target, 210, "usd");
  await order(context, target, 321, "USD");
  await page.reload({ waitUntil: "domcontentloaded" });
  await checkSpend(page, target, 531);
  await detail(page, target, "case-normalized", 5, [["USD", 531]], GROSS_USAGE);

  await order(context, target, 456, "EUR");
  await page.reload({ waitUntil: "domcontentloaded" });
  const { cell, locale } = await checkSpend(page, target, 531, 1);
  await cell.locator('[data-slot="tooltip-trigger"]').hover();
  const tooltip = page.locator('[data-slot="tooltip-content"]:visible');
  await tooltip.waitFor({ state: "visible", timeout: TIMEOUT });
  for (const [code, cents] of [
    ["USD", 531],
    ["EUR", 456],
  ]) {
    const entry = tooltip.locator(":scope > div > div").filter({
      has: page.locator("span.uppercase").filter({ hasText: new RegExp(`^${code}$`, "i") }),
    });
    assert.equal(await entry.count(), 1, "Expected exactly one entry for each currency");
    assert.equal(
      compact(await entry.innerText()),
      compact(`${code}${currencyText(cents, code, locale)}`),
    );
  }
  await page.mouse.move(0, 0);
  await detail(
    page,
    target,
    "mixed settled with earlier unsettled",
    6,
    [
      ["USD", 531],
      ["EUR", 456],
    ],
    GROSS_USAGE,
  );

  await order(context, target, 9000, "EUR", "pending");
  await order(context, target, 10000, "GBP", "failed");
  await page.reload({ waitUntil: "domcontentloaded" });
  await checkSpend(page, target, 531, 1);
  await detail(
    page,
    target,
    "mixed with additional unsettled",
    8,
    [
      ["USD", 531],
      ["EUR", 456],
    ],
    GROSS_USAGE,
  );
  await checkSpend(page, control, 9876);
  await detail(page, control, "control after", 1, [["USD", 9876]]);

  const euroName = "Synthetic Euro Only";
  const euro = {
    ...(await createUserFixture(context, { label: "net-spend-eur-only", displayName: euroName })),
    displayName: euroName,
  };
  const euroId = await order(context, euro, 625, "EUR");
  await page.reload({ waitUntil: "domcontentloaded" });
  await detail(page, euro, "non-default currency only", 1, [["EUR", 625]]);
  await refundOrder(context, euro, euroId, 0, 625, "refunded");
  await page.reload({ waitUntil: "domcontentloaded" });
  await detail(page, euro, "non-default currency fully refunded", 1, [["EUR", 0]]);
  assert.equal((page.__referenceAuthErrors ?? []).length, 0, "Admin page errors");
}

export const extraCases = [{ name: "admin-net-spend", run }];
