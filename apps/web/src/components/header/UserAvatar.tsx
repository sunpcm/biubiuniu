"use client";

import LoginButton from "@/components/header/LoginButton";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { user as userSchema } from "@/lib/db/schema";
import { useTranslations } from "next-intl";
import { UserInfo } from "./UserInfo";

type User = typeof userSchema.$inferSelect;

export function UserAvatar({ user }: { user: User }) {
  const t = useTranslations("Login");

  if (!user) {
    return <LoginButton />;
  }

  const fallbackLetter = user.email[0].toUpperCase();

  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        className="ring-offset-background focus-visible:ring-ring rounded-full focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:outline-none"
        aria-label={t("Recovery.accountMenu", {
          name: user.name || user.email,
        })}
      >
        <Avatar className="h-8 w-8">
          <AvatarImage src={user.image || undefined} />
          <AvatarFallback>{fallbackLetter}</AvatarFallback>
        </Avatar>
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align="end"
        className="w-[min(20rem,calc(100vw-2rem))] max-w-[calc(100vw-2rem)]"
      >
        <UserInfo
          user={user}
          renderContainer={(children) => (
            <DropdownMenuLabel className="min-w-0 font-normal">
              <div className="flex min-w-0 flex-col space-y-1">{children}</div>
            </DropdownMenuLabel>
          )}
        />
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
