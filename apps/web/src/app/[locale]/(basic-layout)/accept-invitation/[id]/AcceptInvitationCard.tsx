/**
 * [INPUT]: Depends on @/lib/auth/auth-client for authClient.organization
 *          (acceptInvitation/rejectInvitation/setActive) and signOut,
 *          shadcn Card/Button, the i18n Team namespace
 * [OUTPUT]: Exports the AcceptInvitationCard client component
 * [POS]: The interaction card of the accept-invitation page — on accept,
 *        setActive switches into the team workspace and routes to
 *        /dashboard/team; invalid/already-settled invitations render a
 *        read-only state; an email mismatch offers a "sign out and switch
 *        account" exit (signOut, then back to the login page carrying ?next=)
 * [PROTOCOL]: Update this header on changes, then check CLAUDE.md
 */
"use client";

import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { useRouter } from "@/i18n/routing";
import { authClient } from "@/lib/auth/auth-client";
import { classifyAuthUiFailure, type AuthUiFailure } from "@/lib/auth/ui-recovery";
import { Loader2, MailX, Users } from "lucide-react";
import { useTranslations } from "next-intl";
import { useState } from "react";
import { toast } from "sonner";

interface AcceptInvitationCardProps {
  invitationId: string;
  organizationName: string | null;
  inviterEmail: string | null;
  pending: boolean;
  loadFailure: "invalid" | "wrongAccount" | "sessionExpired" | "transient" | null;
}

type FailureStage = "accept" | "activate" | "decline" | "switch";

export function AcceptInvitationCard({
  invitationId,
  organizationName,
  inviterEmail,
  pending,
  loadFailure,
}: AcceptInvitationCardProps) {
  const t = useTranslations("Team");
  const router = useRouter();
  const [busy, setBusy] = useState<"accept" | "decline" | "switch" | null>(null);
  const [acceptedOrganizationId, setAcceptedOrganizationId] = useState<string | null>(null);
  const [operationFailure, setOperationFailure] = useState<{
    failure: AuthUiFailure;
    stage: FailureStage;
  } | null>(null);

  const activateOrganization = async (organizationId: string) => {
    setBusy("accept");
    setOperationFailure(null);
    try {
      const { error } = await authClient.organization.setActive({
        organizationId,
      });
      if (error) {
        setOperationFailure({
          failure: classifyAuthUiFailure(error),
          stage: "activate",
        });
        return;
      }
      toast.success(t("invite.accepted"));
      router.push("/dashboard/team");
    } catch (error) {
      setOperationFailure({
        failure: classifyAuthUiFailure(error),
        stage: "activate",
      });
    } finally {
      setBusy(null);
    }
  };

  // Rescue exit for email mismatches: sign out, then return to login with
  // ?next= — after signing in with the invited email the user lands right
  // back on this invitation page, no hunting for a logout button.
  const switchAccount = async () => {
    setBusy("switch");
    setOperationFailure(null);
    try {
      const { error } = await authClient.signOut();
      if (error) {
        setOperationFailure({
          failure: classifyAuthUiFailure(error),
          stage: "switch",
        });
        return;
      }
      router.push(`/login?next=/accept-invitation/${invitationId}`);
    } catch (error) {
      setOperationFailure({
        failure: classifyAuthUiFailure(error),
        stage: "switch",
      });
    } finally {
      setBusy(null);
    }
  };

  if (!pending || !organizationName) {
    const isTransient = loadFailure === "transient";
    const isSessionExpired = loadFailure === "sessionExpired";
    const isWrongAccount = loadFailure === "wrongAccount";
    return (
      <Card className="w-full max-w-md text-center">
        <CardHeader>
          <MailX className="text-muted-foreground mx-auto mb-2 size-10" />
          <CardTitle>
            {isTransient
              ? t("invite.loadFailed")
              : isSessionExpired
                ? t("invite.sessionExpired")
                : isWrongAccount
                  ? t("invite.wrongAccount")
                  : t("invite.invalid")}
          </CardTitle>
          <CardDescription>
            {isTransient
              ? t("invite.loadFailedHint")
              : isSessionExpired
                ? t("invite.sessionExpiredHint")
                : isWrongAccount
                  ? t("invite.wrongAccountHint")
                  : t("invite.invalidHint")}
          </CardDescription>
          {operationFailure && (
            <div role="alert" aria-live="assertive" className="rounded-md border p-3 text-sm">
              <p className="font-medium">
                {operationFailure.failure.kind === "session_expired"
                  ? t("invite.sessionExpired")
                  : t("invite.switchFailed")}
              </p>
              <p className="text-muted-foreground mt-1">{t("invite.retryHint")}</p>
              <Button
                type="button"
                variant="outline"
                className="mt-3"
                onClick={
                  operationFailure.failure.kind === "session_expired"
                    ? () => router.push(`/login?next=/accept-invitation/${invitationId}`)
                    : switchAccount
                }
              >
                {operationFailure.failure.kind === "session_expired"
                  ? t("invite.signInAgain")
                  : t("invite.retry")}
              </Button>
            </div>
          )}
        </CardHeader>
        <CardFooter className="justify-center gap-3">
          {isWrongAccount && !operationFailure && (
            <Button onClick={switchAccount} disabled={busy !== null}>
              {busy === "switch" ? (
                <Loader2 className="size-4 animate-spin" />
              ) : (
                t("invite.switchAccount")
              )}
            </Button>
          )}
          {(isTransient || isSessionExpired) && (
            <Button
              onClick={() => {
                if (isSessionExpired) {
                  router.push(`/login?next=/accept-invitation/${invitationId}`);
                } else {
                  router.refresh();
                }
              }}
            >
              {isSessionExpired ? t("invite.signInAgain") : t("invite.retry")}
            </Button>
          )}
          <Button variant="outline" onClick={() => router.push("/")} disabled={busy !== null}>
            {t("invite.backHome")}
          </Button>
        </CardFooter>
      </Card>
    );
  }

  const accept = async () => {
    if (acceptedOrganizationId) {
      await activateOrganization(acceptedOrganizationId);
      return;
    }
    setBusy("accept");
    setOperationFailure(null);
    try {
      const { data, error } = await authClient.organization.acceptInvitation({
        invitationId,
      });
      if (error || !data) {
        setOperationFailure({
          failure: classifyAuthUiFailure(error),
          stage: "accept",
        });
        return;
      }

      const organizationId = data.member.organizationId;
      setAcceptedOrganizationId(organizationId);
      setBusy(null);
      await activateOrganization(organizationId);
    } catch (error) {
      setOperationFailure({
        failure: classifyAuthUiFailure(error),
        stage: "accept",
      });
    } finally {
      setBusy(null);
    }
  };

  const decline = async () => {
    if (acceptedOrganizationId) return;
    setBusy("decline");
    setOperationFailure(null);
    try {
      const { error } = await authClient.organization.rejectInvitation({
        invitationId,
      });
      if (error) {
        setOperationFailure({
          failure: classifyAuthUiFailure(error),
          stage: "decline",
        });
        return;
      }
      toast.success(t("invite.declined"));
      router.push("/");
    } catch (error) {
      setOperationFailure({
        failure: classifyAuthUiFailure(error),
        stage: "decline",
      });
    } finally {
      setBusy(null);
    }
  };

  const retryOperation = () => {
    if (operationFailure?.failure.kind === "session_expired") {
      router.push(`/login?next=/accept-invitation/${invitationId}`);
      return;
    }
    if (operationFailure?.stage === "activate" && acceptedOrganizationId) {
      void activateOrganization(acceptedOrganizationId);
    } else if (operationFailure?.stage === "decline") {
      void decline();
    } else if (operationFailure?.stage === "switch") {
      void switchAccount();
    } else {
      void accept();
    }
  };

  return (
    <Card className="w-full max-w-md text-center">
      <CardHeader>
        <Users className="text-primary mx-auto mb-2 size-10" />
        <CardTitle className="break-words">{t("invite.title", { organizationName })}</CardTitle>
        <CardDescription className="break-words">
          {t("invite.invitedBy", { inviter: inviterEmail ?? "A teammate" })}
        </CardDescription>
      </CardHeader>
      <CardContent className="flex justify-center gap-3">
        {operationFailure && (
          <div
            role="alert"
            aria-live="assertive"
            className="w-full rounded-md border p-3 text-left text-sm"
          >
            <p className="font-medium">
              {operationFailure.stage === "activate"
                ? t("invite.activationFailed")
                : operationFailure.failure.kind === "session_expired"
                  ? t("invite.sessionExpired")
                  : operationFailure.stage === "decline"
                    ? t("invite.declineFailed")
                    : t("invite.acceptFailed")}
            </p>
            <p className="text-muted-foreground mt-1">
              {operationFailure.stage === "activate"
                ? t("invite.activationFailedHint")
                : t("invite.retryHint")}
            </p>
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="mt-3"
              onClick={retryOperation}
            >
              {operationFailure.failure.kind === "session_expired"
                ? t("invite.signInAgain")
                : operationFailure.stage === "activate"
                  ? t("invite.retryActivation")
                  : t("invite.retry")}
            </Button>
          </div>
        )}
      </CardContent>
      <CardFooter className="justify-center gap-3">
        <Button onClick={accept} disabled={busy !== null}>
          {busy === "accept" ? (
            <>
              <Loader2 className="size-4 animate-spin" />
              {t("invite.accepting")}
            </>
          ) : acceptedOrganizationId ? (
            t("invite.continueToTeam")
          ) : (
            t("invite.accept")
          )}
        </Button>
        <Button
          variant="outline"
          onClick={decline}
          disabled={busy !== null || !!acceptedOrganizationId}
        >
          {busy === "decline" ? (
            <>
              <Loader2 className="size-4 animate-spin" />
              {t("invite.declining")}
            </>
          ) : (
            t("invite.decline")
          )}
        </Button>
      </CardFooter>
    </Card>
  );
}
