/**
 * [INPUT]: Depends on @/lib/auth's auth.api.getInvitation and @/lib/auth/server's
 *          getSession, @/lib/metadata's constructMetadata,
 *          ./AcceptInvitationCard
 * [OUTPUT]: Exports the AcceptInvitationPage server component and generateMetadata
 * [POS]: The landing page for team invitation mail — the server only reads the
 *        invitation details; accept/decline are client button actions (a GET
 *        prefetched by a mail scanner must never cause side effects); signed-out
 *        users round-trip through /login?next=
 * [PROTOCOL]: Update this header on changes, then check CLAUDE.md
 */

import { Locale } from "@/i18n/routing";
import { auth } from "@/lib/auth";
import { getSession } from "@/lib/auth/server";
import { classifyAuthUiFailure } from "@/lib/auth/ui-recovery";
import { constructMetadata } from "@/lib/metadata";
import { Metadata } from "next";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { AcceptInvitationCard } from "./AcceptInvitationCard";

type Params = Promise<{ locale: string; id: string }>;

export async function generateMetadata({ params }: { params: Params }): Promise<Metadata> {
  const { locale, id } = await params;
  const t = await getTranslations({ locale, namespace: "Team" });
  return constructMetadata({
    title: t("invite.metaTitle"),
    description: t("invite.metaDescription"),
    locale: locale as Locale,
    path: `/accept-invitation/${id}`,
    noIndex: true,
  });
}

export default async function AcceptInvitationPage({ params }: { params: Params }) {
  const { id } = await params;

  const session = await getSession();
  if (!session?.user) {
    redirect(`/login?next=/accept-invitation/${id}`);
  }

  // getInvitation validates that the session email matches the invited email,
  // the status is pending and it has not expired. Keep the status-based
  // classes separate so a session failure and a transient lookup failure are
  // not presented as a permanently invalid invitation.
  let invitation: {
    organizationName: string;
    inviterEmail: string;
    status: string;
  } | null = null;
  let loadFailure: "invalid" | "wrongAccount" | "sessionExpired" | "transient" | null = null;
  try {
    const result = await auth.api.getInvitation({
      query: { id },
      headers: await headers(),
    });
    invitation = {
      organizationName: result.organizationName,
      inviterEmail: result.inviterEmail,
      status: result.status,
    };
  } catch (error) {
    const failure = classifyAuthUiFailure(error);
    if (failure.kind === "session_expired") {
      loadFailure = "sessionExpired";
    } else if (failure.kind === "forbidden") {
      loadFailure = "wrongAccount";
    } else if (
      failure.kind === "transient" ||
      failure.kind === "rate_limited" ||
      failure.kind === "unknown"
    ) {
      loadFailure = "transient";
    } else {
      loadFailure = "invalid";
    }
  }

  return (
    <div className="container flex min-h-[60vh] items-center justify-center py-16">
      <AcceptInvitationCard
        invitationId={id}
        organizationName={invitation?.organizationName ?? null}
        inviterEmail={invitation?.inviterEmail ?? null}
        pending={invitation?.status === "pending"}
        loadFailure={loadFailure}
      />
    </div>
  );
}
