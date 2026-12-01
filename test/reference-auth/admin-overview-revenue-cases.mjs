/** F07: real overview UI against the reference harness's isolated synthetic DB. */
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { URL } from "node:url";
import en from "../../apps/web/src/i18n/messages/en/Dashboard/Admin/Overview.json" with { type: "json" };
import ja from "../../apps/web/src/i18n/messages/ja/Dashboard/Admin/Overview.json" with { type: "json" };
import zh from "../../apps/web/src/i18n/messages/zh/Dashboard/Admin/Overview.json" with { type: "json" };
import { createUserFixture } from "./admin-auth-cases.mjs";

const COPY = { en, ja, zh };
const DAY_MS = 86_400_000;
const TIMEOUT = 30_000;
const REPORTING_CURRENCY = "USD"; // First active plan in the reference app.
const PATH = "/dashboard/admin/overview";
const utcDay = (date) => date.toISOString().slice(0, 10);

async function readBaseline(sql, start, end) {
  const from = start.toISOString();
  const until = end.toISOString();
  const [row] = await sql`
    select coalesce(sum(amount_total::bigint - amount_refunded) filter (
        where created_at >= ${from}::timestamptz and created_at < ${until}::timestamptz
          and upper(currency) = ${REPORTING_CURRENCY}
      ), 0) as revenue,
      count(*) filter (where created_at >= ${from}::timestamptz and created_at < ${until}::timestamptz) as orders,
      coalesce(sum(amount_refunded) filter (
        where refunded_at >= ${from}::timestamptz and refunded_at < ${until}::timestamptz
          and upper(currency) = ${REPORTING_CURRENCY}
      ), 0) as refunds
    from orders
    where status in ('completed', 'partially_refunded', 'refunded')
      and (created_at >= ${from}::timestamptz or refunded_at >= ${from}::timestamptz)
  `;
  return { revenue: Number(row.revenue), orders: Number(row.orders), refunds: Number(row.refunds) };
}

async function checkTile(context, page, days, expected, phase) {
  const range = `${days}d`;
  const label = `${phase} ${range}`;
  const url = new URL(`${PATH}?range=${range}`, context.baseUrl);
  await page.goto(url.href, { waitUntil: "domcontentloaded" });
  assert.equal(new URL(page.url()).searchParams.get("range"), range, `${label}: explicit range`);

  const locale = await page.locator("html").getAttribute("lang");
  const copy = COPY[locale?.split("-")[0]];
  assert.ok(copy, `${label}: unexpected locale ${locale}`);
  await page
    .getByRole("heading", { name: copy.title, exact: true })
    .waitFor({ state: "visible", timeout: TIMEOUT });
  const rangeLink = page
    .getByRole("navigation", { name: copy.range.label })
    .getByRole("link", { name: copy.range[range], exact: true });
  assert.equal(await rangeLink.getAttribute("aria-current"), "page", `${label}: active range`);

  const tile = page.locator('[data-slot="card"]').filter({
    has: page
      .locator('[data-slot="card-description"]')
      .and(page.getByText(copy.kpi.revenue, { exact: true })),
  });
  const content = tile.locator('[data-slot="card-content"]');
  const value = content.locator(":scope > div");
  await value.waitFor({ state: "visible", timeout: TIMEOUT });
  const money = new Intl.NumberFormat(locale, { style: "currency", currency: REPORTING_CURRENCY });
  const footnote = copy.kpi.revenueFootnote
    .replace("{orders}", new Intl.NumberFormat(locale).format(expected.orders))
    .replace("{refunds}", money.format(expected.refunds / 100));
  assert.equal(
    await value.innerText(),
    money.format(expected.revenue / 100),
    `${label}: net revenue`,
  );
  assert.equal(
    await content.locator(":scope > p").innerText(),
    footnote,
    `${label}: orders and refunds`,
  );
}

async function withOrders(sql, buyer, fixtures, check) {
  const orderIds = await sql.begin(async (tx) => {
    const ids = [];
    for (const [status, currency, total, refunded, createdAt, refundedAt = null] of fixtures) {
      const [order] = await tx`
        insert into orders (user_id, plan_id, order_type, status, amount_total, amount_refunded,
          currency, provider, provider_order_id, created_at, refunded_at)
        values (${buyer.user.id}, 'credits-250', 'one_time', ${status}, ${total}, ${refunded},
          ${currency}, 'stripe', ${`overview-revenue-fixture-${randomUUID()}`},
          ${createdAt.toISOString()}::timestamptz, ${refundedAt?.toISOString() ?? null}::timestamptz)
        returning id
      `;
      ids.push(order.id);
    }
    return ids;
  });
  try {
    await check();
  } finally {
    await sql`delete from orders where user_id = ${buyer.user.id} and id in ${sql(orderIds)}`;
  }
}

async function run(context) {
  let stage = "fixture-admin";
  try {
    const { page } = await createUserFixture(context, {
      label: "overview-revenue-admin",
      role: "admin",
      displayName: "Synthetic Overview Admin",
    });
    stage = "fixture-buyer";
    const buyer = await createUserFixture(context, {
      label: "overview-revenue-buyer",
      displayName: "Synthetic Overview Buyer",
    });
    const { sql } = context;
    const now = new Date();
    const day = utcDay(now);
    const midnight = Date.parse(`${day}T00:00:00Z`);
    const startOf = (days) => new Date(midnight - (days - 1) * DAY_MS);
    const inSeven = startOf(7);
    const refundAt = new Date(inSeven.getTime() + DAY_MS);
    const tomorrow = new Date(midnight + DAY_MS);
    const justBefore = (date) => new Date(date.getTime() - 1);
    const outsideBoth = justBefore(startOf(30));
    const zero = { revenue: 0, orders: 0, refunds: 0 };
    const ranges = [
      { days: 7, extra: { revenue: 2609, orders: 4, refunds: 1302 } },
      { days: 30, extra: { revenue: 6930, orders: 5, refunds: 1302 } },
    ];
    for (const range of ranges) {
      stage = `baseline-db-${range.days}d`;
      range.baseline = await readBaseline(sql, startOf(range.days), now);
      stage = `baseline-ui-${range.days}d`;
      await checkTile(context, page, range.days, range.baseline, stage);
    }

    async function checkRange(range, extra, phase) {
      const { days, baseline } = range;
      const expected = {
        revenue: baseline.revenue + extra.revenue,
        orders: baseline.orders + extra.orders,
        refunds: baseline.refunds + extra.refunds,
      };
      stage = `${phase}-db-${days}d`;
      assert.equal(utcDay(new Date()), day, "UTC date changed mid-case; rerun on one UTC day");
      assert.deepEqual(await readBaseline(sql, startOf(days), now), expected, stage);
      stage = `${phase}-ui-${days}d`;
      await checkTile(context, page, days, expected, stage);
    }

    stage = "settled-fixtures";
    await withOrders(
      sql,
      buyer,
      [
        ["completed", "usd", 1234, 0, inSeven],
        ["partially_refunded", "USD", 1900, 525, inSeven, refundAt],
        ["refunded", "USD", 777, 777, inSeven, refundAt],
        ["completed", "EUR", 9876, 0, inSeven],
        ["pending", "USD", 7654, 0, inSeven],
        ["failed", "USD", 6543, 0, inSeven],
        ["completed", "USD", 4321, 0, justBefore(inSeven)],
        ["completed", "USD", 8765, 0, outsideBoth],
      ],
      async () => {
        for (const range of ranges) await checkRange(range, range.extra, "settled");
      },
    );

    // Independent refund-time control: the original order dates are outside both
    // windows. Only refunds inside the requested window change the footnote.
    stage = "refund-window-fixtures";
    await withOrders(
      sql,
      buyer,
      [
        ["partially_refunded", "USD", 2700, 615, outsideBoth, refundAt],
        ["refunded", "USD", 833, 833, outsideBoth, justBefore(inSeven)],
        ["refunded", "USD", 921, 921, outsideBoth, outsideBoth],
        ["refunded", "EUR", 456, 456, outsideBoth, refundAt],
      ],
      async () => {
        for (const range of ranges) {
          await checkRange(
            range,
            {
              ...zero,
              refunds: range.days === 7 ? 615 : 1448,
            },
            "refund-window",
          );
        }
      },
    );

    // Independent upper-bound controls. Always exercise both ranges and both
    // timestamps before reporting a red assertion, without mixing fixtures.
    const red = [];
    async function checkUpper(phase) {
      for (const range of ranges) {
        try {
          await checkRange(range, zero, phase);
        } catch (cause) {
          if (cause?.code !== "ERR_ASSERTION" || stage !== `${phase}-ui-${range.days}d`) {
            throw cause;
          }
          red.push({ stage, cause });
        }
      }
    }

    stage = "future-created-fixture";
    await withOrders(sql, buyer, [["completed", "USD", 5432, 0, tomorrow]], () =>
      checkUpper("future-created"),
    );

    stage = "future-refunded-fixture";
    await withOrders(
      sql,
      buyer,
      [["partially_refunded", "USD", 3100, 1249, outsideBoth, tomorrow]],
      () => checkUpper("future-refunded"),
    );

    stage = "page-errors";
    assert.equal((page.__referenceAuthErrors ?? []).length, 0, "Overview page errors");
    stage = "utc-day";
    assert.equal(utcDay(new Date()), day, "UTC date changed mid-case; rerun on one UTC day");
    if (red.length) {
      stage =
        "upper-" +
        red.map(({ stage }) => stage.replace("future-", "").replace("-ui-", "-")).join("-");
      throw new AggregateError(
        red.map(({ cause }) => cause),
        stage,
      );
    }
  } catch (cause) {
    const error = new Error(`admin-overview-revenue failed at ${stage}`, { cause });
    error.name = `Overview-${stage}`;
    throw error;
  }
}

export const extraCases = [{ name: "admin-overview-revenue", run }];
