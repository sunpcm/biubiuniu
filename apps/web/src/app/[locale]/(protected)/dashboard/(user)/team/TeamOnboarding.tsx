/**
 * [INPUT]: Depends on @/lib/auth/auth-client's authClient.organization
 *          (create/setActive + useListOrganizations), shadcn
 *          Card/Button/Input/Skeleton, @/i18n/routing's useRouter,
 *          next/navigation's useSearchParams, the i18n Team namespace
 * [OUTPUT]: Exports the TeamOnboarding client component (props: forceCreate)
 * [POS]: The onboarding state of dashboard/(user)/team — the create view is
 *        URL-driven (?create=1 or zero organizations); multi-org aware: the
 *        selection list carries a "create another" entry and the create card
 *        shows a back button when organizations already exist; the slug is
 *        derived from the name + a random suffix against collisions; creating
 *        and selecting both settle through setActive + URL convergence +
 *        refresh, after which page.tsx routes to TeamDashboard (?plan is kept
 *        to relay the subscription)
 * [PROTOCOL]: Update this header on changes, then check CLAUDE.md
 */

"use client";

import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { useRouter } from "@/i18n/routing";
import { authClient } from "@/lib/auth/auth-client";
import { classifyAuthUiFailure, type AuthUiFailure } from "@/lib/auth/ui-recovery";
import { ArrowLeft, ArrowRight, Loader2, Plus, Users } from "lucide-react";
import { useTranslations } from "next-intl";
import { useSearchParams } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";

/**
 * Name → slug: lowercase hyphens + random suffix against collisions.
 * Non-latin names (e.g. pure CJK) sanitize to empty and uniformly fall back
 * to team-{suffix} — no special branch.
 */
function slugifyTeamName(name: string): string {
  const base = name
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  const suffix = Math.random().toString(36).slice(2, 8);
  return base ? `${base}-${suffix}` : `team-${suffix}`;
}

export function TeamOnboarding({
  forceCreate = false,
}: {
  /** ?create=1 deep link: force the create view even with existing teams (multi-org entry) */
  forceCreate?: boolean;
}) {
  const t = useTranslations("Team");
  const router = useRouter();
  const searchParams = useSearchParams();
  const {
    data: organizations,
    isPending,
    error: organizationsError,
    refetch: refetchOrganizations,
  } = authClient.useListOrganizations();
  const [name, setName] = useState("");
  const [creating, setCreating] = useState(false);
  const [switchingId, setSwitchingId] = useState<string | null>(null);
  const [createdOrganizationId, setCreatedOrganizationId] = useState<string | null>(null);
  const [createFailure, setCreateFailure] = useState<AuthUiFailure | null>(null);
  const [activationFailure, setActivationFailure] = useState<AuthUiFailure | null>(null);
  const [switchFailure, setSwitchFailure] = useState<AuthUiFailure | null>(null);
  const [failedSwitchId, setFailedSwitchId] = useState<string | null>(null);
  const organizationsFailure = organizationsError
    ? classifyAuthUiFailure(organizationsError)
    : null;

  // The only switch for the create view is the URL (?create=1) plus the
  // "zero organizations" fallback; view changes always go through the
  // router — no shadow local state.
  const hasOrganizations = !!organizations?.length;
  const showCreate = forceCreate || !hasOrganizations;

  const teamPath = (create: boolean) => {
    const params = new URLSearchParams(searchParams);
    if (create) params.set("create", "1");
    else params.delete("create");
    const qs = params.toString();
    return qs ? `/dashboard/team?${qs}` : "/dashboard/team";
  };

  const activateOrganization = async (organizationId: string) => {
    setCreating(true);
    setActivationFailure(null);
    try {
      const { error } = await authClient.organization.setActive({
        organizationId,
      });
      if (error) {
        setActivationFailure(classifyAuthUiFailure(error));
        toast.error(t("page.onboarding.activationFailed"));
        return;
      }

      // Converge the URL (strip ?create, keep ?plan) + server re-render: once
      // the workspace becomes the new team, page.tsx switches to TeamDashboard
      // which relays the checkout.
      router.replace(teamPath(false));
      router.refresh();
    } catch (error) {
      setActivationFailure(classifyAuthUiFailure(error));
      toast.error(t("page.onboarding.activationFailed"));
    } finally {
      setCreating(false);
    }
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (creating) return;
    if (createdOrganizationId) {
      await activateOrganization(createdOrganizationId);
      return;
    }

    const trimmed = name.trim();
    if (!trimmed) return;
    setCreating(true);
    setCreateFailure(null);
    setActivationFailure(null);
    try {
      const { data, error } = await authClient.organization.create({
        name: trimmed,
        slug: slugifyTeamName(trimmed),
      });
      if (error || !data) {
        const failure = classifyAuthUiFailure(error);
        setCreateFailure(failure);
        toast.error(t("page.onboarding.createFailed"));
        return;
      }
      const organizationId = data.id;
      setCreatedOrganizationId(organizationId);
      await activateOrganization(organizationId);
    } catch (error) {
      setCreateFailure(classifyAuthUiFailure(error));
      toast.error(t("page.onboarding.createFailed"));
    } finally {
      setCreating(false);
    }
  };

  const handleSelect = async (organizationId: string) => {
    if (switchingId) return;
    setSwitchingId(organizationId);
    setSwitchFailure(null);
    setFailedSwitchId(null);
    try {
      const { error } = await authClient.organization.setActive({
        organizationId,
      });
      if (error) {
        setSwitchFailure(classifyAuthUiFailure(error));
        setFailedSwitchId(organizationId);
        toast.error(t("page.onboarding.switchFailed"));
        return;
      }
      router.refresh();
    } catch (error) {
      setSwitchFailure(classifyAuthUiFailure(error));
      setFailedSwitchId(organizationId);
      toast.error(t("page.onboarding.switchFailed"));
    } finally {
      setSwitchingId(null);
    }
  };

  if (isPending) {
    return (
      <div className="mx-auto w-full max-w-lg pt-8" role="status" aria-live="polite">
        <Skeleton className="h-56 w-full rounded-xl" />
        <span className="sr-only">{t("page.onboarding.loading")}</span>
      </div>
    );
  }

  if (organizationsFailure) {
    const sessionExpired = organizationsFailure.kind === "session_expired";
    const forbidden = organizationsFailure.kind === "forbidden";
    return (
      <div className="mx-auto w-full max-w-lg pt-8">
        <Card>
          <CardHeader>
            <CardTitle>
              {sessionExpired
                ? t("page.onboarding.sessionExpired")
                : forbidden
                  ? t("page.onboarding.forbidden")
                  : t("page.onboarding.loadFailed")}
            </CardTitle>
            <CardDescription>
              {sessionExpired
                ? t("page.onboarding.sessionExpiredHint")
                : t("page.onboarding.loadFailedHint")}
            </CardDescription>
          </CardHeader>
          <CardContent>
            <div role="alert" aria-live="assertive" className="sr-only">
              {t("page.onboarding.loadFailed")}
            </div>
            <Button
              type="button"
              onClick={
                sessionExpired ? () => router.push("/login") : () => void refetchOrganizations()
              }
            >
              {sessionExpired ? t("page.onboarding.signInAgain") : t("page.retry")}
            </Button>
          </CardContent>
        </Card>
      </div>
    );
  }

  // Create a team (the first one, or another)
  if (showCreate) {
    return (
      <div className="mx-auto w-full max-w-lg pt-8">
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Users className="text-primary size-5" />
              {t("page.onboarding.createTitle")}
            </CardTitle>
            <CardDescription>{t("page.onboarding.createDescription")}</CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            <form onSubmit={handleCreate} className="flex flex-col gap-2 sm:flex-row sm:items-end">
              <div className="grid min-w-0 flex-1 gap-1.5">
                <label htmlFor="team-name" className="text-sm font-medium">
                  {t("page.onboarding.nameLabel")}
                </label>
                <Input
                  id="team-name"
                  name="team-name"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder={t("page.onboarding.namePlaceholder")}
                  maxLength={64}
                  disabled={creating || !!createdOrganizationId}
                  required
                  aria-invalid={!!createFailure}
                  aria-describedby={createFailure ? "team-create-error" : undefined}
                />
              </div>
              <Button type="submit" disabled={creating || !name.trim()}>
                {creating ? (
                  <>
                    <Loader2 className="size-4 animate-spin" />
                    {t("page.onboarding.creating")}
                  </>
                ) : createdOrganizationId ? (
                  t("page.onboarding.retryActivation")
                ) : (
                  t("page.onboarding.createButton")
                )}
              </Button>
            </form>
            {createFailure && (
              <div
                id="team-create-error"
                role="alert"
                aria-live="assertive"
                className="rounded-md border p-3 text-sm"
              >
                <p className="font-medium">
                  {createFailure.kind === "session_expired"
                    ? t("page.onboarding.sessionExpired")
                    : createFailure.kind === "forbidden"
                      ? t("page.onboarding.forbidden")
                      : t("page.onboarding.createFailed")}
                </p>
                <p className="text-muted-foreground mt-1">
                  {createFailure.kind === "session_expired"
                    ? t("page.onboarding.sessionExpiredHint")
                    : t("page.onboarding.retryHint")}
                </p>
                {createFailure.kind === "session_expired" && (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="mt-3"
                    onClick={() => router.push("/login")}
                  >
                    {t("page.onboarding.signInAgain")}
                  </Button>
                )}
              </div>
            )}
            {activationFailure && (
              <div role="alert" aria-live="assertive" className="rounded-md border p-3 text-sm">
                <p className="font-medium">
                  {activationFailure.kind === "session_expired"
                    ? t("page.onboarding.sessionExpired")
                    : t("page.onboarding.activationFailed")}
                </p>
                <p className="text-muted-foreground mt-1">
                  {activationFailure.kind === "session_expired"
                    ? t("page.onboarding.sessionExpiredHint")
                    : t("page.onboarding.activationFailedHint")}
                </p>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="mt-3"
                  onClick={
                    activationFailure.kind === "session_expired"
                      ? () => router.push("/login")
                      : () => void activateOrganization(createdOrganizationId!)
                  }
                >
                  {activationFailure.kind === "session_expired"
                    ? t("page.onboarding.signInAgain")
                    : t("page.onboarding.retryActivation")}
                </Button>
              </div>
            )}
            {hasOrganizations && (
              <Button
                variant="ghost"
                size="sm"
                className="text-muted-foreground"
                disabled={creating}
                onClick={() => router.push(teamPath(false))}
              >
                <ArrowLeft className="size-4" />
                {t("page.onboarding.back")}
              </Button>
            )}
          </CardContent>
        </Card>
      </div>
    );
  }

  // Orgs exist but the active workspace is personal → pick a team to manage,
  // or create another one.
  return (
    <div className="mx-auto w-full max-w-lg pt-8">
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Users className="text-primary size-5" />
            {t("page.onboarding.chooseTitle")}
          </CardTitle>
          <CardDescription>{t("page.onboarding.chooseDescription")}</CardDescription>
        </CardHeader>
        <CardContent className="space-y-2">
          {switchFailure && (
            <div role="alert" aria-live="assertive" className="rounded-md border p-3 text-sm">
              <p className="font-medium">
                {switchFailure.kind === "session_expired"
                  ? t("page.onboarding.sessionExpired")
                  : switchFailure.kind === "forbidden"
                    ? t("page.onboarding.forbidden")
                    : t("page.onboarding.switchFailed")}
              </p>
              <p className="text-muted-foreground mt-1">{t("page.onboarding.retryHint")}</p>
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="mt-3"
                onClick={
                  switchFailure.kind === "session_expired"
                    ? () => router.push("/login")
                    : failedSwitchId
                      ? () => void handleSelect(failedSwitchId)
                      : undefined
                }
              >
                {switchFailure.kind === "session_expired"
                  ? t("page.onboarding.signInAgain")
                  : t("page.retry")}
              </Button>
            </div>
          )}
          {(organizations ?? []).map((org) => (
            <button
              key={org.id}
              type="button"
              disabled={switchingId !== null}
              onClick={() => handleSelect(org.id)}
              className="hover:bg-accent flex w-full items-center justify-between rounded-lg border px-4 py-3 text-left transition-colors disabled:opacity-60"
            >
              <span className="font-medium">{org.name}</span>
              {switchingId === org.id ? (
                <Loader2 className="text-muted-foreground size-4 animate-spin" />
              ) : (
                <ArrowRight className="text-muted-foreground size-4" />
              )}
            </button>
          ))}
          <Button
            variant="outline"
            className="w-full"
            disabled={switchingId !== null}
            onClick={() => router.push(teamPath(true))}
          >
            <Plus className="size-4" />
            {t("page.onboarding.createAnother")}
          </Button>
        </CardContent>
      </Card>
    </div>
  );
}
