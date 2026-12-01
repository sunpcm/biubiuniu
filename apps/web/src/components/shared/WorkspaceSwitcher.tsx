/**
 * [INPUT]: Consumes the parent-owned useSession state plus authClient
 *          useListOrganizations/setActive, the shadcn DropdownMenu and Sidebar
 *          primitives, the i18n Team.switcher copy, @/i18n/routing's useRouter
 *          (refresh)
 * [OUTPUT]: Exports the WorkspaceSwitcher client component (personal/team
 *           workspace dropdown)
 * [POS]: The workspace context entry of components/shared — setActive writes
 *        session.activeOrganizationId and every server-side consumer (billing
 *        pool / balance display) switches with it; footer entries: "team
 *        settings" (when organizations exist) + "create team" (always present,
 *        /dashboard/team?create=1 forces the create view, multi-org supported);
 *        failed switches keep the controlled menu open for retry, failed
 *        session/list reads never masquerade as the personal workspace, and
 *        only a complete read places the current-workspace marker; an
 *        uncertain sign-out result can override a previously loaded session as
 *        unavailable; consumed by DashboardSidebar so parent and child observe
 *        one session query and one retry path
 * [PROTOCOL]: Update this header on changes, then check CLAUDE.md
 */
"use client";

import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  useSidebar,
} from "@/components/ui/sidebar";
import { useRouter } from "@/i18n/routing";
import { authClient } from "@/lib/auth/auth-client";
import { classifyAuthUiFailure, type AuthUiFailure } from "@/lib/auth/ui-recovery";
import {
  Check,
  ChevronsUpDown,
  CircleAlert,
  LoaderCircle,
  Plus,
  Settings,
  User,
  Users,
} from "lucide-react";
import { useTranslations } from "next-intl";
import { useState } from "react";

type SessionState = Pick<
  ReturnType<typeof authClient.useSession>,
  "data" | "error" | "isPending" | "refetch"
>;

interface WorkspaceSwitcherProps {
  sessionState: SessionState;
  sessionUnavailable?: boolean;
  onRecoverSession?: () => void;
}

export function WorkspaceSwitcher({
  sessionState,
  sessionUnavailable = false,
  onRecoverSession,
}: WorkspaceSwitcherProps) {
  const t = useTranslations("Team");
  const router = useRouter();
  const { state } = useSidebar();
  const isCollapsed = state === "collapsed";

  const {
    data: session,
    isPending: sessionPending,
    error: sessionError,
    refetch: refetchSession,
  } = sessionState;
  const {
    data: organizations,
    isPending: organizationsPending,
    error: organizationsError,
    refetch: refetchOrganizations,
  } = authClient.useListOrganizations();
  const [open, setOpen] = useState(false);
  const [switching, setSwitching] = useState(false);
  const [switchFailure, setSwitchFailure] = useState<AuthUiFailure | null>(null);
  const [failedOrganizationId, setFailedOrganizationId] = useState<string | null | undefined>(
    undefined,
  );

  const activeOrganizationId =
    (session?.session as { activeOrganizationId?: string | null } | undefined)
      ?.activeOrganizationId ?? null;
  const activeOrg = organizations?.find((o) => o.id === activeOrganizationId);
  const sessionFailure = sessionError ? classifyAuthUiFailure(sessionError) : null;
  const organizationsFailure = organizationsError
    ? classifyAuthUiFailure(organizationsError)
    : null;
  const sessionReady =
    !sessionPending && !sessionFailure && !sessionUnavailable && Boolean(session?.session);
  const organizationsReady =
    !organizationsPending && !organizationsFailure && Array.isArray(organizations);
  const organizationOptions = organizationsReady ? (organizations ?? []) : [];
  const workspaceState =
    sessionPending || organizationsPending
      ? "loading"
      : !sessionReady || !organizationsReady
        ? "unavailable"
        : activeOrganizationId === null
          ? "personal"
          : activeOrg
            ? "organization"
            : "unknown";
  const workspaceLabel =
    workspaceState === "loading"
      ? t("switcher.loading")
      : workspaceState === "unavailable"
        ? t("switcher.workspaceUnavailable")
        : workspaceState === "unknown"
          ? t("switcher.unknownWorkspace")
          : activeOrg
            ? activeOrg.name
            : t("switcher.personal");
  const isPersonalWorkspace = workspaceState === "personal";
  const workspaceSelectionDisabled =
    switching || workspaceState === "loading" || workspaceState === "unavailable";

  const handleOpenChange = (nextOpen: boolean) => {
    setOpen(nextOpen);
    if (!nextOpen) return;
    setSwitchFailure(null);
    setFailedOrganizationId(undefined);
    void Promise.allSettled([refetchSession(), refetchOrganizations()]);
  };

  // Switching writes session.activeOrganizationId; server-side billing pool /
  // balance display all follow; refresh makes server components read the new
  // context immediately.
  const switchTo = async (organizationId: string | null) => {
    if (switching) return;
    setSwitching(true);
    setSwitchFailure(null);
    setFailedOrganizationId(undefined);
    try {
      const { error } = await authClient.organization.setActive({
        organizationId,
      });
      if (error) {
        setSwitchFailure(classifyAuthUiFailure(error));
        setFailedOrganizationId(organizationId);
        return;
      }
      setOpen(false);
      router.refresh();
      void Promise.allSettled([refetchSession(), refetchOrganizations()]);
    } catch (error) {
      setSwitchFailure(classifyAuthUiFailure(error));
      setFailedOrganizationId(organizationId);
    } finally {
      setSwitching(false);
    }
  };

  const switchFailureTitle = (failure: AuthUiFailure) => {
    if (failure.kind === "session_expired") {
      return t("switcher.sessionExpired");
    }
    if (failure.kind === "forbidden") {
      return t("switcher.forbidden");
    }
    return t("switcher.switchFailed");
  };

  return (
    <SidebarMenu>
      <SidebarMenuItem>
        <DropdownMenu open={open} onOpenChange={handleOpenChange}>
          <DropdownMenuTrigger asChild>
            <SidebarMenuButton
              tooltip={t("switcher.label")}
              aria-label={t("switcher.triggerLabel", { workspace: workspaceLabel })}
              className="font-medium"
            >
              {workspaceState === "organization" ? (
                <Users className="h-4 w-4" />
              ) : workspaceState === "loading" ? (
                <LoaderCircle className="h-4 w-4 animate-spin" />
              ) : workspaceState === "unknown" || workspaceState === "unavailable" ? (
                <CircleAlert className="h-4 w-4" />
              ) : (
                <User className="h-4 w-4" />
              )}
              {!isCollapsed && (
                <>
                  <span className="truncate">{workspaceLabel}</span>
                  <ChevronsUpDown className="ml-auto h-4 w-4 opacity-50" />
                </>
              )}
            </SidebarMenuButton>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start" aria-label={t("switcher.menuLabel")} className="w-56">
            {sessionPending && (
              <p
                role="status"
                aria-live="polite"
                className="text-muted-foreground px-2 py-1.5 text-xs"
              >
                {t("switcher.loading")}
              </p>
            )}
            {sessionFailure && (
              <div
                role="alert"
                aria-live="assertive"
                className="mx-1 my-1 rounded-md border px-2 py-2 text-xs"
              >
                <p className="font-medium">
                  {sessionFailure.kind === "session_expired"
                    ? t("switcher.sessionExpired")
                    : t("switcher.loadFailed")}
                </p>
                <p className="text-muted-foreground mt-1">
                  {sessionFailure.kind === "session_expired"
                    ? t("switcher.sessionExpiredHint")
                    : t("switcher.retryHint")}
                </p>
                <DropdownMenuItem
                  className="mt-1 cursor-pointer px-0"
                  onSelect={(event) => {
                    event.preventDefault();
                    if (sessionFailure.kind === "session_expired") {
                      router.push("/login");
                    } else {
                      void Promise.allSettled([
                        refetchSession({
                          query: { disableCookieCache: true },
                        }),
                      ]);
                    }
                  }}
                >
                  {sessionFailure.kind === "session_expired"
                    ? t("switcher.signInAgain")
                    : t("page.retry")}
                </DropdownMenuItem>
              </div>
            )}
            {organizationsPending && (
              <p
                role="status"
                aria-live="polite"
                className="text-muted-foreground px-2 py-1.5 text-xs"
              >
                {t("switcher.loading")}
              </p>
            )}
            {organizationsFailure && (
              <div
                role="alert"
                aria-live="assertive"
                className="mx-1 my-1 rounded-md border px-2 py-2 text-xs"
              >
                <p className="font-medium">
                  {organizationsFailure.kind === "session_expired"
                    ? t("switcher.sessionExpired")
                    : organizationsFailure.kind === "forbidden"
                      ? t("switcher.forbidden")
                      : t("switcher.loadFailed")}
                </p>
                <p className="text-muted-foreground mt-1">
                  {organizationsFailure.kind === "session_expired"
                    ? t("switcher.sessionExpiredHint")
                    : organizationsFailure.kind === "forbidden"
                      ? t("switcher.forbiddenHint")
                      : t("switcher.retryHint")}
                </p>
                <DropdownMenuItem
                  className="mt-1 cursor-pointer px-0"
                  onSelect={(event) => {
                    event.preventDefault();
                    if (organizationsFailure.kind === "session_expired") {
                      router.push("/login");
                    } else {
                      void Promise.allSettled([refetchOrganizations()]);
                    }
                  }}
                >
                  {organizationsFailure.kind === "session_expired"
                    ? t("switcher.signInAgain")
                    : t("page.retry")}
                </DropdownMenuItem>
              </div>
            )}
            {sessionUnavailable && !sessionFailure && (
              <div
                role="alert"
                aria-live="assertive"
                className="mx-1 my-1 rounded-md border px-2 py-2 text-xs"
              >
                <p className="font-medium">{t("switcher.loadFailed")}</p>
                <p className="text-muted-foreground mt-1">{t("switcher.retryHint")}</p>
                <DropdownMenuItem
                  className="mt-1 cursor-pointer px-0"
                  onSelect={(event) => {
                    event.preventDefault();
                    if (onRecoverSession) {
                      onRecoverSession();
                    } else {
                      void refetchSession();
                    }
                  }}
                >
                  {t("switcher.recheck")}
                </DropdownMenuItem>
              </div>
            )}
            <DropdownMenuItem
              aria-current={isPersonalWorkspace ? "true" : undefined}
              onSelect={(event) => {
                event.preventDefault();
                void switchTo(null);
              }}
              disabled={workspaceSelectionDisabled}
            >
              <User className="h-4 w-4" />
              <span>{t("switcher.personal")}</span>
              {isPersonalWorkspace && <Check aria-hidden="true" className="ml-auto h-4 w-4" />}
            </DropdownMenuItem>
            {workspaceState === "unknown" && (
              <p
                role="status"
                aria-live="polite"
                className="text-muted-foreground px-2 py-1.5 text-xs"
              >
                {t("switcher.unknownWorkspace")}
              </p>
            )}
            {organizationOptions.map((org) => {
              const isActiveOrganization = org.id === activeOrganizationId;
              return (
                <DropdownMenuItem
                  key={org.id}
                  aria-current={isActiveOrganization ? "true" : undefined}
                  onSelect={(event) => {
                    event.preventDefault();
                    void switchTo(org.id);
                  }}
                  disabled={workspaceSelectionDisabled}
                >
                  <Users className="h-4 w-4" />
                  <span className="truncate">{org.name}</span>
                  {isActiveOrganization && <Check aria-hidden="true" className="ml-auto h-4 w-4" />}
                </DropdownMenuItem>
              );
            })}
            <DropdownMenuSeparator />
            {switchFailure && (
              <div
                role="alert"
                aria-live="assertive"
                className="mx-1 mb-1 rounded-md border px-2 py-2 text-xs"
              >
                <p className="font-medium">{switchFailureTitle(switchFailure)}</p>
                <p className="text-muted-foreground mt-1">
                  {switchFailure.kind === "session_expired"
                    ? t("switcher.sessionExpiredHint")
                    : t("switcher.retryHint")}
                </p>
                {failedOrganizationId !== undefined && switchFailure.kind !== "session_expired" && (
                  <DropdownMenuItem
                    className="mt-1 cursor-pointer px-0"
                    onSelect={(event) => {
                      event.preventDefault();
                      void switchTo(failedOrganizationId);
                    }}
                  >
                    {t("page.retry")}
                  </DropdownMenuItem>
                )}
              </div>
            )}
            {organizationOptions.length > 0 && (
              <DropdownMenuItem onClick={() => router.push("/dashboard/team")} disabled={switching}>
                <Settings className="h-4 w-4" />
                <span>{t("switcher.manageTeam")}</span>
              </DropdownMenuItem>
            )}
            {/* Multi-org: the create entry is always present; ?create=1 forces
                the team page into its create view */}
            <DropdownMenuItem
              onClick={() => router.push("/dashboard/team?create=1")}
              disabled={switching}
            >
              <Plus className="h-4 w-4" />
              <span>{t("switcher.createTeam")}</span>
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </SidebarMenuItem>
    </SidebarMenu>
  );
}
