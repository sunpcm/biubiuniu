/** Isolated reference-auth extra case: activity windows versus current stock. */
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { URL } from "node:url";
import en from "../../apps/web/src/i18n/messages/en/Dashboard/Admin/Overview.json" with { type: "json" };
import ja from "../../apps/web/src/i18n/messages/ja/Dashboard/Admin/Overview.json" with { type: "json" };
import zh from "../../apps/web/src/i18n/messages/zh/Dashboard/Admin/Overview.json" with { type: "json" };
import { createUserFixture } from "./admin-auth-cases.mjs";
import { fixtureCommerce } from "./admin-net-spend-cases.mjs";

const COPY = { en, ja, zh };
const DAY = 86_400_000;
const TIMEOUT = 30_000;

async function subscription(sql, userId, status, old, activeUntil) {
  const [row] = await sql`
    insert into subscriptions (user_id, plan_id, provider, provider_subscription_id,
      status, interval, current_period_start, current_period_end, monthly_credits,
      created_at, canceled_at)
    values (${userId}, 'pro-monthly', 'stripe', ${`overview-activity-${randomUUID()}`},
      ${status}, 'month', ${old}::timestamptz,
      ${status === "active" ? activeUntil : old}::timestamptz, 2000, ${old}::timestamptz,
      ${status === "canceled" ? old : null}::timestamptz)
    returning id
  `;
  assert.ok(row?.id);
  return row.id;
}

async function setSignup(sql, userId, at) {
  const rows = await sql`
    update "user" set created_at = ${at}::timestamptz
    where id = ${userId} and role = 'user' and is_anonymous = false returning id
  `;
  assert.equal(rows.length, 1, "Owned ordinary signup");
}

async function setCredit(sql, userId, id, at) {
  const rows = await sql`
    update credit_transactions set created_at = ${at}::timestamptz
    where user_id = ${userId} and id = ${id} and type in ('usage', 'usage_refund')
    returning id
  `;
  assert.equal(rows.length, 1, "Owned usage/refund event");
}

async function setMovement(sql, userId, id, status, created, canceled, ended) {
  const rows = await sql`
    update subscriptions set created_at = ${created}::timestamptz,
      canceled_at = ${canceled}::timestamptz, ended_at = ${ended}::timestamptz
    where user_id = ${userId} and id = ${id} and status = ${status} returning id
  `;
  assert.equal(rows.length, 1, "Owned subscription event");
}

async function baseline(sql, from, until) {
  const [row] = await sql`
    select
      (select count(*) from "user" where is_anonymous = false
        and created_at >= ${from}::timestamptz and created_at < ${until}::timestamptz) as signups,
      (select count(*) from "user" where is_anonymous = false) as total,
      (select coalesce(sum(-amount), 0) from credit_transactions
        where type in ('usage', 'usage_refund') and created_at >= ${from}::timestamptz
          and created_at < ${until}::timestamptz) as credits,
      (select count(distinct user_id) from credit_transactions where type = 'usage'
        and created_at >= ${from}::timestamptz and created_at < ${until}::timestamptz) as users,
      (select count(*) from subscriptions where created_at >= ${from}::timestamptz
        and created_at < ${until}::timestamptz) as added,
      (select count(*) from subscriptions where status in ('canceled', 'expired')
        and coalesce(ended_at, canceled_at) >= ${from}::timestamptz
        and coalesce(ended_at, canceled_at) < ${until}::timestamptz) as churned,
      (select count(*) from subscriptions where status in ('active', 'past_due')) as subscribers,
      (select count(*) from subscriptions where status = 'trialing') as trialing
  `;
  return Object.fromEntries(Object.entries(row).map(([key, value]) => [key, Number(value)]));
}

async function readUi(context, page, range, expected, stockMrr) {
  const url = new URL(`/dashboard/admin/overview?range=${range}`, context.baseUrl);
  await page.goto(url.href, { waitUntil: "domcontentloaded" });
  assert.equal(new URL(page.url()).searchParams.get("range"), range);
  const locale = await page.locator("html").getAttribute("lang");
  const copy = COPY[locale?.split("-")[0]];
  assert.ok(copy, "Supported overview locale");
  await page
    .getByRole("heading", { name: copy.title, exact: true })
    .waitFor({ state: "visible", timeout: TIMEOUT });
  assert.equal(
    await page
      .getByRole("navigation", { name: copy.range.label })
      .getByRole("link", { name: copy.range[range], exact: true })
      .getAttribute("aria-current"),
    "page",
  );

  const num = (value) => new Intl.NumberFormat(locale).format(value);
  const tile = (key) =>
    page.locator('[data-slot="card"]').filter({
      has: page
        .locator('[data-slot="card-description"]')
        .and(page.getByText(copy.kpi[key], { exact: true })),
    });
  const fields = async (key) => {
    const content = tile(key).locator('[data-slot="card-content"]');
    const value = content.locator(":scope > div");
    await value.waitFor({ state: "visible", timeout: TIMEOUT });
    return [await value.innerText(), await content.locator(":scope > p").innerText()];
  };

  const [mrr, stock] = await fields("mrr");
  const movements = tile("mrr").getByTitle(copy.kpi.mrrMovement, { exact: true });
  const movement = await movements.locator(":scope > span").allTextContents();
  const [signups, total] = await fields("signups");
  const [credits, users] = await fields("credits");
  assert.deepEqual(
    { signups, total, credits, users, movement, stock, mrr },
    {
      signups: num(expected.signups),
      total: copy.kpi.signupsFootnote.replace("{total}", num(expected.total)),
      credits: num(expected.credits),
      users: copy.kpi.creditsFootnote.replace("{users}", num(expected.users)),
      movement: [`+${expected.added}`, "/", `−${expected.churned}`],
      stock: copy.kpi.mrrFootnote
        .replace("{subscribers}", num(expected.subscribers))
        .replace("{trialing}", num(expected.trialing)),
      mrr: stockMrr ?? mrr,
    },
    `Overview activity ${range}`,
  );
  return mrr;
}

async function run(context) {
  let stage = "fixtures";
  try {
    const admin = await createUserFixture(context, {
      label: "overview-activity-admin",
      role: "admin",
      displayName: "Synthetic Activity Admin",
    });
    const normal = (
      await createUserFixture(context, {
        label: "overview-activity-normal",
        displayName: "Synthetic Activity Normal",
      })
    ).user.id;
    const future = (
      await createUserFixture(context, {
        label: "overview-activity-future",
        displayName: "Synthetic Activity Future",
      })
    ).user.id;
    const { sql } = context;
    const now = new Date();
    const day = now.toISOString().slice(0, 10);
    const midnight = Date.parse(`${day}T00:00:00Z`);
    const at = (offset) => new Date(midnight + offset * DAY).toISOString();
    const old = at(-100);
    const inside = at(-6); // 7d inclusive lower bound; also in 30d.
    const insideRefund = at(-5);
    const tomorrow = at(1);
    const until = now.toISOString();

    await setSignup(sql, normal, old);
    await setSignup(sql, future, old);
    const sdk = fixtureCommerce(context);
    await sdk.grantPurchasedCredits({
      userId: normal,
      amount: 20,
      note: "Activity fixture funding",
    });
    await sdk.grantPurchasedCredits({
      userId: future,
      amount: 31,
      note: "Activity fixture funding",
    });
    const spend = async (userId, amount) => {
      const { txId } = await sdk.spendCredits({ userId, amount, note: "Activity fixture usage" });
      assert.ok(txId);
      return txId;
    };
    const usage = await spend(normal, 7);
    const paired = await spend(normal, 13);
    await sdk.refundSpentCredits({
      userId: normal,
      spendTxId: paired,
      note: "Activity fixture refund",
    });
    const [refund] = await sql`
      select id, type, amount from credit_transactions
      where user_id = ${normal} and refunded_transaction_id = ${paired}
    `;
    assert.equal(refund?.type, "usage_refund");
    assert.equal(refund.amount, 13);
    const futureUsage = await spend(future, 31);
    for (const [userId, id] of [
      [normal, usage],
      [normal, paired],
      [normal, refund.id],
      [future, futureUsage],
    ]) {
      await setCredit(sql, userId, id, old);
    }

    const activeNormal = await subscription(sql, normal, "active", old, at(31));
    const terminalNormal = await subscription(sql, normal, "canceled", old, at(31));
    const activeFuture = await subscription(sql, future, "active", old, at(31));
    const terminalFuture = await subscription(sql, future, "canceled", old, at(31));

    const ranges = [{ days: 7 }, { days: 30 }];
    for (const r of ranges) {
      stage = `baseline-${r.days}d`;
      r.from = at(1 - r.days);
      r.values = await baseline(sql, r.from, until);
      // The same rows and statuses remain present in all phases. Capture MRR
      // once, then require it and both stock counts to stay unchanged.
      r.mrr = await readUi(context, admin.page, `${r.days}d`, r.values);
    }

    async function check(r, phase, consumed) {
      const expected = {
        ...r.values,
        signups: r.values.signups + 1,
        credits: r.values.credits + consumed,
        users: r.values.users + 1,
        added: r.values.added + 1,
        churned: r.values.churned + 1,
      };
      stage = `${phase}-db-${r.days}d`;
      assert.equal(new Date().toISOString().slice(0, 10), day, "UTC day changed; rerun");
      assert.deepEqual(await baseline(sql, r.from, until), expected, stage);
      stage = `${phase}-ui-${r.days}d`;
      await readUi(context, admin.page, `${r.days}d`, expected, r.mrr);
    }

    stage = "normal-events";
    await setSignup(sql, normal, inside);
    await setCredit(sql, normal, usage, inside);
    await setCredit(sql, normal, paired, inside);
    await setCredit(sql, normal, refund.id, insideRefund);
    await setMovement(sql, normal, activeNormal, "active", inside, null, null);
    // Fallback to canceledAt when endedAt is absent.
    await setMovement(sql, normal, terminalNormal, "canceled", old, inside, null);
    for (const r of ranges) await check(r, "normal", 7);

    stage = "future-events";
    await setSignup(sql, future, tomorrow);
    await setCredit(sql, future, futureUsage, tomorrow);
    // The original usage remains inside; only its linked refund moves out.
    await setCredit(sql, normal, refund.id, tomorrow);
    await setMovement(sql, future, activeFuture, "active", tomorrow, null, null);
    // endedAt takes precedence over canceledAt, which is inside the window.
    await setMovement(sql, future, terminalFuture, "canceled", old, inside, tomorrow);
    const red = [];
    for (const r of ranges) {
      try {
        await check(r, "future", 20);
      } catch (cause) {
        if (cause?.code !== "ERR_ASSERTION" || stage !== `future-ui-${r.days}d`) throw cause;
        red.push({ stage, cause });
      }
    }
    stage = "page-errors";
    assert.equal((admin.page.__referenceAuthErrors ?? []).length, 0);
    if (red.length) {
      stage = red.map((entry) => entry.stage).join("-");
      throw new AggregateError(
        red.map((entry) => entry.cause),
        stage,
      );
    }
    // All users/ledger/subscriptions are freshly created in the disposable
    // harness DB; no existing users or provider data are modified.
  } catch (cause) {
    const error = new Error(`admin-overview-activity failed at ${stage}`, { cause });
    error.name = `OverviewActivity-${stage}`;
    throw error;
  }
}

export const extraCases = [{ name: "admin-overview-activity", run }];
