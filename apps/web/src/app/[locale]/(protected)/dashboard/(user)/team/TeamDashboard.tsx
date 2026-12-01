/**
 * [INPUT]: Depends on @/actions/team for getTeamOverview, @/actions/billing/
 *          checkout for createCheckoutSession (the ?plan= round trip) and
 *          @/actions/billing/portal for createCustomerPortalSession (the
 *          purchaser's Manage button), @/config/pricing for getPlanName,
 *          @/lib/auth/auth-client for useActiveOrganization/useActiveMember,
 *          @/lib/format for formatNumber/formatDate, @tanstack/react-query,
 *          ./TeamMembersCard and ./TeamActivityCard
 * [OUTPUT]: Exports the TeamDashboard client component
 * [POS]: The active-organization view of dashboard/(user)/team — orchestrates
 *        four cards: subscription card + shared credit pool card (this file) +
 *        members/seats card + team activity card (child components); the ?plan=
 *        round-trip entry places the team checkout automatically once the owner
 *        role is confirmed (param stripped first so it fires once); the
 *        page-level refresh button refetches every data source, and the members
 *        card reuses the two-source refresh via onRefresh
 * [PROTOCOL]: Update this header on changes, then check CLAUDE.md
 */

"use client";

import { createCheckoutSession } from "@/actions/billing/checkout";
import { createCustomerPortalSession } from "@/actions/billing/portal";
import { getTeamOverview } from "@/actions/team";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardAction, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { PRICING_PATH } from "@/config/public-paths";
import { getPlanName } from "@/config/pricing";
import { Link as I18nLink, useRouter } from "@/i18n/routing";
import { authClient } from "@/lib/auth/auth-client";
import { classifyAuthUiFailure, type AuthUiFailure } from "@/lib/auth/ui-recovery";
import { formatDate, formatNumber } from "@/lib/format";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  CalendarClock,
  Coins,
  CreditCard,
  ExternalLink,
  Loader2,
  RefreshCw,
  Sparkles,
} from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { TeamActivityCard } from "./TeamActivityCard";
import { TeamMembersCard } from "./TeamMembersCard";

// ----------------------------------------------------------------------------
// Failure markers: a server action that resolves `{ success: false }` is a
// definitive rejection (the server answered), unlike a transport failure where
// the request never completed. The overview query tags the former so the UI can
// fail closed instead of reusing stale sensitive data.
// ----------------------------------------------------------------------------

function markServerRejection(message: string): Error & { isServerRejection: true } {
  const error = new Error(message) as Error & { isServerRejection: true };
  error.isServerRejection = true;
  return error;
}

function isServerRejection(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    (error as { isServerRejection?: boolean }).isServerRejection === true
  );
}

function isRecoverableOrganizationFailure(failure: AuthUiFailure | null): boolean {
  return (
    failure?.kind === "transient" || failure?.kind === "rate_limited" || failure?.kind === "unknown"
  );
}

function selectOrganizationFailure(failures: Array<AuthUiFailure | null>): AuthUiFailure | null {
  for (const kind of ["session_expired", "forbidden", "rejected"] as const) {
    const failure = failures.find((candidate) => candidate?.kind === kind);
    if (failure) return failure;
  }
  return failures.find((failure) => failure !== null) ?? null;
}

function isAuthUiFailure(value: unknown): value is AuthUiFailure {
  const kind =
    typeof value === "object" && value !== null ? (value as { kind?: unknown }).kind : undefined;
  return (
    kind === "session_expired" ||
    kind === "forbidden" ||
    kind === "rate_limited" ||
    kind === "rejected" ||
    kind === "transient" ||
    kind === "unknown"
  );
}

function classifyMemberRefreshFailure(error: unknown): AuthUiFailure {
  if (isAuthUiFailure(error)) return error;
  if (isServerRejection(error)) {
    return {
      kind: "rejected",
      status: null,
      retryable: false,
      requiresReauthentication: false,
    };
  }
  return classifyAuthUiFailure(error);
}

// ----------------------------------------------------------------------------
// Self-serve subscription management — the team subscription lives on the
// purchaser's provider customer, so only the purchaser sees this entry. One
// click opens the provider portal (the portal action resolves the live team
// subscription from the active workspace and dispatches per provider).
// ----------------------------------------------------------------------------

function ManageTeamSubscriptionButton() {
  const t = useTranslations("Team");
  const [loading, setLoading] = useState(false);

  const handleClick = async () => {
    setLoading(true);
    try {
      const result = await createCustomerPortalSession();
      if (result.success && result.data?.url) {
        window.location.href = result.data.url;
        return; // keep the spinner while the browser navigates
      }
      toast.error(!result.success ? result.error : t("page.subscription.manageFailed"));
    } catch {
      toast.error(t("page.subscription.manageFailed"));
    } finally {
      setLoading(false);
    }
  };

  return (
    <Button variant="outline" size="sm" disabled={loading} onClick={handleClick}>
      {loading ? <Loader2 className="size-4 animate-spin" /> : <ExternalLink className="size-4" />}
      {t("page.subscription.manage")}
    </Button>
  );
}

// ----------------------------------------------------------------------------
// Dashboard body
// ----------------------------------------------------------------------------

export function TeamDashboard({
  organizationId,
  currentUserId,
  planId,
}: {
  organizationId: string;
  currentUserId: string;
  /** ?plan= round-trip: the pricing page sent the owner here to create the team first; checkout resumes automatically */
  planId: string | null;
}) {
  const t = useTranslations("Team");
  const locale = useLocale();
  const router = useRouter();
  const queryClient = useQueryClient();

  const {
    data: activeOrg,
    isPending: activeOrgPending,
    error: activeOrgError,
    refetch: refetchActiveOrg,
  } = authClient.useActiveOrganization();
  const {
    data: activeMember,
    isPending: activeMemberPending,
    error: activeMemberError,
    refetch: refetchActiveMember,
  } = authClient.useActiveMember();
  const activeOrganizationFailure = activeOrgError ? classifyAuthUiFailure(activeOrgError) : null;
  const activeMemberFailure = activeMemberError ? classifyAuthUiFailure(activeMemberError) : null;
  const scopeKey = `${organizationId}:${currentUserId}`;
  const currentScopeKeyRef = useRef(scopeKey);
  currentScopeKeyRef.current = scopeKey;
  const refreshedMemberScopeRef = useRef<string | null>(null);
  const [memberScopeSyncKey, setMemberScopeSyncKey] = useState<string | null>(null);
  const memberScopeNeedsSync = refreshedMemberScopeRef.current !== scopeKey;
  const memberScopeSyncing = memberScopeSyncKey === scopeKey;
  // A hook error has no org/user metadata. Suppress it until the explicit
  // current-scope member read has validated which workspace it belongs to.
  const scopedActiveMemberFailure =
    memberScopeNeedsSync || memberScopeSyncing ? null : activeMemberFailure;
  const [memberReadFailure, setMemberReadFailure] = useState<{
    organizationId: string;
    currentUserId: string;
    failure: AuthUiFailure;
  } | null>(null);
  const scopedMemberReadFailure =
    memberReadFailure?.organizationId === organizationId &&
    memberReadFailure.currentUserId === currentUserId
      ? memberReadFailure.failure
      : null;
  const organizationFailure = selectOrganizationFailure([
    activeOrganizationFailure,
    scopedActiveMemberFailure,
    scopedMemberReadFailure,
  ]);
  const [, setSnapshotRevision] = useState(0);

  // Last-confirmed org/member snapshots: better-auth's useAuthQuery clears
  // `data` to null on a refetch error, so a transient read failure would drop
  // the members list. These refs keep the last successful read so the card can
  // show stale (unrefreshed) data instead of unmounting or faking emptiness.
  // The snapshot is scoped by organizationId + currentUserId so switching
  // workspaces can never render one organization's members under another.
  const lastActiveOrgRef = useRef<{
    organizationId: string;
    currentUserId: string;
    data: typeof activeOrg;
  } | null>(null);
  const lastActiveMemberRef = useRef<{
    organizationId: string;
    currentUserId: string;
    data: typeof activeMember;
  } | null>(null);
  // The snapshot must only accept data that actually belongs to this
  // organization/user. During a workspace switch the hook may briefly still
  // hold the previous organization's payload; tagging it with the new props
  // would render org A's members under org B.
  if (activeOrg && activeOrg.id === organizationId) {
    lastActiveOrgRef.current = { organizationId, currentUserId, data: activeOrg };
  }
  if (
    activeMember &&
    activeMember.organizationId === organizationId &&
    activeMember.userId === currentUserId
  ) {
    lastActiveMemberRef.current = { organizationId, currentUserId, data: activeMember };
  }

  // Better Auth's organization client notifies the active-organization query
  // on set-active, but does not notify the active-member query. Refresh the
  // current member through the public imperative API once per org/user scope,
  // then use the public hook refetch only to synchronize its reactive state.
  // Its promise resolves void even after an error, so the explicit data/error
  // result remains the outcome authority.
  useEffect(() => {
    if (refreshedMemberScopeRef.current === scopeKey) return;
    refreshedMemberScopeRef.current = scopeKey;
    setMemberScopeSyncKey(scopeKey);

    void (async () => {
      try {
        const memberRead = await authClient.organization.getActiveMember();
        if (currentScopeKeyRef.current !== scopeKey) return;

        const readFailure = memberRead.error
          ? classifyAuthUiFailure(memberRead.error)
          : !memberRead.data ||
              memberRead.data.organizationId !== organizationId ||
              memberRead.data.userId !== currentUserId
            ? {
                kind: "rejected" as const,
                status: null,
                retryable: false,
                requiresReauthentication: false,
              }
            : null;
        if (readFailure) {
          setMemberReadFailure({
            organizationId,
            currentUserId,
            failure: readFailure,
          });
          setMemberScopeSyncKey(null);
          return;
        }

        lastActiveMemberRef.current = {
          organizationId,
          currentUserId,
          data: memberRead.data,
        };
        setMemberReadFailure(null);
        setSnapshotRevision((revision) => revision + 1);
        await refetchActiveMember();
        if (currentScopeKeyRef.current === scopeKey) {
          setMemberScopeSyncKey(null);
        }
      } catch (error) {
        if (currentScopeKeyRef.current !== scopeKey) return;
        setMemberReadFailure({
          organizationId,
          currentUserId,
          failure: classifyMemberRefreshFailure(error),
        });
        setMemberScopeSyncKey(null);
      }
    })();
  }, [currentUserId, organizationId, refetchActiveMember, scopeKey]);

  // Failures MUST throw: swallowing errors and returning null would be cached
  // by react-query as successful data — no retry, skeleton spins forever.
  // Throwing routes it through the retry and isError channels.
  const {
    data: overview,
    isLoading,
    isError,
    error: overviewError,
    refetch,
  } = useQuery({
    queryKey: ["team-overview", organizationId],
    queryFn: async () => {
      const result = await getTeamOverview(organizationId);
      if (!result.success) {
        throw markServerRejection(result.error || "Failed to load team overview");
      }
      if (!result.data) {
        throw markServerRejection("Failed to load team overview");
      }
      return result.data;
    },
  });

  // Manual refresh: the members card has two sources (activeOrg members/
  // invitations + overview seats/subscription); the page level adds the team
  // activity ledger on top (partial key match hits every page).
  const refreshMembersData = async () => {
    try {
      const [organizationRead, memberRead] = await Promise.all([
        authClient.organization.getFullOrganization({
          query: { organizationId },
        }),
        authClient.organization.getActiveMember(),
        queryClient.refetchQueries(
          {
            queryKey: ["team-overview", organizationId],
            type: "active",
          },
          { throwOnError: true },
        ),
      ]);

      const organizationReadFailure = organizationRead.error
        ? classifyAuthUiFailure(organizationRead.error)
        : !organizationRead.data || organizationRead.data.id !== organizationId
          ? {
              kind: "rejected" as const,
              status: null,
              retryable: false,
              requiresReauthentication: false,
            }
          : null;
      const memberReadFailure = memberRead.error
        ? classifyAuthUiFailure(memberRead.error)
        : !memberRead.data ||
            memberRead.data.organizationId !== organizationId ||
            memberRead.data.userId !== currentUserId
          ? {
              kind: "rejected" as const,
              status: null,
              retryable: false,
              requiresReauthentication: false,
            }
          : null;
      const readFailure = selectOrganizationFailure([organizationReadFailure, memberReadFailure]);
      if (readFailure) throw readFailure;

      lastActiveOrgRef.current = {
        organizationId,
        currentUserId,
        data: organizationRead.data,
      };
      lastActiveMemberRef.current = {
        organizationId,
        currentUserId,
        data: memberRead.data,
      };
      setMemberReadFailure(null);
      setSnapshotRevision((revision) => revision + 1);

      // Public hook promises resolve void even on errors. These reads above are
      // the refresh outcome authority; the hook refresh keeps automatic state
      // synchronized without being treated as proof of success.
      void refetchActiveOrg();
      void refetchActiveMember();
    } catch (error) {
      setMemberReadFailure({
        organizationId,
        currentUserId,
        failure: classifyMemberRefreshFailure(error),
      });
      throw error;
    }
  };

  const [refreshingAll, setRefreshingAll] = useState(false);
  const [refreshFailure, setRefreshFailure] = useState<ReturnType<
    typeof classifyAuthUiFailure
  > | null>(null);
  // Scoped by organizationId + userId: a self-leave confirmation for the
  // *current* member must survive the expected null/FORBIDDEN reads after leave,
  // but stale state must never mask a normal rejection in another workspace or
  // under another identity.
  const [confirmedSelfLeave, setConfirmedSelfLeave] = useState<{
    organizationId: string;
    currentUserId: string;
  } | null>(null);
  const [leaveActivationFailure, setLeaveActivationFailure] = useState<{
    organizationId: string;
    currentUserId: string;
    failure: AuthUiFailure;
  } | null>(null);
  const [retryingLeaveActivation, setRetryingLeaveActivation] = useState(false);
  const handleRefreshAll = async () => {
    if (refreshingAll) return;
    setRefreshingAll(true);
    setRefreshFailure(null);
    try {
      await Promise.all([
        refreshMembersData(),
        queryClient.invalidateQueries({
          queryKey: ["team-credit-history", organizationId],
        }),
      ]);
    } catch (error) {
      setRefreshFailure(classifyMemberRefreshFailure(error));
    } finally {
      setRefreshingAll(false);
    }
  };

  const handleRetryLeaveActivation = async () => {
    if (retryingLeaveActivation) return;
    const pendingFailure =
      leaveActivationFailure?.organizationId === organizationId &&
      leaveActivationFailure.currentUserId === currentUserId
        ? leaveActivationFailure
        : null;
    if (!pendingFailure) return;
    if (pendingFailure.failure.kind === "session_expired") {
      router.push("/login");
      return;
    }

    setRetryingLeaveActivation(true);
    try {
      const { error } = await authClient.organization.setActive({
        organizationId: null,
      });
      if (error) {
        setLeaveActivationFailure({
          organizationId,
          currentUserId,
          failure: classifyAuthUiFailure(error),
        });
        return;
      }
      setLeaveActivationFailure(null);
      router.refresh();
    } catch (error) {
      setLeaveActivationFailure({
        organizationId,
        currentUserId,
        failure: classifyAuthUiFailure(error),
      });
    } finally {
      setRetryingLeaveActivation(false);
    }
  };

  // ?plan= round-trip: the pricing page sent the owner here to create a team
  // first. Wait for activeMember to confirm the owner role, then place the
  // order exactly once. The param is stripped before checkout starts, so a
  // reload or back-navigation lands on a clean /dashboard/team and cannot
  // fire it again (same route segment: the component stays mounted and the
  // ref survives the replace).
  const checkoutFired = useRef(false);
  useEffect(() => {
    if (
      !planId ||
      checkoutFired.current ||
      !activeMember ||
      activeMember.organizationId !== organizationId ||
      activeMember.userId !== currentUserId
    ) {
      return;
    }
    checkoutFired.current = true;
    router.replace("/dashboard/team");

    if (activeMember.role !== "owner") {
      toast.error(t("page.checkout.ownerOnly"));
      return;
    }

    (async () => {
      try {
        const result = await createCheckoutSession({
          planId,
          organizationId,
          toltReferral: (window as { tolt_referral?: string }).tolt_referral,
        });
        if (result.success && result.data?.url) {
          window.location.href = result.data.url;
          return;
        }
        toast.error(
          !result.success && result.customCode === "SUBSCRIPTION_EXISTS"
            ? t("page.checkout.exists")
            : t("page.checkout.failed"),
        );
      } catch {
        toast.error(t("page.checkout.failed"));
      }
    })();
  }, [planId, activeMember, currentUserId, organizationId, router, t]);

  const overviewServerRejected = isServerRejection(overviewError);
  const isRecoverableReadFailure = isRecoverableOrganizationFailure(organizationFailure);
  const lastOrgSnapshot =
    lastActiveOrgRef.current &&
    lastActiveOrgRef.current.organizationId === organizationId &&
    lastActiveOrgRef.current.currentUserId === currentUserId
      ? lastActiveOrgRef.current.data
      : null;
  const lastMemberSnapshot =
    lastActiveMemberRef.current &&
    lastActiveMemberRef.current.organizationId === organizationId &&
    lastActiveMemberRef.current.currentUserId === currentUserId
      ? lastActiveMemberRef.current.data
      : null;
  const hasCompleteSnapshot = lastOrgSnapshot !== null && lastMemberSnapshot !== null;
  // Effective scope-bound data: only accept the hook's live payload when it
  // actually identifies this organization/user, otherwise fall back to the
  // (already scope-checked) snapshot. Prevents a stale hook payload from being
  // rendered after a workspace switch before the new query resolves.
  const activeOrgForScope = activeOrg && activeOrg.id === organizationId ? activeOrg : null;
  const activeMemberForScope =
    activeMember &&
    activeMember.organizationId === organizationId &&
    activeMember.userId === currentUserId
      ? activeMember
      : null;
  const useConfirmedSnapshots =
    isRecoverableReadFailure || activeOrgPending || activeMemberPending || memberScopeSyncing;
  const orgForRender = useConfirmedSnapshots
    ? (activeOrgForScope ?? lastOrgSnapshot)
    : activeOrgForScope;
  const memberForRender = useConfirmedSnapshots
    ? (activeMemberForScope ?? lastMemberSnapshot)
    : activeMemberForScope;
  const leaveConfirmed =
    confirmedSelfLeave?.organizationId === organizationId &&
    confirmedSelfLeave.currentUserId === currentUserId;
  const scopedLeaveActivationFailure =
    leaveConfirmed &&
    leaveActivationFailure?.organizationId === organizationId &&
    leaveActivationFailure.currentUserId === currentUserId
      ? leaveActivationFailure.failure
      : null;

  // The expected membership loss after a confirmed self-leave can unmount the
  // members card before set-active(null) reports failure. Keep this recovery
  // outside that card, but render only for the exact current org/user scope and
  // expose no team data, invitations, member controls, or leave retry.
  if (scopedLeaveActivationFailure) {
    const sessionExpired = scopedLeaveActivationFailure.kind === "session_expired";
    const forbidden = scopedLeaveActivationFailure.kind === "forbidden";
    const description = sessionExpired
      ? t("page.recovery.sessionExpiredHint")
      : forbidden
        ? t("page.recovery.forbiddenHint")
        : t("page.recovery.transientHint");
    return (
      <div className="flex min-h-[40vh] flex-col items-center justify-center gap-3 px-4 text-center">
        <div role="alert" aria-live="assertive">
          <h2 className="font-semibold">
            {sessionExpired
              ? t("page.recovery.sessionExpired")
              : forbidden
                ? t("page.recovery.forbidden")
                : t("page.members.leave.activationFailed")}
          </h2>
          <p className="text-muted-foreground mt-2 text-sm">{description}</p>
        </div>
        <Button
          variant="outline"
          size="sm"
          disabled={retryingLeaveActivation}
          onClick={sessionExpired ? () => router.push("/login") : handleRetryLeaveActivation}
        >
          {sessionExpired
            ? t("page.recovery.signInAgain")
            : t("page.members.leave.retryActivation")}
        </Button>
      </div>
    );
  }

  // Explicit server rejections fail closed. Transport failures (408/429/5xx or
  // network) and unrecognized failures are recoverable: they keep a
  // scope-matched confirmed snapshot below without claiming a refresh success.
  // A self-leave confirmation is exempt because the expected membership loss
  // is not a real permission rejection.
  if (organizationFailure && !isRecoverableReadFailure) {
    const isSelfLeaveFailure =
      leaveConfirmed &&
      (organizationFailure.kind === "forbidden" || organizationFailure.kind === "rejected");
    if (!isSelfLeaveFailure) {
      const sessionExpired = organizationFailure.kind === "session_expired";
      const forbidden = organizationFailure.kind === "forbidden";
      return (
        <div className="flex min-h-[40vh] flex-col items-center justify-center gap-3 px-4 text-center">
          <div role="alert" aria-live="assertive">
            <h2 className="font-semibold">
              {sessionExpired
                ? t("page.recovery.sessionExpired")
                : forbidden
                  ? t("page.recovery.forbidden")
                  : t("page.loadError")}
            </h2>
            <p className="text-muted-foreground mt-2 text-sm">
              {sessionExpired
                ? t("page.recovery.sessionExpiredHint")
                : forbidden
                  ? t("page.recovery.forbiddenHint")
                  : t("page.recovery.transientHint")}
            </p>
          </div>
          <Button
            variant="outline"
            size="sm"
            onClick={
              sessionExpired
                ? () => router.push("/login")
                : () => {
                    void refetchActiveOrg();
                    void refetchActiveMember();
                  }
            }
          >
            {sessionExpired ? t("page.recovery.signInAgain") : t("page.retry")}
          </Button>
        </div>
      );
    }
  }

  // Overview: a server `success:false` is a definitive rejection and must fail
  // closed; a transport error with no cached data cannot fake a success either.
  if (isError && (!overview || overviewServerRejected)) {
    return (
      <div className="flex min-h-[40vh] flex-col items-center justify-center gap-3 text-center">
        <p className="text-muted-foreground text-sm">{t("page.loadError")}</p>
        <Button variant="outline" size="sm" onClick={() => refetch()}>
          {t("page.retry")}
        </Button>
      </div>
    );
  }

  // A recoverable read failure on first load has no snapshot to preserve;
  // showing an empty card would fake success, so surface the error instead.
  if (isRecoverableReadFailure && !hasCompleteSnapshot) {
    return (
      <div className="flex min-h-[40vh] flex-col items-center justify-center gap-3 px-4 text-center">
        <div role="alert" aria-live="assertive">
          <h2 className="font-semibold">{t("page.loadError")}</h2>
          <p className="text-muted-foreground mt-2 text-sm">{t("page.recovery.transientHint")}</p>
        </div>
        <Button variant="outline" size="sm" onClick={handleRefreshAll}>
          {t("page.retry")}
        </Button>
      </div>
    );
  }

  // A successful response with null/mismatched org or member data is not an
  // empty team. Fail closed instead of rendering an authoritative-looking card.
  if (
    !isLoading &&
    overview &&
    !activeOrgPending &&
    !activeMemberPending &&
    !memberScopeSyncing &&
    !organizationFailure &&
    (!activeOrgForScope || !activeMemberForScope)
  ) {
    return (
      <div className="flex min-h-[40vh] flex-col items-center justify-center gap-3 text-center">
        <p className="text-muted-foreground text-sm">{t("page.loadError")}</p>
        <Button variant="outline" size="sm" onClick={handleRefreshAll}>
          {t("page.retry")}
        </Button>
      </div>
    );
  }

  // A retry may set isPending=true and clear data/error. Keep rendering the
  // scoped snapshot so confirmed mutation recovery state is never unmounted.
  if (
    isLoading ||
    !overview ||
    ((activeOrgPending || activeMemberPending || memberScopeSyncing) && !hasCompleteSnapshot)
  ) {
    return (
      <div className="space-y-4">
        <div className="grid gap-4 lg:grid-cols-2">
          <Skeleton className="h-44 rounded-xl" />
          <Skeleton className="h-44 rounded-xl" />
        </div>
        <Skeleton className="h-64 rounded-xl" />
        <Skeleton className="h-64 rounded-xl" />
      </div>
    );
  }

  const sub = overview.billing.subscription;
  const planName = sub ? getPlanName(sub.planId, locale) : null;
  const statusLabel = sub
    ? t.has(`page.subscription.status.${sub.status}`)
      ? t(`page.subscription.status.${sub.status}`)
      : sub.status
    : null;
  const periodEnd = sub?.currentPeriodEnd ? formatDate(sub.currentPeriodEnd, locale) : null;

  return (
    <div className="space-y-4">
      {/* Page-level refresh: refetch every data source on this page
          (members/invitations + overview + team activity) */}
      <div className="flex justify-end">
        <Button
          variant="outline"
          size="icon"
          className="text-muted-foreground size-8"
          title={t("page.refresh")}
          aria-label={t("page.refresh")}
          disabled={refreshingAll}
          onClick={handleRefreshAll}
        >
          <RefreshCw className={refreshingAll ? "size-4 animate-spin" : "size-4"} />
        </Button>
      </div>
      {refreshFailure && (
        <div role="alert" aria-live="assertive" className="rounded-md border p-3 text-sm">
          <p className="font-medium">
            {refreshFailure.kind === "session_expired"
              ? t("page.recovery.sessionExpired")
              : refreshFailure.kind === "forbidden"
                ? t("page.recovery.forbidden")
                : t("page.refreshFailed")}
          </p>
          <p className="text-muted-foreground mt-1">
            {refreshFailure.kind === "session_expired"
              ? t("page.recovery.sessionExpiredHint")
              : refreshFailure.kind === "forbidden"
                ? t("page.recovery.forbiddenHint")
                : t("page.recovery.transientHint")}
          </p>
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="mt-3"
            onClick={
              refreshFailure.kind === "session_expired"
                ? () => router.push("/login")
                : handleRefreshAll
            }
          >
            {refreshFailure.kind === "session_expired"
              ? t("page.recovery.signInAgain")
              : t("page.retry")}
          </Button>
        </div>
      )}
      {isRecoverableReadFailure && hasCompleteSnapshot && (
        <div role="alert" aria-live="assertive" className="rounded-md border p-3 text-sm">
          <p className="font-medium">{t("page.refreshFailed")}</p>
          <p className="text-muted-foreground mt-1">{t("page.recovery.transientHint")}</p>
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="mt-3"
            onClick={handleRefreshAll}
          >
            {t("page.retry")}
          </Button>
        </div>
      )}
      <div className="grid gap-4 lg:grid-cols-2">
        {/* Subscription card */}
        <Card className="gap-3 py-5">
          <CardHeader>
            <CardTitle className="text-muted-foreground flex items-center gap-2 text-sm font-medium">
              <CreditCard className="text-primary size-4" />
              {t("page.subscription.title")}
            </CardTitle>
            <CardAction>
              {sub ? (
                overview.isSubscriptionPurchaser && <ManageTeamSubscriptionButton />
              ) : (
                <Button asChild size="sm">
                  <I18nLink href={PRICING_PATH}>
                    <Sparkles className="size-3.5" />
                    {t("page.subscription.viewPlans")}
                  </I18nLink>
                </Button>
              )}
            </CardAction>
          </CardHeader>
          <CardContent>
            {sub ? (
              <>
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-2xl leading-none font-bold tracking-tight">{planName}</span>
                  <Badge variant="secondary">
                    {t(`page.subscription.interval.${sub.interval}`)}
                  </Badge>
                  <Badge
                    variant={
                      sub.status === "active" || sub.status === "trialing"
                        ? "default"
                        : "destructive"
                    }
                  >
                    {statusLabel}
                  </Badge>
                </div>
                <p className="text-muted-foreground mt-2 text-sm">
                  {t("page.subscription.monthlyCredits", {
                    credits: formatNumber(sub.monthlyCredits, locale),
                  })}
                </p>
                {periodEnd && (
                  <p className="text-muted-foreground mt-3 flex items-center gap-2 text-sm">
                    <CalendarClock className="size-4 shrink-0" />
                    {sub.cancelAtPeriodEnd
                      ? t("page.subscription.endsOn", { date: periodEnd })
                      : t("page.subscription.renewsOn", { date: periodEnd })}
                  </p>
                )}
                {!overview.isSubscriptionPurchaser && (
                  <p className="text-muted-foreground mt-3 text-xs">
                    {t("page.subscription.purchaserOnly")}
                  </p>
                )}
              </>
            ) : (
              <>
                <p className="text-lg leading-none font-semibold">
                  {t("page.subscription.noPlan")}
                </p>
                <p className="text-muted-foreground mt-2 text-sm">
                  {t("page.subscription.noPlanDescription")}
                </p>
              </>
            )}
          </CardContent>
        </Card>

        {/* Shared credit pool card */}
        <Card className="gap-3 py-5">
          <CardHeader>
            <CardTitle className="text-muted-foreground flex items-center gap-2 text-sm font-medium">
              <Coins className="text-primary size-4" />
              {t("page.pool.title")}
            </CardTitle>
          </CardHeader>
          <CardContent>
            <p className="text-3xl leading-none font-bold tracking-tight tabular-nums">
              {formatNumber(overview.billing.totalCredits, locale)}
            </p>
            <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
              <span className="flex items-baseline gap-1.5">
                <span className="text-muted-foreground">{t("page.pool.subscription")}</span>
                <span className="font-semibold tabular-nums">
                  {formatNumber(overview.billing.subscriptionCredits, locale)}
                </span>
              </span>
              <span className="bg-border hidden h-3.5 w-px sm:inline-block" />
              <span className="flex items-baseline gap-1.5">
                <span className="text-muted-foreground">{t("page.pool.purchased")}</span>
                <span className="font-semibold tabular-nums">
                  {formatNumber(overview.billing.purchasedCredits, locale)}
                </span>
              </span>
            </div>
          </CardContent>
        </Card>
      </div>

      {/* Members & seats card */}
      <TeamMembersCard
        key={`${organizationId}:${currentUserId}`}
        organizationId={organizationId}
        currentUserId={currentUserId}
        currentRole={memberForRender?.role}
        seats={overview.seats}
        hasTeamSubscription={overview.hasTeamSubscription}
        members={orgForRender?.members ?? []}
        invitations={orgForRender?.invitations ?? []}
        onMutated={refreshMembersData}
        onRefresh={refreshMembersData}
        onLeaveConfirmed={() =>
          setConfirmedSelfLeave({
            organizationId,
            currentUserId,
          })
        }
        onLeaveActivationFailure={(failure) =>
          setLeaveActivationFailure({
            organizationId,
            currentUserId,
            failure,
          })
        }
      />

      {/* Team activity card */}
      <TeamActivityCard organizationId={organizationId} />
    </div>
  );
}
