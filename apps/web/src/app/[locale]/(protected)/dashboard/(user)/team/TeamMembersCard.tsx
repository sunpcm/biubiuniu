/**
 * [INPUT]: Depends on @/lib/auth/auth-client's authClient.organization
 *          (inviteMember/cancelInvitation/removeMember/updateMemberRole/leave),
 *          shadcn Card/Badge/Button/Input/Select/Avatar/AlertDialog,
 *          @/i18n/routing's Link, the i18n Team namespace, dayjs
 * [OUTPUT]: Exports the TeamMembersCard client component
 * [POS]: The members/seats card of dashboard/(user)/team — consumed by
 *        TeamDashboard: header refresh button (onRefresh injected by the
 *        parent) + seat usage + member list (owner changes roles, owner/admin
 *        removes, a non-owner may leave on their own — after leaving, the
 *        active workspace falls back to personal) + three-state invite area
 *        (no team subscription → purchase nudge pointing at pricing / seats
 *        full including pending placeholders → inline notice / otherwise the
 *        form; the client-side prediction mirrors the server invitation hook,
 *        a 403 is only the concurrency backstop and triggers a resync) +
 *        pending invitation list (canManage may copy the invite link / cancel;
 *        the link shares the /accept-invitation/{id} path with the invitation
 *        email); members/invitations come from useActiveOrganization
 *        (better-auth refetches automatically after mutations); seat counts go
 *        through onMutated so the parent invalidates overview; a confirmed
 *        self-leave hands activation failure to the parent so recovery survives
 *        the expected member-card loss
 * [PROTOCOL]: Update this header on changes, then check CLAUDE.md
 */

"use client";

import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardAction, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { PRICING_PATH } from "@/config/public-paths";
import { Link as I18nLink, useRouter } from "@/i18n/routing";
import { authClient } from "@/lib/auth/auth-client";
import { classifyAuthUiFailure, type AuthUiFailure } from "@/lib/auth/ui-recovery";
import dayjs from "dayjs";
import {
  Check,
  Copy,
  Loader2,
  LogOut,
  MailPlus,
  RefreshCw,
  Sparkles,
  UserMinus,
  Users,
  X,
} from "lucide-react";
import { useTranslations } from "next-intl";
import { useState } from "react";
import { toast } from "sonner";

// Minimal slice of better-auth's get-full-organization response —
// structural typing decouples this component from plugin version bumps.
interface TeamMemberEntry {
  id: string;
  userId: string;
  role: string;
  user: { name?: string | null; email: string; image?: string | null };
}

interface TeamInvitationEntry {
  id: string;
  email: string;
  role?: string | null;
  status: string;
  expiresAt: Date | string;
}

interface MemberOperationFailure {
  failure: AuthUiFailure;
  stage: "invite" | "cancel" | "remove" | "role" | "leave" | "activate";
  targetId?: string;
  role?: "member" | "admin";
}

type ConfirmedMutation = {
  stage: "invite" | "cancel" | "remove" | "role";
  targetId?: string;
};

export function TeamMembersCard({
  organizationId,
  currentUserId,
  currentRole,
  seats,
  hasTeamSubscription,
  members,
  invitations,
  onMutated,
  onRefresh,
  onLeaveConfirmed,
  onLeaveActivationFailure,
}: {
  organizationId: string;
  currentUserId: string;
  currentRole: string | undefined;
  seats: { used: number; total: number };
  /** Live team subscription flag — same source of truth as the server invitation hook (getTeamOverview) */
  hasTeamSubscription: boolean;
  members: TeamMemberEntry[];
  invitations: TeamInvitationEntry[];
  onMutated: () => Promise<unknown>;
  /** Manually refresh every data source of this card (activeOrg members/invitations + overview seats/subscription) */
  onRefresh: () => Promise<unknown>;
  /** Notify the parent that a self-leave was confirmed for this organization */
  onLeaveConfirmed: () => void;
  /** Keep personal-workspace activation recovery outside the now-unavailable member card */
  onLeaveActivationFailure: (failure: AuthUiFailure) => void;
}) {
  const t = useTranslations("Team");
  const router = useRouter();

  const isOwner = currentRole === "owner";
  const canManage = isOwner || currentRole === "admin";
  const [leaving, setLeaving] = useState(false);

  const [inviteEmail, setInviteEmail] = useState("");
  const [inviteRole, setInviteRole] = useState<"member" | "admin">("member");
  const [sending, setSending] = useState(false);
  const [busyMemberId, setBusyMemberId] = useState<string | null>(null);
  const [cancelingId, setCancelingId] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [leftOrganization, setLeftOrganization] = useState(false);
  const [operationFailure, setOperationFailure] = useState<MemberOperationFailure | null>(null);
  const [staleNotice, setStaleNotice] = useState<{
    title: string;
    description: string;
  } | null>(null);
  const [confirmedMutation, setConfirmedMutation] = useState<ConfirmedMutation | null>(null);

  const refreshAfterMutation = async (confirmed: ConfirmedMutation) => {
    // Better Auth's refetch promise resolves void even when its read failed, so
    // lock before awaiting and unlock only through the parent's explicit reads.
    setConfirmedMutation(confirmed);
    setStaleNotice(null);
    try {
      await onMutated();
      setConfirmedMutation(null);
    } catch {
      setStaleNotice({
        title: t("page.members.refreshAfterSuccessTitle"),
        description: t("page.members.refreshAfterSuccessDescription"),
      });
    }
  };

  const refreshAfterFailure = async () => {
    try {
      await onMutated();
    } catch {
      setStaleNotice({
        title: t("page.members.refreshFailed"),
        description: t("page.members.refreshFailedHint"),
      });
    }
  };

  const failureTitle = (failure: AuthUiFailure, fallback: string) => {
    if (failure.kind === "session_expired") {
      return t("page.recovery.sessionExpired");
    }
    if (failure.kind === "forbidden") {
      return t("page.recovery.forbidden");
    }
    return fallback;
  };

  const failureDescription = (failure: AuthUiFailure) => {
    if (failure.kind === "session_expired") {
      return t("page.recovery.sessionExpiredHint");
    }
    if (failure.kind === "forbidden") {
      return t("page.recovery.forbiddenHint");
    }
    if (
      failure.kind === "transient" ||
      failure.kind === "rate_limited" ||
      failure.kind === "unknown"
    ) {
      return t("page.recovery.transientHint");
    }
    return t("page.recovery.rejectedHint");
  };

  const handleRefresh = async () => {
    if (refreshing) return;
    setRefreshing(true);
    setStaleNotice(null);
    try {
      await onRefresh();
      setConfirmedMutation(null);
    } catch {
      // A confirmed mutation remains locked across repeated refresh failures.
      // Keep that success context instead of replacing it with a generic error.
      setStaleNotice({
        title: confirmedMutation
          ? t("page.members.refreshAfterSuccessTitle")
          : t("page.members.refreshFailed"),
        description: confirmedMutation
          ? t("page.members.refreshAfterSuccessDescription")
          : t("page.members.refreshFailedHint"),
      });
    } finally {
      setRefreshing(false);
    }
  };

  // Expired and settled invitations are filtered at read time — same
  // definition of "pending placeholder" as the server side.
  const pendingInvitations = invitations.filter(
    (inv) => inv.status === "pending" && dayjs(inv.expiresAt).isAfter(dayjs()),
  );

  // Mirrors the server beforeCreateInvitation hook: member count + pending
  // invitation placeholders. No subscription / seats full replaces the form
  // at render time — a predictable 403 should never be user-discoverable.
  const seatsLeft = seats.total - seats.used - pendingInvitations.length > 0;
  const inviteRefreshPending = confirmedMutation?.stage === "invite";

  const handleInvite = async (e?: React.FormEvent) => {
    e?.preventDefault();
    const email = inviteEmail.trim();
    if (!email || sending || inviteRefreshPending) return;

    setSending(true);
    setOperationFailure(null);
    try {
      const { error } = await authClient.organization.inviteMember({
        email,
        role: inviteRole,
        organizationId,
      });
      if (error) {
        const failure = classifyAuthUiFailure(error);
        setOperationFailure({ failure, stage: "invite" });
        toast.error(failureTitle(failure, t("page.members.invite.failed")));
        // A 403 can be a stale subscription/seat prediction or a permission
        // change. Refresh the source of truth without retrying the mutation.
        if (failure.kind === "forbidden") {
          await refreshAfterFailure();
        }
        return;
      }
      toast.success(t("page.members.invite.sent"));
      setInviteEmail("");
      await refreshAfterMutation({ stage: "invite" });
    } catch (error) {
      const failure = classifyAuthUiFailure(error);
      setOperationFailure({ failure, stage: "invite" });
      toast.error(failureTitle(failure, t("page.members.invite.failed")));
    } finally {
      setSending(false);
    }
  };

  const handleCancelInvitation = async (invitationId: string) => {
    setCancelingId(invitationId);
    setOperationFailure(null);
    try {
      const { error } = await authClient.organization.cancelInvitation({
        invitationId,
      });
      if (error) {
        const failure = classifyAuthUiFailure(error);
        setOperationFailure({
          failure,
          stage: "cancel",
          targetId: invitationId,
        });
        toast.error(failureTitle(failure, t("page.members.pending.cancelFailed")));
        return;
      }
      toast.success(t("page.members.pending.canceled"));
      await refreshAfterMutation({
        stage: "cancel",
        targetId: invitationId,
      });
    } catch (error) {
      const failure = classifyAuthUiFailure(error);
      setOperationFailure({
        failure,
        stage: "cancel",
        targetId: invitationId,
      });
      toast.error(failureTitle(failure, t("page.members.pending.cancelFailed")));
    } finally {
      setCancelingId(null);
    }
  };

  // Copy invite link: same landing path as the invitation email
  // (/accept-invitation/{id}), so inviters can share it over IM etc.;
  // success feedback swaps to a Check icon in place, no toast.
  const handleCopyInviteLink = async (invitationId: string) => {
    try {
      await navigator.clipboard.writeText(
        `${window.location.origin}/accept-invitation/${invitationId}`,
      );
      setCopiedId(invitationId);
      setTimeout(() => setCopiedId((id) => (id === invitationId ? null : id)), 1500);
    } catch {
      toast.error(t("page.members.pending.copyFailed"));
    }
  };

  const handleRemove = async (memberId: string) => {
    setBusyMemberId(memberId);
    setOperationFailure(null);
    try {
      const { error } = await authClient.organization.removeMember({
        memberIdOrEmail: memberId,
        organizationId,
      });
      if (error) {
        const failure = classifyAuthUiFailure(error);
        setOperationFailure({
          failure,
          stage: "remove",
          targetId: memberId,
        });
        toast.error(failureTitle(failure, t("page.members.removeFailed")));
        return;
      }
      await refreshAfterMutation({ stage: "remove", targetId: memberId });
    } catch (error) {
      const failure = classifyAuthUiFailure(error);
      setOperationFailure({
        failure,
        stage: "remove",
        targetId: memberId,
      });
      toast.error(failureTitle(failure, t("page.members.removeFailed")));
    } finally {
      setBusyMemberId(null);
    }
  };

  // Self-serve leave (non-owner): after leaving, the active workspace falls
  // back to personal and refresh lets the page naturally switch to the
  // onboarding/personal state — owners cannot leave (an org needs an owner).
  const handleLeave = async () => {
    if (leaving) return;
    let leaveConfirmed = leftOrganization;
    setLeaving(true);
    setOperationFailure(null);
    try {
      if (!leaveConfirmed) {
        const { error } = await authClient.organization.leave({
          organizationId,
        });
        if (error) {
          const failure = classifyAuthUiFailure(error);
          setOperationFailure({ failure, stage: "leave" });
          toast.error(failureTitle(failure, t("page.members.leave.failed")));
          return;
        }
        setLeftOrganization(true);
        onLeaveConfirmed();
        leaveConfirmed = true;
      }

      const { error: activationError } = await authClient.organization.setActive({
        organizationId: null,
      });
      if (activationError) {
        const failure = classifyAuthUiFailure(activationError);
        onLeaveActivationFailure(failure);
        setOperationFailure({ failure, stage: "activate" });
        toast.error(failureTitle(failure, t("page.members.leave.activationFailed")));
        return;
      }

      toast.success(t("page.members.leave.left"));
      router.refresh();
    } catch (error) {
      const failure = classifyAuthUiFailure(error);
      if (leaveConfirmed) onLeaveActivationFailure(failure);
      setOperationFailure({
        failure,
        stage: leaveConfirmed ? "activate" : "leave",
      });
      toast.error(
        failureTitle(
          failure,
          leaveConfirmed
            ? t("page.members.leave.activationFailed")
            : t("page.members.leave.failed"),
        ),
      );
    } finally {
      setLeaving(false);
    }
  };

  const handleRoleChange = async (memberId: string, role: string) => {
    setBusyMemberId(memberId);
    setOperationFailure(null);
    try {
      const nextRole = role as "member" | "admin";
      const { error } = await authClient.organization.updateMemberRole({
        memberId,
        role: nextRole,
        organizationId,
      });
      if (error) {
        const failure = classifyAuthUiFailure(error);
        setOperationFailure({
          failure,
          stage: "role",
          targetId: memberId,
          role: nextRole,
        });
        toast.error(failureTitle(failure, t("page.members.roleUpdateFailed")));
        return;
      }
      await refreshAfterMutation({ stage: "role", targetId: memberId });
    } catch (error) {
      const failure = classifyAuthUiFailure(error);
      setOperationFailure({
        failure,
        stage: "role",
        targetId: memberId,
        role: role as "member" | "admin",
      });
      toast.error(failureTitle(failure, t("page.members.roleUpdateFailed")));
    } finally {
      setBusyMemberId(null);
    }
  };

  const retryOperation = () => {
    if (!operationFailure) return;
    if (operationFailure.failure.kind === "session_expired") {
      router.push("/login");
      return;
    }
    if (operationFailure.stage === "invite") {
      void handleInvite();
    } else if (operationFailure.stage === "cancel" && operationFailure.targetId) {
      void handleCancelInvitation(operationFailure.targetId);
    } else if (operationFailure.stage === "remove" && operationFailure.targetId) {
      void handleRemove(operationFailure.targetId);
    } else if (
      operationFailure.stage === "role" &&
      operationFailure.targetId &&
      operationFailure.role
    ) {
      void handleRoleChange(operationFailure.targetId, operationFailure.role);
    } else {
      void handleLeave();
    }
  };

  const roleLabel = (role: string) =>
    t.has(`page.members.role.${role}`) ? t(`page.members.role.${role}`) : role;

  return (
    <Card className="gap-3 py-5">
      <CardHeader>
        <CardTitle className="text-muted-foreground flex items-center gap-2 text-sm font-medium">
          <Users className="text-primary size-4" />
          {t("page.members.title")}
        </CardTitle>
        <CardAction className="flex items-center gap-1">
          <Badge variant="outline" className="tabular-nums">
            {t("page.members.seats", {
              used: seats.used,
              total: seats.total,
            })}
          </Badge>
          <Button
            variant="ghost"
            size="icon"
            className="text-muted-foreground size-8"
            title={t("page.refresh")}
            aria-label={t("page.refresh")}
            disabled={refreshing}
            onClick={handleRefresh}
          >
            <RefreshCw className={refreshing ? "size-4 animate-spin" : "size-4"} />
          </Button>
        </CardAction>
      </CardHeader>
      <CardContent className="space-y-5">
        {operationFailure && (
          <div role="alert" aria-live="assertive" className="rounded-md border p-3 text-sm">
            <p className="font-medium">
              {operationFailure.stage === "activate"
                ? failureTitle(operationFailure.failure, t("page.members.leave.activationFailed"))
                : operationFailure.stage === "leave"
                  ? failureTitle(operationFailure.failure, t("page.members.leave.failed"))
                  : operationFailure.stage === "remove"
                    ? failureTitle(operationFailure.failure, t("page.members.removeFailed"))
                    : operationFailure.stage === "role"
                      ? failureTitle(operationFailure.failure, t("page.members.roleUpdateFailed"))
                      : operationFailure.stage === "cancel"
                        ? failureTitle(
                            operationFailure.failure,
                            t("page.members.pending.cancelFailed"),
                          )
                        : failureTitle(operationFailure.failure, t("page.members.invite.failed"))}
            </p>
            <p className="text-muted-foreground mt-1">
              {failureDescription(operationFailure.failure)}
            </p>
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="mt-3"
              onClick={retryOperation}
            >
              {operationFailure.failure.kind === "session_expired"
                ? t("page.recovery.signInAgain")
                : operationFailure.stage === "activate"
                  ? t("page.members.leave.retryActivation")
                  : t("page.retry")}
            </Button>
          </div>
        )}
        {staleNotice && (
          <div role="alert" aria-live="assertive" className="rounded-md border p-3 text-sm">
            <p className="font-medium">{staleNotice.title}</p>
            <p className="text-muted-foreground mt-1">{staleNotice.description}</p>
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="mt-3"
              disabled={refreshing}
              onClick={handleRefresh}
            >
              {t("page.refresh")}
            </Button>
          </div>
        )}

        {/* Member list */}
        <ul className="space-y-1">
          {members.map((m) => {
            const displayName = m.user.name || m.user.email;
            const isSelf = m.userId === currentUserId;
            const roleRefreshPending =
              confirmedMutation?.stage === "role" && confirmedMutation.targetId === m.id;
            const removeRefreshPending =
              confirmedMutation?.stage === "remove" && confirmedMutation.targetId === m.id;
            const busy = busyMemberId === m.id || roleRefreshPending;
            return (
              <li
                key={m.id}
                className="hover:bg-accent/50 flex items-center gap-3 rounded-lg px-2 py-2"
              >
                <Avatar className="size-8">
                  <AvatarImage src={m.user.image ?? undefined} />
                  <AvatarFallback>{displayName.charAt(0).toUpperCase()}</AvatarFallback>
                </Avatar>
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-medium break-words">
                    {displayName}
                    {isSelf && (
                      <span className="text-muted-foreground ml-1.5 text-xs">
                        {t("page.members.you")}
                      </span>
                    )}
                  </p>
                  <p className="text-muted-foreground text-xs break-words">{m.user.email}</p>
                </div>

                {/* Role: the owner can switch non-owner members between admin/member */}
                {isOwner && m.role !== "owner" ? (
                  <Select
                    value={m.role}
                    disabled={busy}
                    onValueChange={(role) => handleRoleChange(m.id, role)}
                  >
                    <SelectTrigger
                      size="sm"
                      className="w-28"
                      aria-label={t("page.members.roleFor", {
                        name: displayName,
                      })}
                    >
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="admin">{t("page.members.role.admin")}</SelectItem>
                      <SelectItem value="member">{t("page.members.role.member")}</SelectItem>
                    </SelectContent>
                  </Select>
                ) : (
                  <Badge variant={m.role === "owner" ? "default" : "secondary"}>
                    {roleLabel(m.role)}
                  </Badge>
                )}

                {/* Leave: a non-owner can remove themselves from the team */}
                {isSelf && m.role !== "owner" && (
                  <AlertDialog>
                    <AlertDialogTrigger asChild>
                      <Button
                        variant="ghost"
                        size="icon"
                        className="text-muted-foreground hover:text-destructive size-8"
                        disabled={leaving || leftOrganization}
                        aria-label={t("page.members.leave.title")}
                      >
                        {leaving ? (
                          <Loader2 className="size-4 animate-spin" />
                        ) : (
                          <LogOut className="size-4" />
                        )}
                      </Button>
                    </AlertDialogTrigger>
                    <AlertDialogContent>
                      <AlertDialogHeader>
                        <AlertDialogTitle>{t("page.members.leave.title")}</AlertDialogTitle>
                        <AlertDialogDescription>
                          {t("page.members.leave.description")}
                        </AlertDialogDescription>
                      </AlertDialogHeader>
                      <AlertDialogFooter>
                        <AlertDialogCancel>{t("page.members.removeCancel")}</AlertDialogCancel>
                        <AlertDialogAction
                          className="bg-destructive hover:bg-destructive/90 text-white"
                          onClick={handleLeave}
                        >
                          {t("page.members.leave.confirm")}
                        </AlertDialogAction>
                      </AlertDialogFooter>
                    </AlertDialogContent>
                  </AlertDialog>
                )}

                {/* Remove: owner/admin can remove members that are neither owner nor self */}
                {canManage && m.role !== "owner" && !isSelf && (
                  <AlertDialog>
                    <AlertDialogTrigger asChild>
                      <Button
                        variant="ghost"
                        size="icon"
                        className="text-muted-foreground hover:text-destructive size-8"
                        disabled={busy || removeRefreshPending}
                        aria-label={t("page.members.removeTitle")}
                      >
                        {busy ? (
                          <Loader2 className="size-4 animate-spin" />
                        ) : (
                          <UserMinus className="size-4" />
                        )}
                      </Button>
                    </AlertDialogTrigger>
                    <AlertDialogContent>
                      <AlertDialogHeader>
                        <AlertDialogTitle>{t("page.members.removeTitle")}</AlertDialogTitle>
                        <AlertDialogDescription>
                          {t("page.members.removeDescription", {
                            name: displayName,
                          })}
                        </AlertDialogDescription>
                      </AlertDialogHeader>
                      <AlertDialogFooter>
                        <AlertDialogCancel>{t("page.members.removeCancel")}</AlertDialogCancel>
                        <AlertDialogAction
                          className="bg-destructive hover:bg-destructive/90 text-white"
                          onClick={() => handleRemove(m.id)}
                        >
                          {t("page.members.removeConfirm")}
                        </AlertDialogAction>
                      </AlertDialogFooter>
                    </AlertDialogContent>
                  </AlertDialog>
                )}
              </li>
            );
          })}
        </ul>

        {/* --------------------------------------------------------------
            Invite area (owner/admin only), three states, mirroring the
            server-side seat hook: no team subscription → purchase nudge;
            seats full → inline notice; otherwise → invite form.
            The server hook stays the enforcement line — this just keeps
            users from walking into a predictable 403.
        -------------------------------------------------------------- */}
        {canManage && !hasTeamSubscription && (
          <div className="flex flex-col items-start gap-3 rounded-lg border border-dashed px-4 py-4 sm:flex-row sm:items-center">
            <p className="text-muted-foreground flex-1 text-sm">
              {t("page.members.invite.requiresPlan")}
            </p>
            <Button asChild size="sm">
              <I18nLink href={PRICING_PATH}>
                <Sparkles className="size-3.5" />
                {t("page.subscription.viewPlans")}
              </I18nLink>
            </Button>
          </div>
        )}

        {canManage && hasTeamSubscription && !seatsLeft && (
          <div className="rounded-lg border border-dashed px-4 py-4">
            <p className="text-muted-foreground text-sm">{t("page.members.invite.seatsFull")}</p>
          </div>
        )}

        {canManage && hasTeamSubscription && seatsLeft && (
          <form onSubmit={handleInvite} className="flex flex-col gap-2 sm:flex-row sm:items-end">
            <div className="grid min-w-0 flex-1 gap-1.5">
              <label htmlFor="invite-email" className="text-sm font-medium">
                {t("page.members.invite.emailLabel")}
              </label>
              <Input
                id="invite-email"
                name="invite-email"
                type="email"
                autoComplete="email"
                value={inviteEmail}
                onChange={(e) => setInviteEmail(e.target.value)}
                placeholder={t("page.members.invite.emailPlaceholder")}
                disabled={sending || inviteRefreshPending}
                required
              />
            </div>
            <div className="flex gap-2">
              <Select
                value={inviteRole}
                disabled={sending || inviteRefreshPending}
                onValueChange={(v) => setInviteRole(v as "member" | "admin")}
              >
                <SelectTrigger className="w-28" aria-label={t("page.members.invite.roleLabel")}>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="member">{t("page.members.role.member")}</SelectItem>
                  <SelectItem value="admin">{t("page.members.role.admin")}</SelectItem>
                </SelectContent>
              </Select>
              <Button
                type="submit"
                disabled={sending || inviteRefreshPending || !inviteEmail.trim()}
              >
                {sending ? (
                  <Loader2 className="size-4 animate-spin" />
                ) : (
                  <MailPlus className="size-4" />
                )}
                {t("page.members.invite.button")}
              </Button>
            </div>
          </form>
        )}

        {/* Pending invitations */}
        {pendingInvitations.length > 0 && (
          <div>
            <p className="text-muted-foreground mb-2 text-xs font-medium">
              {t("page.members.pending.title")}
            </p>
            <ul className="space-y-1">
              {pendingInvitations.map((inv) => (
                <li
                  key={inv.id}
                  className="flex items-center gap-3 rounded-lg border border-dashed px-3 py-2"
                >
                  <div className="min-w-0 flex-1">
                    <p className="text-sm break-words">{inv.email}</p>
                    <p className="text-muted-foreground text-xs">
                      {t("page.members.pending.expires", {
                        date: dayjs(inv.expiresAt).format("YYYY-MM-DD HH:mm"),
                      })}
                    </p>
                  </div>
                  {inv.role && <Badge variant="outline">{roleLabel(inv.role)}</Badge>}
                  {canManage && (
                    <>
                      <Button
                        variant="ghost"
                        size="icon"
                        className="text-muted-foreground size-8"
                        title={t("page.members.pending.copyLink")}
                        aria-label={t("page.members.pending.copyLink")}
                        onClick={() => handleCopyInviteLink(inv.id)}
                      >
                        {copiedId === inv.id ? (
                          <Check className="size-4 text-emerald-500" />
                        ) : (
                          <Copy className="size-4" />
                        )}
                      </Button>
                      <Button
                        variant="ghost"
                        size="icon"
                        className="text-muted-foreground hover:text-destructive size-8"
                        disabled={
                          cancelingId === inv.id ||
                          (confirmedMutation?.stage === "cancel" &&
                            confirmedMutation.targetId === inv.id)
                        }
                        onClick={() => handleCancelInvitation(inv.id)}
                        aria-label={t("page.members.pending.cancelInvitation")}
                      >
                        {cancelingId === inv.id ? (
                          <Loader2 className="size-4 animate-spin" />
                        ) : (
                          <X className="size-4" />
                        )}
                      </Button>
                    </>
                  )}
                </li>
              ))}
            </ul>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
