import { pathToFileURL } from "node:url";
import { createDatabase } from "@sunpcm/niu-db";
import { checkProfileCompatibility, runMigrations } from "@sunpcm/niu-persistence-pg/migrations";

export function configuration(env = process.env) {
  const raw = env.SAMPLE_AUTH_DATABASE_URL;
  if (!raw) throw new Error("SAMPLE_AUTH_DATABASE_REQUIRED");
  const url = new URL(raw);
  const database = env.SAMPLE_AUTH_EXPECTED_DATABASE;
  const role = env.SAMPLE_AUTH_EXPECTED_ROLE;
  const port = env.SAMPLE_AUTH_EXPECTED_PORT;
  if (
    url.protocol !== "postgresql:" ||
    url.hostname !== "127.0.0.1" ||
    url.port !== port ||
    !/^nexty_sample_auth_[a-f0-9]+$/.test(database ?? "") ||
    role !== "sample_auth_test" ||
    decodeURIComponent(url.pathname.slice(1)) !== database ||
    decodeURIComponent(url.username) !== role
  )
    throw new Error("SAMPLE_AUTH_IDENTITY_REFUSED");
  const origin = new URL(env.SAMPLE_AUTH_ORIGIN ?? "");
  if (
    origin.protocol !== "http:" ||
    origin.hostname !== "127.0.0.1" ||
    !origin.port ||
    origin.origin !== env.SAMPLE_AUTH_ORIGIN
  )
    throw new Error("SAMPLE_AUTH_ORIGIN_REFUSED");
  if (!env.SAMPLE_AUTH_SECRET || env.SAMPLE_AUTH_SECRET.length < 32)
    throw new Error("SAMPLE_AUTH_SECRET_REQUIRED");
  return {
    url: raw,
    origin: origin.origin,
    secret: env.SAMPLE_AUTH_SECRET,
    database,
    role,
    guard: (actualDatabase, actualRole) => {
      if (actualDatabase !== database || actualRole !== role)
        throw new Error("SAMPLE_AUTH_IDENTITY_REFUSED");
    },
  };
}

export async function assertIdentity(config) {
  const handle = createDatabase({
    connectionString: config.url,
    maxConnections: 1,
    connectTimeout: 3,
  });
  try {
    const [row] = await handle.client`select current_database() as database, current_user as role,
      current_setting('server_version_num')::integer as version`;
    config.guard(row.database, row.role);
    if (Math.floor(row.version / 10000) !== 16) throw new Error("SAMPLE_AUTH_REQUIRES_PG16");
  } finally {
    await handle.close();
  }
}

export async function databaseReady() {
  const config = configuration();
  await assertIdentity(config);
  const result = await checkProfileCompatibility({
    url: config.url,
    profile: "auth",
    guard: config.guard,
    supportedContractVersions: [1],
    requireProfileActivation: true,
    verifySchema: true,
  });
  if (!result.compatible) throw new Error("SAMPLE_AUTH_DATABASE_INCOMPATIBLE");
  return config;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    if (process.argv[2] !== "migrate") throw new Error("SAMPLE_AUTH_UNKNOWN_COMMAND");
    const config = configuration();
    await assertIdentity(config);
    const result = await runMigrations({
      url: config.url,
      profile: "auth",
      guard: config.guard,
      verifySchema: true,
    });
    console.log(JSON.stringify({ applied: result.applied, skipped: result.skipped }));
  } catch {
    console.error("SAMPLE_AUTH_MIGRATION_REFUSED");
    process.exitCode = 1;
  }
}
