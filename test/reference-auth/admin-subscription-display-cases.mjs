/** F04: observe subscription scheduling on the real admin detail page using isolated synthetic fixtures. */
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import {
  createUserFixture,
  findUserRow,
  openAdminUsersViaNavigation,
} from "./admin-auth-cases.mjs";

const TIMEOUT = 30_000;
const LIST = "/dashboard/admin/users";
const COPY = {
  en: {
    title: "Subscription",
    active: "Active",
    year: "Yearly",
    month: "Monthly",
    none: "No active subscription",
    next: "Next credits arrive on ",
    renewal: (date) => `Renews on ${date}`,
    monthly: (credits) => `${credits} credits / month`,
    back: "Back to users",
  },
  zh: {
    title: "订阅",
    active: "生效中",
    year: "年付",
    month: "月付",
    none: "无有效订阅",
    next: "下次发放：",
    renewal: (date) => `${date} 续费`,
    monthly: (credits) => `${credits} 积分 / 月`,
    back: "返回用户列表",
  },
  ja: {
    title: "サブスクリプション",
    active: "有効",
    year: "年払い",
    month: "月払い",
    none: "有効なサブスクリプションはありません",
    next: "次回付与：",
    renewal: (date) => `${date} に更新`,
    monthly: (credits) => `${credits} クレジット / 月`,
    back: "ユーザー一覧に戻る",
  },
};

// Relative dates keep reruns away from lazy settlement, without freezing the clock.
function dateFrom(now, days) {
  const date = new Date(now.getTime() + days * 86_400_000);
  date.setUTCHours(12, 0, 0, 0);
  return date;
}

async function subscriptionFixture(context, target, scenario) {
  const { interval, status, start, end, next, remaining } = scenario;
  const [row] = await context.sql`
    insert into subscriptions (user_id, plan_id, provider, provider_subscription_id,
      status, interval, current_period_start, current_period_end, monthly_credits,
      remaining_grants, next_grant_at, canceled_at, ended_at)
    values (${target.user.id}, ${interval === "year" ? "pro-yearly" : "pro-monthly"},
      'stripe', ${`sub_synthetic_admin_display_${randomUUID()}`},
      ${status}, ${interval}, ${start.toISOString()}, ${end.toISOString()}, 2000,
      ${remaining}, ${next?.toISOString() ?? null},
      ${status === "canceled" ? end.toISOString() : null},
      ${status === "canceled" ? end.toISOString() : null})
    returning id
  `;
  assert.ok(row?.id, "Synthetic subscription fixture missing");
  return row.id;
}

async function snapshot(context, userId, subscriptionId) {
  const [subscription] = await context.sql`
    select status, interval, current_period_start, current_period_end,
      monthly_credits, remaining_grants, next_grant_at, updated_at
    from subscriptions where id = ${subscriptionId} and user_id = ${userId}
  `;
  assert.ok(subscription, "Expected the owned synthetic subscription");
  const balances = await context.sql`
    select subscription_credits, purchased_credits
    from credit_balances where user_id = ${userId}
  `;
  const [ledger] = await context.sql`
    select count(*)::int as count from credit_transactions where user_id = ${userId}
  `;
  return { subscription, balances: [...balances], ledgerCount: ledger.count };
}

async function detail(page, target, scenario) {
  const row = await findUserRow(page, target.email);
  await Promise.all([
    page.waitForURL((url) => url.pathname === `${LIST}/${target.user.id}`, { timeout: TIMEOUT }),
    row.getByRole("link", { name: target.displayName, exact: true }).click(),
  ]);
  const locale = await page.locator("html").getAttribute("lang");
  const copy = COPY[locale.split("-")[0]];
  assert.ok(copy, `Unexpected detail locale: ${locale}`);
  const card = page.locator('[data-slot="card"]').filter({
    has: page
      .locator('[data-slot="card-title"]')
      .filter({ hasText: new RegExp(`^${copy.title}$`) }),
  });
  await card.waitFor({ state: "visible", timeout: TIMEOUT });
  assert.equal(await card.count(), 1, "Expected one subscription card");
  async function visible(text) {
    const field = card.getByText(text, { exact: true });
    await field.waitFor({ state: "visible", timeout: TIMEOUT });
    assert.equal(await field.count(), 1);
  }
  const nextLine = card.getByText(new RegExp(`^${copy.next}`));
  if (scenario.status === "active") {
    await visible(copy.active);
    await visible(copy[scenario.interval]);
    const formatDate = (date) =>
      new Intl.DateTimeFormat(locale, { dateStyle: "medium" }).format(date);
    await visible(copy.renewal(formatDate(scenario.end)));
    await visible(copy.monthly(new Intl.NumberFormat(locale).format(2000)));
    assert.equal(await card.getByText(copy.none, { exact: true }).count(), 0);
    if (scenario.next) {
      await visible(`${copy.next}${formatDate(scenario.next)}`);
      assert.equal(await nextLine.count(), 1, "Yearly next grant must be displayed exactly once");
    } else {
      assert.equal(await nextLine.count(), 0, "Monthly plan must not show a separate next grant");
    }
  } else {
    await visible(copy.none);
    for (const text of [copy.active, copy.year, copy.month]) {
      assert.equal(
        await card.getByText(text, { exact: true }).count(),
        0,
        "Terminal plan must not be displayed",
      );
    }
    assert.equal(await nextLine.count(), 0, "Terminal subscription must not show a next grant");
  }
  await Promise.all([
    page.waitForURL((url) => url.pathname === LIST, { timeout: TIMEOUT }),
    page.getByRole("link", { name: copy.back, exact: true }).click(),
  ]);
}

async function run(context) {
  const admin = await createUserFixture(context, {
    label: "subscription-display-admin",
    role: "admin",
    displayName: "Synthetic Subscription Admin",
  });
  const now = new Date();
  const scenarios = [
    {
      label: "yearly",
      interval: "year",
      status: "active",
      start: dateFrom(now, -2),
      end: dateFrom(now, 363),
      next: dateFrom(now, 28),
      remaining: 11,
    },
    {
      label: "monthly",
      interval: "month",
      status: "active",
      start: dateFrom(now, -2),
      end: dateFrom(now, 28),
      next: null,
      remaining: 0,
    },
    {
      label: "terminal",
      interval: "month",
      status: "canceled",
      start: dateFrom(now, -40),
      end: dateFrom(now, -10),
      next: null,
      remaining: 0,
    },
  ];
  const targets = [];
  for (const scenario of scenarios) {
    const displayName = `Synthetic Subscription ${scenario.label}`;
    const fixture = await createUserFixture(context, {
      label: `subscription-display-${scenario.label}`,
      displayName,
    });
    const target = { ...fixture, displayName };
    const id = await subscriptionFixture(context, target, scenario);
    const before = await snapshot(context, target.user.id, id);
    targets.push({ target, scenario, id, before });
  }
  const page = admin.page;
  await openAdminUsersViaNavigation(page);
  for (const { target, scenario } of targets) {
    await detail(page, target, scenario);
  }
  // Opening the actual detail page must not settle future grants or mutate the
  // synthetic subscription, balances, or transaction count in any scenario.
  for (const { target, scenario, id, before } of targets) {
    assert.deepEqual(
      await snapshot(context, target.user.id, id),
      before,
      `${scenario.label}: viewing the detail must leave fixture state unchanged`,
    );
  }
  assert.equal((page.__referenceAuthErrors ?? []).length, 0, "Admin page errors");
}

export const extraCases = [{ name: "admin-subscription-display", run }];
