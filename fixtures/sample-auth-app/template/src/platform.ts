import type { DatabaseClient } from "@sunpcm/niu-db";
import { createCapability, createRuntime } from "@sunpcm/niu-runtime";
import {
  createPgDatabasePlugin,
  createStaticPgAuthPlugin,
  type createStaticPgAuth,
} from "@sunpcm/niu-persistence-pg/composition";
import * as schema from "@sunpcm/niu-persistence-pg/schema/auth";
import {
  createNextAuthPlugins,
  createNextRequestSignal,
  createNextServerGuards,
} from "@sunpcm/niu-next";
import { configuration, databaseReady } from "../gate.mjs";
import { observeOperation, observeRuntime } from "./observability";

type SampleAuth = ReturnType<
  typeof createStaticPgAuth<
    { emailOTP: true; organization: true },
    ReturnType<typeof createNextAuthPlugins>
  >
>;
const database = createCapability<DatabaseClient<typeof schema>>("sample-auth.database");
const authentication = createCapability<SampleAuth>("sample-auth.authentication");

async function assemble() {
  const config = configuration();
  const host = await createRuntime(
    [
      createPgDatabasePlugin({
        provides: database,
        database: { connectionString: config.url, schema, maxConnections: 5 },
        check: async () => {
          await observeOperation(
            "database.compatibility_check",
            "database_check_failed",
            databaseReady,
          );
        },
      }),
      createStaticPgAuthPlugin({
        provides: authentication,
        database,
        auth: {
          seats: 5,
          site: { name: "Auth 组织样板", url: config.origin },
          baseURL: config.origin,
          trustedOrigins: [config.origin],
          secret: config.secret,
          capabilities: { emailOTP: true, organization: true },
          plugins: createNextAuthPlugins(),
          requestSignal: createNextRequestSignal(),
          signupGuard: { isEmailBlocked: async () => false, isIpBlocked: async () => false },
          redis: null,
          mail: {
            sendVerificationOtp: async ({ email, otp }) => {
              if (!process.send) throw new Error("SYNTHETIC_INBOX_NOT_ATTACHED");
              process.send({ type: "otp", email, otp });
            },
            sendOrganizationInvitation: async () => {},
          },
        },
      }),
    ],
    { observer: { record: observeRuntime } },
  );
  const { auth, policyStore } = host.get(authentication);
  const guards = createNextServerGuards({ auth, policyStore });
  globals[closeKey] = host.close;
  return { auth, guards };
}

const applicationKey = Symbol.for("sample-auth.application");
const closeKey = Symbol.for("sample-auth.close");
const globals = globalThis as typeof globalThis & {
  [applicationKey]?: ReturnType<typeof assemble>;
  [closeKey]?: () => Promise<void>;
};
export function getApplication() {
  return (globals[applicationKey] ??= assemble());
}

export async function checkServerTypeSurface(): Promise<void> {
  const { auth } = await getApplication();
  await auth.api.getSession({ headers: new Headers() });
  // @ts-expect-error unknown Better Auth server actions must not be accepted.
  await auth.api.unknownAction({});
}
