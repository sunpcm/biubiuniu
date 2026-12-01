import assert from "node:assert/strict";
import { fork, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { appendFileSync } from "node:fs";
import { createServer } from "node:net";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import test from "node:test";
import postgres from "postgres";
import { configuration } from "../gate.mjs";
import { createCapability, createRuntime, definePlugin } from "@sunpcm/niu-runtime";
import { createPgDatabasePlugin } from "@sunpcm/niu-persistence-pg/composition";
const fetch = (url, options = {}) =>
  globalThis.fetch(url, { ...options, signal: AbortSignal.timeout(10000) });

async function origin() {
  const reservation = createServer();
  await new Promise((resolve) => reservation.listen(0, "127.0.0.1", resolve));
  const port = reservation.address().port;
  await new Promise((resolve) => reservation.close(resolve));
  return `http://127.0.0.1:${port}`;
}

async function launch(overrides = {}, ready = true) {
  const base = await origin();
  const child = fork("./server.mjs", [], {
    env: { ...process.env, ...overrides, SAMPLE_AUTH_ORIGIN: base, NODE_ENV: "production" },
    stdio: ["ignore", "pipe", "pipe", "ipc"],
  });
  const mailbox = new Map();
  let isReady = false;
  child.on("message", (message) => {
    if (message.type === "ready") isReady = true;
    if (message.type === "otp") mailbox.set(message.email, message.otp);
  });
  for (const stream of [child.stdout, child.stderr])
    stream.on("data", (chunk) =>
      appendFileSync(join(process.env.SAMPLE_AUTH_EVIDENCE, "server.log"), chunk),
    );
  const exited = new Promise((resolve) =>
    child.once("exit", (code, signal) => resolve({ code, signal })),
  );
  for (let attempt = 0; attempt < 400; attempt++) {
    if (isReady || child.exitCode !== null || child.signalCode) break;
    await delay(50);
  }
  if (ready && !isReady) {
    child.kill("SIGKILL");
    await exited;
    assert.fail("Real server did not become ready; inspect server.log");
  }
  return {
    base,
    child,
    mailbox,
    exited,
    async stop() {
      if (child.exitCode === null && !child.signalCode) child.send({ type: "shutdown" });
      const result = await Promise.race([
        exited,
        delay(10000, undefined, { ref: false }).then(() => null),
      ]);
      if (!result) {
        child.kill("SIGKILL");
        await exited;
        throw new Error("Sample did not close its resources");
      }
      return result;
    },
  };
}

test(
  "published auth-only consumer: migrations, HTTP sessions/organizations and read-only startup",
  { timeout: 120000 },
  async (t) => {
    const config = configuration();
    const sql = postgres(config.url, { max: 2 });
    t.after(() => sql.end());
    const cli = (overrides = {}) =>
      spawnSync(process.execPath, ["gate.mjs", "migrate"], {
        env: { ...process.env, ...overrides },
        encoding: "utf8",
      });
    const first = cli();
    assert.equal(first.status, 0, first.stderr);
    const migrationResult = (result) => JSON.parse(result.stdout.trim().split("\n").at(-1));
    assert.deepEqual(migrationResult(first).applied, ["auth"]);
    const again = cli();
    assert.equal(again.status, 0);
    assert.deepEqual(migrationResult(again), { applied: [], skipped: ["auth"] });

    async function snapshot() {
      const tables =
        await sql`select tablename from pg_tables where schemaname='public' order by tablename`;
      const structure = await sql`select table_name,column_name,data_type,is_nullable,column_default
      from information_schema.columns where table_schema='public' order by table_name,ordinal_position`;
      const relations =
        await sql`select c.relname,c.relkind from pg_class c join pg_namespace n on n.oid=c.relnamespace
      where n.nspname='public' order by c.relname,c.relkind`;
      const indexes = await sql`select tablename,indexname,indexdef from pg_indexes
      where schemaname='public' order by tablename,indexname`;
      const constraints = await sql`select c.conname,pg_get_constraintdef(c.oid) as definition
      from pg_constraint c join pg_namespace n on n.oid=c.connamespace where n.nspname='public' order by c.conname`;
      const enums = await sql`select t.typname,e.enumlabel,e.enumsortorder from pg_type t
      join pg_namespace n on n.oid=t.typnamespace join pg_enum e on e.enumtypid=t.oid
      where n.nspname='public' order by t.typname,e.enumsortorder`;
      const contents = [];
      for (const { tablename } of tables)
        contents.push([
          tablename,
          await sql`select row_to_json(t)::text as row from ${sql(tablename)} t order by row_to_json(t)::text`,
        ]);
      return createHash("sha256")
        .update(JSON.stringify({ structure, relations, indexes, constraints, enums, contents }))
        .digest("hex");
    }

    await t.test(
      "auth profile creates only identity/organization tables and two journals",
      async () => {
        const rows =
          await sql`select tablename from pg_tables where schemaname='public' order by tablename`;
        assert.deepEqual(
          rows.map((row) => row.tablename),
          [
            "_niu_migration_journal",
            "_niu_migration_profile",
            "account",
            "invitation",
            "member",
            "organization",
            "session",
            "user",
            "user_source",
            "verification",
          ],
        );
      },
    );
    await t.test("wrong database, role and port refuse migration without writes", async () => {
      const before = await snapshot();
      for (const overrides of [
        { SAMPLE_AUTH_EXPECTED_DATABASE: "nexty_sample_auth_deadbeef" },
        { SAMPLE_AUTH_EXPECTED_ROLE: "another_role" },
        { SAMPLE_AUTH_EXPECTED_PORT: "1" },
      ])
        assert.equal(cli(overrides).status, 1);
      assert.equal(await snapshot(), before);
    });

    const beforeStart = await snapshot();
    const server = await launch();
    t.after(async () => {
      await server.stop();
    });
    await t.test("compatible startup is read-only and serves the authored UI", async () => {
      assert.equal(await snapshot(), beforeStart);
      const page = await fetch(server.base);
      assert.equal(page.status, 200);
      assert.match(await page.text(), /账号与工作区/);
      assert.equal((await fetch(server.base + "/api/workspace")).status, 401);
    });

    await t.test(
      "public DB plugin closes real connections after success and dependent start failure",
      async () => {
        const database = createCapability("owned-database");
        const failure = createCapability("start-failure");
        const options = {
          provides: database,
          database: {
            connectionString: config.url,
            applicationName: "sample-plugin-owned",
            maxConnections: 1,
          },
          check: async () => {},
        };
        const host = await createRuntime([createPgDatabasePlugin(options)]);
        await host.get(database).client`select 1`;
        const first = host.close();
        assert.equal(first, host.close());
        await first;
        await assert.rejects(
          createRuntime([
            createPgDatabasePlugin(options),
            definePlugin({
              provides: failure,
              requires: [database],
              setup: async ({ get }) => {
                await get(database).client`select 1`;
                return {
                  value: null,
                  start: () => {
                    throw new Error("synthetic dependent failure");
                  },
                };
              },
            }),
          ]),
          /synthetic dependent failure/,
        );
        const [connections] = await sql`select count(*)::int as count from pg_stat_activity
        where datname=current_database() and application_name='sample-plugin-owned'`;
        assert.equal(connections.count, 0);
      },
    );
    const post = (path, body, cookie = "", requestOrigin = server.base) =>
      fetch(server.base + "/api/auth/" + path, {
        method: "POST",
        headers: { "content-type": "application/json", origin: requestOrigin, cookie },
        body: JSON.stringify(body),
      });
    const emailA = "a@sample.invalid";
    const emailB = "b@sample.invalid";
    async function otp(email) {
      server.mailbox.delete(email);
      assert.equal(
        (await post("email-otp/send-verification-otp", { email, type: "sign-in" })).status,
        200,
      );
      for (let i = 0; i < 50 && !server.mailbox.has(email); i++) await delay(20);
      assert.equal(typeof server.mailbox.get(email), "string");
      return server.mailbox.get(email);
    }
    async function login(email) {
      const response = await post("sign-in/email-otp", { email, otp: await otp(email) });
      assert.equal(response.status, 200);
      const cookie = response.headers
        .getSetCookie()
        .map((value) => value.split(";")[0])
        .join("; ");
      assert.ok(cookie);
      return { cookie, user: (await response.json()).user };
    }
    const a = await login(emailA);
    const b = await login(emailB);
    const context = (cookie, organizationId) =>
      fetch(
        server.base +
          "/api/workspace" +
          (organizationId ? `?organizationId=${organizationId}` : ""),
        { headers: { cookie } },
      );
    await t.test(
      "first OTP registers users, sessions are independent and Origin is enforced",
      async () => {
        assert.notEqual(a.user.id, b.user.id);
        assert.equal((await (await context(a.cookie)).json()).userId, a.user.id);
        assert.equal((await (await context(b.cookie)).json()).userId, b.user.id);
        assert.equal((await post("sign-out", {}, a.cookie, "http://wrong.invalid")).status, 403);
        assert.equal((await post("sign-in/email-otp", { email: emailA, otp: "xxxxxx" })).ok, false);
      },
    );
    await t.test("expired and reused OTPs are refused", async () => {
      const expired = await otp(emailA);
      const changed = await sql`update verification set expires_at=to_timestamp(0)
      where identifier like ${"%" + emailA + "%"} returning id`;
      assert.ok(changed.length > 0);
      assert.equal((await post("sign-in/email-otp", { email: emailA, otp: expired })).ok, false);
      const code = await otp(emailA);
      assert.equal((await post("sign-in/email-otp", { email: emailA, otp: code })).status, 200);
      assert.equal((await post("sign-in/email-otp", { email: emailA, otp: code })).ok, false);
    });
    let o1;
    let o2;
    await t.test(
      "create/list/switch two organizations and return to personal workspace",
      async () => {
        async function create(name) {
          const response = await post("organization/create", { name, slug: name }, a.cookie);
          assert.equal(response.status, 200);
          return (await response.json()).id;
        }
        o1 = await create("sample-one");
        o2 = await create("sample-two");
        for (const organizationId of [o1, o2, null]) {
          assert.equal(
            (await post("organization/set-active", { organizationId }, a.cookie)).status,
            200,
          );
          assert.equal((await (await context(a.cookie)).json()).organizationId, organizationId);
        }
        const listed = await fetch(server.base + "/api/auth/organization/list", {
          headers: { cookie: a.cookie },
        });
        assert.deepEqual((await listed.json()).map((row) => row.id).sort(), [o1, o2].sort());
      },
    );
    await t.test("non-members cannot switch/read another organization", async () => {
      assert.equal(
        (await post("organization/set-active", { organizationId: o1 }, b.cookie)).ok,
        false,
      );
      assert.equal((await context(b.cookie, o1)).status, 403);
    });
    await t.test(
      "removed live membership immediately invalidates an active workspace",
      async () => {
        const invitation = await post(
          "organization/invite-member",
          { email: emailB, role: "member", organizationId: o1 },
          a.cookie,
        );
        assert.equal(invitation.status, 200);
        const invitationId = (await invitation.json()).id;
        assert.equal(
          (await post("organization/accept-invitation", { invitationId }, b.cookie)).status,
          200,
        );
        assert.equal(
          (await post("organization/set-active", { organizationId: o1 }, b.cookie)).status,
          200,
        );
        assert.equal((await context(b.cookie, o1)).status, 200);
        await sql`delete from member where organization_id=${o1} and user_id=${b.user.id}`;
        assert.equal((await context(b.cookie, o1)).status, 403);
        assert.equal((await (await context(b.cookie)).json()).organizationId, null);
      },
    );
    await t.test(
      "five static seats converge under parallel invitations and full precheck rejects",
      async () => {
        const responses = await Promise.all(
          Array.from({ length: 8 }, (_, index) =>
            post(
              "organization/invite-member",
              { email: `seat-${index}@sample.invalid`, role: "member", organizationId: o2 },
              a.cookie,
            ),
          ),
        );
        assert.ok(responses.some((response) => !response.ok));
        const [row] = await sql`select
      (select count(*)::int from member where organization_id=${o2}) as members,
      (select count(*)::int from invitation where organization_id=${o2} and status='pending') as invitations`;
        assert.equal(row.members + row.invitations, 5);
        assert.equal(
          (
            await post(
              "organization/invite-member",
              { email: "overflow@sample.invalid", role: "member", organizationId: o2 },
              a.cookie,
            )
          ).status,
          403,
        );
      },
    );
    await t.test(
      "fresh bans and sign-out invalidate sessions without affecting another user",
      async () => {
        await sql`update "user" set banned=true where id=${a.user.id}`;
        assert.equal((await context(a.cookie)).status, 401);
        await sql`update "user" set banned=false where id=${a.user.id}`;
        assert.equal((await post("sign-out", {}, a.cookie)).status, 200);
        assert.equal((await context(a.cookie)).status, 401);
        assert.equal((await context(b.cookie)).status, 200);
        const again = await login(emailA);
        assert.equal(again.user.id, a.user.id);
        assert.equal((await context(again.cookie)).status, 200);
      },
    );
    assert.equal((await server.stop()).code, 0);

    let checksum;
    for (const [label, damage, restore] of [
      [
        "missing auth table",
        () => sql`alter table session rename to session_hidden`,
        () => sql`alter table session_hidden rename to session`,
      ],
      [
        "missing profile activation",
        () =>
          sql`update _niu_migration_profile set profile_name='disabled' where profile_name='auth'`,
        () =>
          sql`update _niu_migration_profile set profile_name='auth' where profile_name='disabled'`,
      ],
      [
        "unsupported contract",
        () => sql`update _niu_migration_journal set contract_version=999`,
        () => sql`update _niu_migration_journal set contract_version=1`,
      ],
      [
        "checksum drift",
        async () => {
          const [row] =
            await sql`select checksum from _niu_migration_journal where module_name='auth'`;
          checksum = row.checksum;
          await sql`update _niu_migration_journal set checksum=repeat('0',64) where module_name='auth'`;
        },
        () => sql`update _niu_migration_journal set checksum=${checksum} where module_name='auth'`,
      ],
    ])
      await t.test(
        `startup refuses ${label}, exits 1 and changes no data/schema/journals`,
        async () => {
          await damage();
          try {
            const before = await snapshot();
            const refused = await launch({}, false);
            const result = await refused.stop();
            assert.equal(result.code, 1);
            assert.equal(await snapshot(), before);
            await assert.rejects(fetch(refused.base));
          } finally {
            await restore();
          }
        },
      );
  },
);
