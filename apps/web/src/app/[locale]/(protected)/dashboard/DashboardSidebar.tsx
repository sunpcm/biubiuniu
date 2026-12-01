"use client";

import { DynamicIcon } from "@/components/DynamicIcon";
import { SidebarUserCard } from "@/components/layout/SidebarUserCard";
import { WorkspaceSwitcher } from "@/components/shared/WorkspaceSwitcher";
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarSeparator,
  useSidebar,
} from "@/components/ui/sidebar";
import { Link as I18nLink, usePathname, useRouter } from "@/i18n/routing";
import { authClient } from "@/lib/auth/auth-client";
import { isAdminUserRole } from "@/lib/auth/permissions";
import { useTranslations } from "next-intl";
import Image from "next/image";
import { type ComponentProps, useEffect, useState } from "react";

type Menu = {
  name: string;
  href: string;
  target?: string;
  icon: string;
};

export function DashboardSidebar() {
  const {
    data: session,
    isPending: sessionPending,
    error: sessionError,
    refetch: refetchSession,
  } = authClient.useSession();
  const [confirmedUser, setConfirmedUser] = useState<SidebarUser | null>(null);
  const [sessionOperationUnknown, setSessionOperationUnknown] = useState(false);
  const sessionUser = session?.user as SidebarUser | undefined;
  const sessionDefinitivelyEmpty = !sessionPending && !sessionError && !session;
  const user = sessionDefinitivelyEmpty ? undefined : (sessionUser ?? confirmedUser ?? undefined);
  const sessionUnavailable = sessionPending || Boolean(sessionError) || sessionOperationUnknown;
  const showWorkspaceSwitcher =
    sessionUnavailable || Boolean(sessionUser) || Boolean(confirmedUser);
  const pathname = usePathname();
  const router = useRouter();
  const t = useTranslations("Login");
  const tHome = useTranslations("Home");

  useEffect(() => {
    if (sessionUser) {
      setConfirmedUser(sessionUser);
      setSessionOperationUnknown(false);
    } else if (!sessionPending && !sessionError) {
      setConfirmedUser(null);
    }
  }, [sessionError, sessionPending, sessionUser]);

  const userMenus: Menu[] = t.raw("UserMenus");
  const adminMenus: Menu[] = t.raw("AdminMenus");

  const isActive = (href: string) => pathname === href;

  const { state } = useSidebar();

  const isCollapsed = state === "collapsed";

  const recheckSession = async () => {
    try {
      const { error } = await authClient.getSession({
        query: { disableCookieCache: true },
      });
      if (error) return;
      setSessionOperationUnknown(false);
      router.refresh();
    } catch {
      // Keep the last confirmed UI and recovery entry while the result is unknown.
    }
  };

  return (
    <Sidebar variant="floating" collapsible="icon">
      <SidebarHeader>
        <I18nLink
          href="/"
          title={tHome("title")}
          prefetch={true}
          className="flex items-center space-x-1 px-2 py-1"
        >
          <Image src="/logo.png" alt="Logo" width={24} height={24} className="rounded-md" />
          {!isCollapsed && <h1 className="font-brand lowercase">{tHome("title")}</h1>}
        </I18nLink>
      </SidebarHeader>

      <SidebarContent>
        {/* Keep recovery reachable while the session query is pending or failed.
            A cached user may describe the last confirmed identity, never a
            newly verified session. */}
        {showWorkspaceSwitcher && (
          <SidebarGroup>
            <SidebarGroupContent>
              <WorkspaceSwitcher
                sessionState={{
                  data: session,
                  isPending: sessionPending,
                  error: sessionError,
                  refetch: refetchSession,
                }}
                sessionUnavailable={sessionOperationUnknown}
                onRecoverSession={() => void recheckSession()}
              />
            </SidebarGroupContent>
          </SidebarGroup>
        )}

        <SidebarGroup>
          <SidebarGroupContent>
            <SidebarMenu>
              {userMenus.map((menu) => (
                <SidebarMenuItem key={menu.href}>
                  <SidebarMenuButton asChild isActive={isActive(menu.href)}>
                    <I18nLink
                      href={menu.href}
                      title={menu.name}
                      prefetch={true}
                      target={menu.target}
                    >
                      {menu.icon ? (
                        <DynamicIcon name={menu.icon} className="h-4 w-4" />
                      ) : (
                        <span>{menu.name.slice(0, 1)}</span>
                      )}
                      {!isCollapsed && <span>{menu.name}</span>}
                    </I18nLink>
                  </SidebarMenuButton>
                </SidebarMenuItem>
              ))}
            </SidebarMenu>
          </SidebarGroupContent>
        </SidebarGroup>

        {isAdminUserRole(user?.role) && (
          <>
            <SidebarSeparator />
            <SidebarGroup>
              <SidebarGroupLabel>Admin Menus</SidebarGroupLabel>
              <SidebarGroupContent>
                <SidebarMenu>
                  {adminMenus.map((menu) => (
                    <SidebarMenuItem key={menu.href}>
                      <SidebarMenuButton asChild isActive={isActive(menu.href)}>
                        <I18nLink href={menu.href} title={menu.name} prefetch={false}>
                          <DynamicIcon name={menu.icon} className="h-4 w-4" />
                          {!isCollapsed && <span>{menu.name}</span>}
                        </I18nLink>
                      </SidebarMenuButton>
                    </SidebarMenuItem>
                  ))}
                </SidebarMenu>
              </SidebarGroupContent>
            </SidebarGroup>
          </>
        )}
      </SidebarContent>

      <SidebarFooter>
        {user && (
          <SidebarUserCard
            user={user}
            sessionUnavailable={sessionUnavailable}
            onRecheckSession={() => void recheckSession()}
            onSignOutUnknown={() => setSessionOperationUnknown(true)}
          />
        )}
      </SidebarFooter>
    </Sidebar>
  );
}

type SidebarUser = ComponentProps<typeof SidebarUserCard>["user"];
