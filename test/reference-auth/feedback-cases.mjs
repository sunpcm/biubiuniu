/** Feedback acceptance through the real UI, using isolated synthetic accounts. */
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { createUserFixture } from "./admin-auth-cases.mjs";

const TIMEOUT = 30_000;
const MY_FEEDBACK = "/dashboard/my-feedbacks";
const ADMIN_FEEDBACK = "/dashboard/admin/feedbacks";
const SEND = /^(发送反馈|Send Feedback)$/;
const DETAIL = /^(反馈详情|Feedback Detail)$/;
const NO_REPLIES = /^(暂无回复|No replies yet)$/;
const SUBMITTED = /^(已提交|Submitted)$/;
const UNDER_REVIEW = /^(审核中|Under Review)$/;
const FEATURE_TYPE = /^(功能建议|Feature Request)$/;
const REPLY_INPUT = /^(写下你的回复\.\.\.|Write your reply\.\.\.)$/;

async function visible(locator) {
  await locator.waitFor({ state: "visible", timeout: TIMEOUT });
}

async function openFeedback(page, admin = false) {
  const path = admin ? ADMIN_FEEDBACK : MY_FEEDBACK;
  const name = admin ? /^(用户反馈|Feedbacks)$/ : /^(我的反馈|My Feedback)$/;
  const link = page.getByRole("link", { name, exact: true });
  await visible(link);
  await link.click({ timeout: TIMEOUT });
  await page.waitForURL((url) => url.pathname === path, { timeout: TIMEOUT });
}

function feedbackCard(page, title) {
  return page.locator('[data-slot="card"]').filter({
    has: page.getByRole("heading", { name: title, exact: true }),
  });
}

async function snapshot(context, actor) {
  const feedback = await context.sql`
    select id, user_id, submitter_email, type, title, description, priority, status
    from feedback where user_id = ${actor.user.id} order by id
  `;
  const replies = await context.sql`
    select r.id, r.feedback_id, r.author_id, r.author_email, r.is_admin, r.content
    from feedback_replies r join feedback f on f.id = r.feedback_id
    where f.user_id = ${actor.user.id} order by r.id
  `;
  return { feedback: [...feedback], replies: [...replies] };
}

async function readCard(page, fixture, status, reply) {
  const card = feedbackCard(page, fixture.title);
  await visible(card);
  await visible(card.getByText(fixture.description, { exact: true }));
  await visible(card.getByText(FEATURE_TYPE, { exact: true }));
  await visible(card.getByText(status, { exact: true }));
  if (reply) {
    await visible(card.getByText(reply, { exact: false }));
  }
  return card;
}

async function readOwnDetail(page, fixture, status, reply) {
  const card = await readCard(page, fixture, status, reply);
  await card.click({ timeout: TIMEOUT });
  const sheet = page.getByRole("dialog", { name: DETAIL });
  await visible(sheet);
  await visible(sheet.getByRole("heading", { name: fixture.title, exact: true }));
  await visible(sheet.getByText(fixture.description, { exact: true }));
  await visible(sheet.getByText(FEATURE_TYPE, { exact: true }));
  await visible(sheet.getByText(status, { exact: true }));
  if (reply) {
    await visible(sheet.getByRole("heading", { name: /^(回复|Replies) \(1\)$/ }));
    await visible(sheet.getByText(reply, { exact: true }));
    await visible(sheet.getByText(/^(管理员|Admin) · /));
  } else {
    await visible(sheet.getByText(NO_REPLIES, { exact: true }));
  }
  await page.keyboard.press("Escape");
  await sheet.waitFor({ state: "hidden", timeout: TIMEOUT });
}

async function submit(context, actor, fixture) {
  const { page } = actor;
  await openFeedback(page);
  await visible(page.getByRole("heading", { name: /^(暂无反馈|No feedback yet)$/ }));
  assert.deepEqual(await snapshot(context, actor), { feedback: [], replies: [] });
  // Empty state and toolbar both offer Send Feedback; use the toolbar's first button.
  await page.getByRole("button", { name: SEND, exact: true }).first().click({ timeout: TIMEOUT });
  const dialog = page.getByRole("dialog", { name: SEND });
  await visible(dialog);
  await dialog.getByRole("combobox").click({ timeout: TIMEOUT });
  await page.getByRole("option", { name: FEATURE_TYPE, exact: true }).click({ timeout: TIMEOUT });
  await dialog
    .getByPlaceholder(/^(简要描述你的反馈|Brief summary of your feedback)$/)
    .fill(fixture.title);
  await dialog
    .getByPlaceholder(/^(详细描述你的反馈\.\.\.|Describe your feedback in detail\.\.\.)$/)
    .fill(fixture.description);
  await dialog
    .getByRole("button", { name: /^(提交|Submit)$/, exact: true })
    .click({ timeout: TIMEOUT });
  await dialog.waitFor({ state: "hidden", timeout: TIMEOUT });
  // The new card must appear on the same page without manual refresh or navigation.
  await readOwnDetail(page, fixture, SUBMITTED);

  const state = await snapshot(context, actor);
  assert.equal(state.feedback.length, 1, "UI submission must create exactly one feedback");
  const { id, ...stored } = state.feedback[0];
  assert.ok(id, "Feedback id is required");
  assert.deepEqual(stored, {
    user_id: actor.user.id,
    submitter_email: actor.email,
    type: "feature_request",
    title: fixture.title,
    description: fixture.description,
    priority: "medium",
    status: "submitted",
  });
  assert.deepEqual(state.replies, [], "New feedback must have no replies");
  return state;
}

async function adminReply(admin, target, fixture, reply) {
  const { page } = admin;
  await openFeedback(page, true);
  const search = page.getByPlaceholder("Search by title, description, email...", { exact: true });
  await search.fill(fixture.title);
  const row = page.getByRole("row").filter({
    has: page.getByText(fixture.title, { exact: true }),
  });
  await visible(row);
  await visible(row.getByText(target.email, { exact: true }));
  await visible(row.getByText("feature request", { exact: true }));
  await visible(row.getByRole("combobox").filter({ hasText: /^submitted$/ }));
  await row.getByRole("button", { name: "View feedback", exact: true }).click({ timeout: TIMEOUT });

  const sheet = page.getByRole("dialog", { name: DETAIL });
  await visible(sheet.getByRole("heading", { name: fixture.title, exact: true }));
  await visible(sheet.getByText(target.email, { exact: true }));
  await visible(sheet.getByText(fixture.description, { exact: true }));
  await visible(sheet.getByText(NO_REPLIES, { exact: true }));
  await sheet
    .getByRole("combobox")
    .filter({ hasText: /^submitted$/ })
    .click({ timeout: TIMEOUT });
  await page.getByRole("option", { name: "under review", exact: true }).click({ timeout: TIMEOUT });
  await visible(sheet.getByRole("combobox").filter({ hasText: /^under review$/ }));

  await sheet.getByPlaceholder(REPLY_INPUT).fill(reply);
  await sheet
    .getByRole("button", { name: /^(回复|Reply)$/, exact: true })
    .click({ timeout: TIMEOUT });
  await visible(sheet.getByRole("heading", { name: /^(回复|Replies) \(1\)$/ }));
  await visible(sheet.getByText(reply, { exact: true }));
  await visible(sheet.getByText(/^(管理员|Admin) · /));
  await page.keyboard.press("Escape");
  await sheet.waitFor({ state: "hidden", timeout: TIMEOUT });
  await visible(row.getByRole("combobox").filter({ hasText: /^under review$/ }));
}

async function run(context) {
  const token = randomUUID().slice(0, 12);
  const target = await createUserFixture(context, {
    label: "feedback-author",
    displayName: "Synthetic Feedback Author",
  });
  const control = await createUserFixture(context, {
    label: "feedback-control",
    displayName: "Synthetic Feedback Control",
  });
  const admin = await createUserFixture(context, {
    label: "feedback-admin",
    role: "admin",
    displayName: "Synthetic Feedback Admin",
  });
  const targetFixture = {
    title: `Synthetic feedback author ${token}`,
    description: `Synthetic request for a clearer dashboard feedback view ${token}.`,
  };
  const controlFixture = {
    title: `Synthetic feedback control ${token}`,
    description: `Independent synthetic request about feedback browsing ${token}.`,
  };
  const reply = `Synthetic administrator response ${token}: we are reviewing the suggestion.`;

  const before = await submit(context, target, targetFixture);
  const controlBefore = await submit(context, control, controlFixture);
  await target.page.reload({ waitUntil: "domcontentloaded" });
  await readCard(target.page, targetFixture, SUBMITTED);
  assert.equal(await feedbackCard(target.page, controlFixture.title).count(), 0);
  assert.equal(await feedbackCard(control.page, targetFixture.title).count(), 0);

  await adminReply(admin, target, targetFixture, reply);
  const after = await snapshot(context, target);
  assert.deepEqual(after.feedback, [{ ...before.feedback[0], status: "under_review" }]);
  assert.equal(after.replies.length, 1, "Admin reply must create one row");
  const { id, ...storedReply } = after.replies[0];
  assert.ok(id, "Reply id is required");
  assert.deepEqual(storedReply, {
    feedback_id: before.feedback[0].id,
    author_id: admin.user.id,
    author_email: admin.email,
    is_admin: true,
    content: reply,
  });
  assert.deepEqual(await snapshot(context, control), controlBefore, "Control feedback changed");

  await target.page.reload({ waitUntil: "domcontentloaded" });
  await readOwnDetail(target.page, targetFixture, UNDER_REVIEW, reply);
  assert.equal(await feedbackCard(target.page, controlFixture.title).count(), 0);
  await control.page.reload({ waitUntil: "domcontentloaded" });
  await readOwnDetail(control.page, controlFixture, SUBMITTED);
  assert.equal(await feedbackCard(control.page, targetFixture.title).count(), 0);
  assert.equal(await control.page.getByText(reply, { exact: false }).count(), 0);
  for (const actor of [target, control, admin]) {
    assert.equal((actor.page.__referenceAuthErrors ?? []).length, 0, "Feedback UI page errors");
  }
}

export const extraCases = [{ name: "feedback", run }];
