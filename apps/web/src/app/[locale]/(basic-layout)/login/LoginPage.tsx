"use client";

import LoginForm from "@/components/auth/LoginForm";
import { Button } from "@/components/ui/button";
import { useRouter } from "@/i18n/routing";
import { authClient } from "@/lib/auth/auth-client";
import { classifyAuthUiFailure } from "@/lib/auth/ui-recovery";
import { Loader2 } from "lucide-react";
import { useTranslations } from "next-intl";
import { Suspense, useEffect } from "react";

export default function LoginPage() {
  const router = useRouter();
  const { data: session, isPending, error: sessionError, refetch } = authClient.useSession();

  const t = useTranslations("Login");

  useEffect(() => {
    if (session?.user) {
      router.replace("/");
    }
  }, [router, session?.user]);

  const sessionFailure = sessionError ? classifyAuthUiFailure(sessionError) : null;

  if (isPending) {
    return (
      <div
        className="flex min-h-screen items-center justify-center"
        role="status"
        aria-live="polite"
      >
        <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
        <span className="sr-only">{t("Recovery.checkingSession")}</span>
      </div>
    );
  }

  if (session?.user) {
    return (
      <div
        className="flex min-h-screen items-center justify-center"
        role="status"
        aria-live="polite"
      >
        <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
        <span className="sr-only">{t("Recovery.redirecting")}</span>
      </div>
    );
  }

  // A 401 here is the normal signed-out state. Other session-query failures
  // must not be rendered as if the current session were known to be invalid.
  if (sessionFailure && sessionFailure.kind !== "session_expired") {
    return (
      <div className="flex min-h-screen items-center justify-center px-4">
        <div
          role="alert"
          aria-live="assertive"
          className="w-full max-w-sm rounded-xl border p-6 text-center"
        >
          <h1 className="text-lg font-semibold">{t("Recovery.sessionCheckFailedTitle")}</h1>
          <p className="text-muted-foreground mt-2 text-sm">
            {t("Recovery.sessionCheckFailedDescription")}
          </p>
          <Button type="button" variant="outline" className="mt-4" onClick={() => void refetch()}>
            {t("Recovery.recheck")}
          </Button>
        </div>
      </div>
    );
  }

  return (
    <div className="flex flex-1 items-center justify-center py-12">
      <div className="flex w-full max-w-sm flex-col space-y-6 px-4 sm:px-0">
        <div className="flex flex-col space-y-2 text-center">
          <h1 className="text-2xl font-semibold tracking-tight">{t("title")}</h1>
          <p className="text-muted-foreground text-sm">{t("description")}</p>
        </div>

        <Suspense fallback={<Loader2 className="h-4 w-4 animate-spin" />}>
          <LoginForm className="w-full" />
        </Suspense>
      </div>
    </div>
  );
}
