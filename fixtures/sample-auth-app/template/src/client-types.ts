import { createAuthClientInstance } from "@sunpcm/niu-auth/client";

const client = createAuthClientInstance({
  capabilities: {
    emailOTP: true,
    organization: true,
    admin: true,
  },
});

export async function checkClientTypeSurface(): Promise<void> {
  await client.organization.create({ name: "Sample", slug: "sample" });
  await client.signIn.emailOtp({ email: "person@example.test", otp: "123456" });
  await client.admin.listUsers({ query: { limit: 10 } });

  const activeOrganization = client.useActiveOrganization();
  const organizations = client.useListOrganizations();
  const activeMember = client.useActiveMember();
  const session = client.useSession();

  void activeOrganization.data;
  void organizations.data;
  void activeMember.data;
  void session.data;

  // @ts-expect-error organization.create requires both name and slug.
  await client.organization.create({ slug: "missing-name" });
  // @ts-expect-error email OTP sign-in requires the OTP value.
  await client.signIn.emailOtp({ email: "person@example.test" });
  // @ts-expect-error the sort direction is a closed union.
  await client.admin.listUsers({ query: { sortDirection: "sideways" } });
  // @ts-expect-error React auth hooks do not expose vanilla nanostore helpers.
  session.get();
}
