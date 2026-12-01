import { createAuthClient } from "better-auth/client";
import {
  adminClient,
  organizationClient,
} from "better-auth/client/plugins";
import { createAccessControl } from "better-auth/plugins/access";

const customAccessControl = createAccessControl({
  1: ["read"] as const,
  posts: ["read", "write"] as const,
});

const adminRoles = {
  auditor: customAccessControl.newRole({
    1: ["read"],
    posts: ["read"],
  }),
  writer: customAccessControl.newRole({ posts: ["write"] }),
};

const organizationRoles = {
  owner: customAccessControl.newRole({
    1: ["read"],
    posts: ["read", "write"],
  }),
  billing: customAccessControl.newRole({ posts: ["read"] }),
};

const authClient = createAuthClient({
  plugins: [
    adminClient({
      ac: customAccessControl,
      roles: adminRoles,
    }),
    organizationClient({
      ac: customAccessControl,
      roles: organizationRoles,
      schema: {
        member: {
          additionalFields: {
            role: { type: ["owner"] },
            department: { type: "string" },
          },
        },
      },
    }),
  ],
});

authClient.admin.checkRolePermission({
  role: "auditor",
  permissions: { 1: ["read"] },
});
authClient.admin.checkRolePermission({
  role: "writer",
  permissions: { posts: ["write"] },
});
authClient.organization.checkRolePermission({
  role: "owner",
  permissions: { 1: ["read"] },
});
authClient.organization.checkRolePermission({
  role: "billing",
  permissions: { posts: ["read"] },
});

// @ts-expect-error The numeric resource only declares "read".
authClient.admin.checkRolePermission({ role: "auditor", permissions: { 1: ["delete"] } });
// @ts-expect-error Unknown resources remain rejected with a numeric custom AC.
authClient.admin.checkRolePermission({ role: "auditor", permissions: { missing: ["read"] } });
// @ts-expect-error The custom string resource actions remain closed.
authClient.organization.checkRolePermission({ role: "owner", permissions: { posts: ["delete"] } });
// @ts-expect-error Unknown resources remain rejected with a string custom AC.
authClient.organization.checkRolePermission({ role: "owner", permissions: { missing: ["read"] } });

export async function checkCustomOrganizationRoles(): Promise<void> {
  await authClient.organization.updateMemberRole({
    memberId: "member-id",
    role: "owner",
  });
  await authClient.organization.updateMemberRole({
    memberId: "member-id",
    role: "billing",
  });
}

export async function checkActiveMemberRoleOutput(): Promise<void> {
  const { data } = await authClient.organization.getActiveMemberRole();
  if (data) {
    const narrowedRole: "owner" = data.role;
    type RejectedRole = Extract<typeof data.role, "billing">;

    // @ts-expect-error The member field enum narrows the configured organization roles.
    const nonMemberFieldRole: RejectedRole = "billing";
    void narrowedRole;
    void nonMemberFieldRole;
  }
}
