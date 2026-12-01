"use client";

import { DynamicIcon } from "@/components/DynamicIcon";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import {
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
} from "@/components/ui/dropdown-menu";
import { Link as I18nLink, useRouter } from "@/i18n/routing";
import { authClient } from "@/lib/auth/auth-client";
import { isAdminUserRole } from "@/lib/auth/permissions";
import { classifyAuthUiFailure, type AuthUiFailure } from "@/lib/auth/ui-recovery";
import { user as userSchema } from "@/lib/db/schema";
import { ExternalLink, LogOutIcon } from "lucide-react";
import { useTranslations } from "next-intl";
import { useState } from "react";

type Menu = {
  name: string;
  href: string;
  target?: string;
  icon?: string;
};

type User = typeof userSchema.$inferSelect;

interface UserInfoProps {
  user: User;
  renderContainer?: (children: React.ReactNode) => React.ReactNode;
}

export function UserInfo({ renderContainer, user }: UserInfoProps) {
  const router = useRouter();

  const t = useTranslations("Login");
  const [signingOut, setSigningOut] = useState(false);
  const [checkingSession, setCheckingSession] = useState(false);
  const [signOutFailure, setSignOutFailure] = useState<AuthUiFailure | null>(null);

  const userMenus: Menu[] = t.raw("UserMenus");
  const adminMenus: Menu[] = t.raw("AdminMenus");

  if (!user) {
    return null;
  }

  const fallbackLetter = user.email[0].toUpperCase();

  const signOut = async () => {
    if (signingOut) return;
    setSigningOut(true);
    setSignOutFailure(null);
    try {
      const { error } = await authClient.signOut({
        fetchOptions: {
          onSuccess: () => {
            router.refresh();
          },
        },
      });
      if (error) {
        setSignOutFailure(classifyAuthUiFailure(error));
      }
    } catch (error) {
      setSignOutFailure(classifyAuthUiFailure(error));
    } finally {
      setSigningOut(false);
    }
  };

  const recheckSession = async () => {
    if (checkingSession) return;
    setCheckingSession(true);
    setSignOutFailure(null);
    try {
      const { data, error } = await authClient.getSession({
        query: { disableCookieCache: true },
      });
      if (error) {
        setSignOutFailure(classifyAuthUiFailure(error));
      } else if (!data?.session) {
        router.refresh();
      }
    } catch (error) {
      setSignOutFailure(classifyAuthUiFailure(error));
    } finally {
      setCheckingSession(false);
    }
  };

  const userInfoContent = (
    <>
      <div className="min-w-0">
        <div className="flex min-w-0 items-center gap-2 pb-2">
          <Avatar className="h-8 w-8 shrink-0">
            <AvatarImage src={user.image || undefined} />
            <AvatarFallback>{fallbackLetter}</AvatarFallback>
          </Avatar>
          <div className="flex min-w-0 flex-1 flex-col gap-1">
            <p className="text-sm leading-tight font-medium [overflow-wrap:anywhere] whitespace-normal">
              {user.name || "User"}
            </p>
            <p className="text-muted-foreground text-xs leading-tight [overflow-wrap:anywhere] whitespace-normal">
              {user.email}
            </p>
          </div>
        </div>
      </div>

      <DropdownMenuSeparator />

      {userMenus.map((menu) => (
        <DropdownMenuItem key={menu.name} asChild>
          <I18nLink
            href={menu.href}
            target={menu.target || undefined}
            rel={menu.target === "_blank" ? "noopener noreferrer" : undefined}
            className="flex cursor-pointer items-center gap-x-2"
          >
            {menu.icon ? (
              <DynamicIcon name={menu.icon} className="h-4 w-4" />
            ) : (
              <span>{menu.name.slice(0, 1)}</span>
            )}
            <span>{menu.name}</span>
            {menu.target && <ExternalLink className="h-4 w-4" />}
          </I18nLink>
        </DropdownMenuItem>
      ))}

      {isAdminUserRole(user.role) && (
        <>
          <DropdownMenuLabel className="text-muted-foreground text-xs font-semibold">
            Admin Menu
          </DropdownMenuLabel>
          {adminMenus.map((menu) => (
            <DropdownMenuItem key={menu.name} asChild>
              <I18nLink href={menu.href} className="flex cursor-pointer items-center gap-x-2">
                {menu.icon ? (
                  <DynamicIcon name={menu.icon} className="h-4 w-4" />
                ) : (
                  <span>{menu.name.slice(0, 1)}</span>
                )}
                <span>{menu.name}</span>
              </I18nLink>
            </DropdownMenuItem>
          ))}
        </>
      )}

      <DropdownMenuItem
        onSelect={(event) => {
          event.preventDefault();
          void signOut();
        }}
        disabled={signingOut}
        className="cursor-pointer text-red-600 dark:text-red-400"
      >
        <LogOutIcon /> {t("Button.signOut")}
      </DropdownMenuItem>
      {signOutFailure && (
        <div role="alert" aria-live="assertive" className="px-2 py-2 text-sm">
          <p className="font-medium">
            {signOutFailure.kind === "session_expired"
              ? t("Recovery.sessionExpiredTitle")
              : t("Recovery.signOutFailed")}
          </p>
          <p className="text-muted-foreground mt-1 text-xs">
            {signOutFailure.kind === "session_expired"
              ? t("Recovery.sessionExpiredDescription")
              : t("Recovery.retryDescription")}
          </p>
          {signOutFailure.kind === "session_expired" ? (
            <DropdownMenuItem
              onSelect={(event) => {
                event.preventDefault();
                router.push("/login");
              }}
              className="mt-1 cursor-pointer px-0"
            >
              {t("Recovery.signInAgain")}
            </DropdownMenuItem>
          ) : (
            <>
              <DropdownMenuItem
                onSelect={(event) => {
                  event.preventDefault();
                  void signOut();
                }}
                disabled={signingOut}
                className="mt-1 cursor-pointer px-0"
              >
                {t("Recovery.retry")}
              </DropdownMenuItem>
              <DropdownMenuItem
                onSelect={(event) => {
                  event.preventDefault();
                  void recheckSession();
                }}
                disabled={checkingSession}
                className="cursor-pointer px-0"
              >
                {t("Recovery.recheck")}
              </DropdownMenuItem>
            </>
          )}
        </div>
      )}
    </>
  );

  if (renderContainer) {
    return renderContainer(userInfoContent);
  }

  return userInfoContent;
}
