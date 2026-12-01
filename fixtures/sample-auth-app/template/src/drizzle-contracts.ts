import type { Logger, TablesRelationalConfig } from "drizzle-orm";
import type { PgDialect } from "drizzle-orm/pg-core";
import type { PgPolicyConfig } from "drizzle-orm/pg-core/policies";
import type { PreparedQueryConfig } from "drizzle-orm/pg-core/session";
import { PgPolicy, pgPolicy } from "drizzle-orm/pg-core/policies";
import {
  PostgresJsPreparedQuery,
  PostgresJsSession,
} from "drizzle-orm/postgres-js/session";
import type { Cache } from "drizzle-orm/cache/core";
import type { Sql, TransactionSql } from "postgres";

type FullSchema = Record<string, unknown>;

declare const sql: Sql;
declare const transaction: TransactionSql;
declare const dialect: PgDialect;
declare const logger: Logger;
declare const cache: Cache;

const sqlSession = new PostgresJsSession<Sql, FullSchema, TablesRelationalConfig>(
  sql,
  dialect,
  undefined,
);
const transactionSession = new PostgresJsSession<
  TransactionSql,
  FullSchema,
  TablesRelationalConfig
>(transaction, dialect, undefined);

void sqlSession.transaction;
void transactionSession.transaction;

const unsafeOnly = { unsafe: sql.unsafe } satisfies Pick<Sql, "unsafe">;
new PostgresJsPreparedQuery<PreparedQueryConfig>(
  unsafeOnly,
  "select 1",
  [],
  logger,
  cache,
  undefined,
  undefined,
  undefined,
  false,
);

// Session and nested transaction runtime paths also call Sql.begin and
// TransactionSql.savepoint, so an unsafe-only object is not a valid session client.
// @ts-expect-error PostgresJsSession requires the complete Sql or TransactionSql surface.
new PostgresJsSession(unsafeOnly, dialect, undefined);

const emptyPolicy = pgPolicy("empty");
const configuredPolicy = pgPolicy("configured", {
  as: undefined,
  for: undefined,
  to: undefined,
  using: undefined,
  withCheck: undefined,
});
const constructedPolicy = new PgPolicy("constructed", { as: "permissive" });

const emptyPolicyAs: PgPolicyConfig["as"] = emptyPolicy.as;
const configuredPolicyFor: PgPolicyConfig["for"] = configuredPolicy.for;
const constructedPolicyName: string = constructedPolicy.name;
void emptyPolicyAs;
void configuredPolicyFor;
void constructedPolicyName;

// @ts-expect-error The input statement kind remains closed to SQL policy semantics.
pgPolicy("invalid-as", { as: "unknown" });
