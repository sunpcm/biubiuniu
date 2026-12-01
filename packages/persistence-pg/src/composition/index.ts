/** Explicit optional Auth/DB assembly. No environment reads, singleton, timer or DDL. */
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import type { BetterAuthPlugin } from "better-auth/types";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import {
  createAuth,
  assertAuthConfiguration,
  createStaticBillingPort,
  type AuthCapabilities,
  type CreateAuthDeps,
} from "@sunpcm/niu-auth";
import { createDatabase, type CreateDatabaseOptions, type DatabaseClient } from "@sunpcm/niu-db";
import { definePlugin, type Capability } from "@sunpcm/niu-runtime";
import { createAuthPolicyStore, createStaticAuthPgBillingQueries } from "../auth/index.js";
import * as authSchema from "../schema/auth.js";

type Schema = Record<string, unknown>;
export type PgAuthDb = PostgresJsDatabase<Schema>;

/** Idempotent ownership wrapper. Borrowed handles are never accepted/closed implicitly. */
export function createOwnedPgDatabase<TSchema extends Schema = Record<string, never>>(
  options: CreateDatabaseOptions<TSchema>,
): DatabaseClient<TSchema> {
  const handle = createDatabase(options);
  let closed: Promise<void> | undefined;
  return { ...handle, close: () => (closed ??= Promise.resolve().then(() => handle.close())) };
}

export function createPgAuthAdapter(db: PgAuthDb) {
  return drizzleAdapter(db, { provider: "pg", schema: authSchema });
}

export type AssemblePgAuthDeps<
  Caps extends AuthCapabilities = AuthCapabilities,
  Plugins extends readonly BetterAuthPlugin[] = readonly BetterAuthPlugin[],
> = Omit<CreateAuthDeps<Caps, Plugins>, "adapter"> & { db: PgAuthDb };

/** Synchronous compatibility path for applications that already own DB/policy/billing ports. */
export function assemblePgAuth<
  Caps extends AuthCapabilities,
  Plugins extends readonly BetterAuthPlugin[] = readonly BetterAuthPlugin[],
>(deps: AssemblePgAuthDeps<Caps, Plugins>) {
  const { db, ...auth } = deps;
  return createAuth({ ...auth, adapter: createPgAuthAdapter(db) });
}

export type StaticPgAuthDeps<
  Caps extends AuthCapabilities = AuthCapabilities,
  Plugins extends readonly BetterAuthPlugin[] = readonly BetterAuthPlugin[],
> = Omit<AssemblePgAuthDeps<Caps, Plugins>, "policyStore" | "billing"> & { seats: number };

/** One seats setting feeds both prechecks and the transaction-bound PG compensation query. */
export function createStaticPgAuth<
  Caps extends AuthCapabilities,
  Plugins extends readonly BetterAuthPlugin[] = readonly BetterAuthPlugin[],
>(deps: StaticPgAuthDeps<Caps, Plugins>) {
  const { seats, ...authDeps } = deps;
  const billing = createStaticBillingPort({ seats });
  const policyStore = createAuthPolicyStore({
    db: deps.db,
    billingQueries: createStaticAuthPgBillingQueries({ seats }),
  });
  return { auth: assemblePgAuth({ ...authDeps, billing, policyStore }), billing, policyStore };
}

export function createPgDatabasePlugin<TSchema extends Schema>(options: {
  provides: Capability<DatabaseClient<TSchema>>;
  database: CreateDatabaseOptions<TSchema>;
  /** Await an application-owned read-only compatibility gate, never a migration. */
  check: () => Promise<void>;
}) {
  return definePlugin({
    provides: options.provides,
    validate: () => {
      if (!options.database.connectionString?.trim())
        throw new Error("pg_composition_database_required");
      if (typeof options.check !== "function") throw new Error("pg_composition_check_required");
    },
    setup: async () => {
      await options.check();
      const handle = createOwnedPgDatabase(options.database);
      return { value: handle, close: handle.close };
    },
  });
}

export function createStaticPgAuthPlugin<
  TSchema extends Schema,
  Caps extends AuthCapabilities,
  Plugins extends readonly BetterAuthPlugin[] = readonly BetterAuthPlugin[],
>(options: {
  provides: Capability<ReturnType<typeof createStaticPgAuth<Caps, Plugins>>>;
  database: Capability<DatabaseClient<TSchema>>;
  auth: Omit<StaticPgAuthDeps<Caps, Plugins>, "db">;
}) {
  return definePlugin({
    provides: options.provides,
    requires: [options.database],
    validate: () => {
      if (!options.auth.secret?.trim()) throw new Error("pg_composition_secret_required");
      if (!Number.isSafeInteger(options.auth.seats) || options.auth.seats < 1)
        throw new Error("pg_composition_seats_invalid");
      assertAuthConfiguration({
        ...options.auth,
        billing: createStaticBillingPort({ seats: options.auth.seats }),
      });
    },
    setup: ({ get }) => ({
      value: createStaticPgAuth({ ...options.auth, db: get(options.database).db }),
    }),
  });
}
