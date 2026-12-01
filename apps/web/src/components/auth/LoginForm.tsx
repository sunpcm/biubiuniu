/**
 * [INPUT]: Depends on @/lib/auth/auth-client for the Better Auth client,
 *          @/lib/url's sanitizeNextPath, @/lib/email's normalizeEmail,
 *          @marsidev/react-turnstile for the captcha, @/i18n/routing's
 *          DEFAULT_LOCALE, next-intl and next/navigation
 * [OUTPUT]: Exports the default LoginForm component (social providers + magic
 *           link + email OTP + Turnstile captcha)
 * [POS]: The login surface of components/auth, shared by the /login page and
 *        LoginDialog; the return hop is `callbackURL` prop > ?next=, both
 *        sanitized through sanitizeNextPath before reaching any channel.
 *        It does NOT touch signup attribution — the attribution cookie is
 *        written by proxy.ts via lib/tracking/capture, because hanging it on
 *        this form would miss One Tap and every other signup entry point
 * [PROTOCOL]: Update this header on changes, then check CLAUDE.md
 */

"use client";

import { GoogleIcon } from "@/components/icons";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { DEFAULT_LOCALE } from "@/i18n/routing";
import { authClient } from "@/lib/auth/auth-client";
import { normalizeEmail } from "@/lib/email";
import { sanitizeNextPath } from "@/lib/url";
import { Turnstile } from "@marsidev/react-turnstile";
import { Github, Link as LinkIcon, Loader2 } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { useSearchParams } from "next/navigation";
import React, { useEffect, useId, useRef, useState } from "react";
import { toast } from "sonner";

interface LoginFormProps {
  className?: string;
  /** Return hop supplied by the host (the dialog passes the current path); wins over ?next= */
  callbackURL?: string;
}

type LoginMode = "otp" | "magic-link";
type FormNotice = {
  title: string;
  description: string;
  field?: "email" | "otp";
};

export default function LoginForm({ className = "", callbackURL }: LoginFormProps) {
  const t = useTranslations("Login");
  const locale = useLocale();

  const [lastMethod, setLastMethod] = useState<string | null>(null);

  const [mode, setMode] = useState<LoginMode>("otp");
  const [email, setEmail] = useState("");
  const [isLoading, setIsLoading] = useState(false);
  const [isGoogleLoading, setIsGoogleLoading] = useState(false);
  const [isGithubLoading, setIsGithubLoading] = useState(false);
  const [captchaToken, setCaptchaToken] = useState<string>("");
  const [showTurnstile, setShowTurnstile] = useState(false);
  const turnstileRef = useRef<any>(null);
  const emailId = useId();
  const otpId = useId();
  const emailErrorId = useId();
  const otpErrorId = useId();
  const [formNotice, setFormNotice] = useState<FormNotice | null>(null);
  const [statusMessage, setStatusMessage] = useState("");

  // OTP specific state
  const [otpCode, setOtpCode] = useState("");
  const [isOtpLoading, setIsOtpLoading] = useState(false);
  const [countdown, setCountdown] = useState(0);

  const searchParams = useSearchParams();
  const next = searchParams.get("next");

  useEffect(() => {
    setLastMethod(authClient.getLastUsedLoginMethod());
  }, []);

  useEffect(() => {
    if (countdown > 0) {
      const timer = setTimeout(() => setCountdown(countdown - 1), 1000);
      return () => clearTimeout(timer);
    }
  }, [countdown]);

  const getCallbackUrl = () => {
    // Sanitized through sanitizeNextPath (open-redirect guard); with no hop to
    // return to, fall back to the current locale root
    const safeNext = sanitizeNextPath(callbackURL ?? next);
    const fallback = locale === DEFAULT_LOCALE ? "" : `/${locale}`;
    return new URL(safeNext ?? fallback, window.location.origin).toString();
  };

  const handleEmailLogin = async (e?: React.FormEvent) => {
    e?.preventDefault();
    setIsLoading(true);
    setFormNotice(null);
    setStatusMessage("");

    try {
      const { error } = await authClient.signIn.magicLink({
        email: normalizeEmail(email),
        // No name is passed — a new user's name stays empty and every display
        // site falls back to the email, matching the OTP signup path. A
        // hard-coded placeholder would leak into the whole team's member list.
        callbackURL: getCallbackUrl(),
        errorCallbackURL: "/redirect-error",
        fetchOptions: {
          headers: {
            "x-captcha-response": captchaToken || "",
          },
        },
      });

      if (error) {
        // Handle rate limit error
        if (error.status === 429) {
          setFormNotice({
            title: t("Toast.rateLimitTitle"),
            description: t("Toast.rateLimitDescription"),
            field: "email",
          });
          toast.error(t("Toast.rateLimitTitle"), {
            description: t("Toast.rateLimitDescription"),
          });
          return;
        }
        setFormNotice({
          title: t("Toast.Email.errorTitle"),
          description: t("Toast.Email.errorDescription"),
          field: "email",
        });
        toast.error(t("Toast.Email.errorTitle"), {
          description: t("Toast.Email.errorDescription"),
        });
        return;
      }

      setStatusMessage(t("Toast.Email.successDescription"));
      toast.success(t("Toast.Email.successTitle"), {
        description: t("Toast.Email.successDescription"),
      });
    } catch {
      setFormNotice({
        title: t("Toast.Email.errorTitle"),
        description: t("Toast.Email.errorDescription"),
        field: "email",
      });
      toast.error(t("Toast.Email.errorTitle"), {
        description: t("Toast.Email.errorDescription"),
      });
    } finally {
      setIsLoading(false);
    }
  };

  const handleSendOTP = async () => {
    setIsOtpLoading(true);
    setFormNotice(null);
    setStatusMessage("");

    try {
      const { error } = await authClient.emailOtp.sendVerificationOtp({
        email: normalizeEmail(email),
        type: "sign-in",
        fetchOptions:
          captchaToken && process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY
            ? {
                headers: {
                  "x-captcha-response": captchaToken,
                },
              }
            : undefined,
      });

      if (error) {
        // Handle rate limit error
        if (error.status === 429) {
          setFormNotice({
            title: t("Toast.rateLimitTitle"),
            description: t("Toast.rateLimitDescription"),
            field: "email",
          });
          toast.error(t("Toast.rateLimitTitle"), {
            description: t("Toast.rateLimitDescription"),
          });
          return;
        }
        setFormNotice({
          title: t("Toast.OTP.errorTitle"),
          description: t("Toast.OTP.sendErrorDescription"),
          field: "email",
        });
        toast.error(t("Toast.OTP.errorTitle"), {
          description: t("Toast.OTP.sendErrorDescription"),
        });
        return;
      }

      setStatusMessage(t("Toast.OTP.sendSuccessDescription"));
      toast.success(t("Toast.OTP.sendSuccessTitle"), {
        description: t("Toast.OTP.sendSuccessDescription"),
      });
      setCountdown(60);
    } catch {
      setFormNotice({
        title: t("Toast.OTP.errorTitle"),
        description: t("Toast.OTP.sendErrorDescription"),
        field: "email",
      });
      toast.error(t("Toast.OTP.errorTitle"), {
        description: t("Toast.OTP.sendErrorDescription"),
      });
    } finally {
      setIsOtpLoading(false);
    }
  };

  const handleVerifyOTP = async (e: React.FormEvent) => {
    e.preventDefault();
    if (otpCode.length !== 6) return;

    setIsOtpLoading(true);
    setFormNotice(null);
    setStatusMessage("");

    try {
      const { error } = await authClient.signIn.emailOtp({
        email: normalizeEmail(email),
        otp: otpCode,
        fetchOptions:
          captchaToken && process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY
            ? {
                headers: {
                  "x-captcha-response": captchaToken,
                },
              }
            : undefined,
      });

      if (error) {
        // Handle rate limit error
        if (error.status === 429) {
          setFormNotice({
            title: t("Toast.rateLimitTitle"),
            description: t("Toast.rateLimitDescription"),
            field: "otp",
          });
          toast.error(t("Toast.rateLimitTitle"), {
            description: t("Toast.rateLimitDescription"),
          });
          return;
        }
        setFormNotice({
          title: t("Toast.OTP.errorTitle"),
          description: t("Toast.OTP.verifyErrorDescription"),
          field: "otp",
        });
        toast.error(t("Toast.OTP.errorTitle"), {
          description: t("Toast.OTP.verifyErrorDescription"),
        });
        return;
      }

      toast.success(t("Toast.OTP.verifySuccessTitle"), {
        description: t("Toast.OTP.verifySuccessDescription"),
      });
      setStatusMessage(t("Toast.OTP.verifySuccessDescription"));

      window.location.assign(getCallbackUrl());
    } catch {
      setFormNotice({
        title: t("Toast.OTP.errorTitle"),
        description: t("Toast.OTP.verifyErrorDescription"),
        field: "otp",
      });
      toast.error(t("Toast.OTP.errorTitle"), {
        description: t("Toast.OTP.verifyErrorDescription"),
      });
    } finally {
      setIsOtpLoading(false);
    }
  };

  const signInSocial = async (provider: string) => {
    if (isGoogleLoading || isGithubLoading) return;
    setFormNotice(null);
    if (provider === "google") {
      setIsGoogleLoading(true);
    } else if (provider === "github") {
      setIsGithubLoading(true);
    }

    try {
      const { error } = await authClient.signIn.social({
        provider: provider,
        callbackURL: getCallbackUrl(),
        errorCallbackURL: `/redirect-error`,
      });
      if (error) {
        const messages =
          provider === "google"
            ? {
                title: t("Toast.Google.errorTitle"),
                description: t("Toast.Google.errorDescription"),
              }
            : {
                title: t("Toast.Github.errorTitle"),
                description: t("Toast.Github.errorDescription"),
              };
        setFormNotice(messages);
        toast.error(messages.title, { description: messages.description });
      }
    } catch {
      const messages =
        provider === "google"
          ? {
              title: t("Toast.Google.errorTitle"),
              description: t("Toast.Google.errorDescription"),
            }
          : {
              title: t("Toast.Github.errorTitle"),
              description: t("Toast.Github.errorDescription"),
            };
      setFormNotice(messages);
      toast.error(messages.title, { description: messages.description });
    } finally {
      setIsGoogleLoading(false);
      setIsGithubLoading(false);
    }
  };

  const toggleMode = () => {
    setMode(mode === "otp" ? "magic-link" : "otp");
    setOtpCode("");
    setFormNotice(null);
    setStatusMessage("");
  };

  return (
    <div className={`grid gap-6 ${className}`}>
      <p className="sr-only" role="status" aria-live="polite">
        {statusMessage}
      </p>
      <div className="grid gap-4">
        <Button
          type="button"
          variant="outline"
          onClick={() => signInSocial("google")}
          disabled={isGoogleLoading || isGithubLoading}
          className="relative"
        >
          {isGoogleLoading ? (
            <Loader2 className="h-4 w-4 animate-spin" />
          ) : (
            <GoogleIcon className="h-4 w-4" />
          )}
          {t("signInMethods.signInWithGoogle")}
          {lastMethod === "google" && (
            <Badge
              variant="secondary"
              className="pointer-events-none absolute right-2 px-1.5 py-0.5 text-[10px]"
            >
              {t("signInMethods.lastUsed")}
            </Badge>
          )}
        </Button>
        <Button
          type="button"
          variant="outline"
          onClick={() => signInSocial("github")}
          disabled={isGoogleLoading || isGithubLoading}
          className="relative"
        >
          {isGithubLoading ? (
            <Loader2 className="h-4 w-4 animate-spin" />
          ) : (
            <Github className="h-4 w-4" />
          )}
          {t("signInMethods.signInWithGithub")}
          {lastMethod === "github" && (
            <Badge
              variant="secondary"
              className="pointer-events-none absolute right-2 px-1.5 py-0.5 text-[10px]"
            >
              {t("signInMethods.lastUsed")}
            </Badge>
          )}
        </Button>
      </div>

      <div className="relative">
        <div className="absolute inset-0 flex items-center">
          <span className="w-full border-t" />
        </div>
        <div className="relative flex justify-center text-xs uppercase">
          <span className="bg-background text-muted-foreground px-2">{t("signInMethods.or")}</span>
        </div>
      </div>

      <form className="grid gap-2" onSubmit={mode === "otp" ? handleVerifyOTP : handleEmailLogin}>
        <div className="grid gap-1.5">
          <Label htmlFor={emailId}>{t("signInMethods.emailLabel")}</Label>
          <Input
            id={emailId}
            name="email"
            type="email"
            autoComplete="email"
            inputMode="email"
            autoCapitalize="none"
            spellCheck={false}
            placeholder="name@example.com"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            disabled={isLoading || isOtpLoading}
            onMouseEnter={() => setShowTurnstile(true)}
            onFocus={() => setShowTurnstile(true)}
            aria-invalid={formNotice?.field === "email"}
            aria-describedby={formNotice?.field === "email" ? emailErrorId : undefined}
          />
          {formNotice?.field === "email" && (
            <p
              id={emailErrorId}
              role="alert"
              aria-live="assertive"
              className="text-destructive text-sm"
            >
              {formNotice.description}
            </p>
          )}
        </div>

        {mode === "otp" && (
          <div className="grid gap-1.5">
            <Label htmlFor={otpId}>{t("signInMethods.otpMethod")}</Label>
            <div className="flex gap-2">
              <Input
                id={otpId}
                name="one-time-code"
                type="text"
                autoComplete="one-time-code"
                inputMode="numeric"
                pattern="[0-9]*"
                maxLength={6}
                placeholder="123456"
                value={otpCode}
                onChange={(e) => setOtpCode(e.target.value.replace(/\D/g, ""))}
                disabled={isLoading || isOtpLoading}
                className="flex-1"
                aria-invalid={formNotice?.field === "otp"}
                aria-describedby={formNotice?.field === "otp" ? otpErrorId : undefined}
              />
              <Button
                type="button"
                variant="outline"
                className="min-w-[120px]"
                onClick={handleSendOTP}
                disabled={
                  !email ||
                  isOtpLoading ||
                  countdown > 0 ||
                  (!!process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY && !captchaToken)
                }
              >
                {isOtpLoading ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : countdown > 0 ? (
                  `${countdown}s`
                ) : (
                  t("signInMethods.sendOTP")
                )}
              </Button>
            </div>
            {formNotice?.field === "otp" && (
              <p
                id={otpErrorId}
                role="alert"
                aria-live="assertive"
                className="text-destructive text-sm"
              >
                {formNotice.description}
              </p>
            )}
          </div>
        )}

        {process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY && showTurnstile && (
          <Turnstile
            ref={turnstileRef}
            siteKey={process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY}
            onSuccess={(token: string) => {
              setCaptchaToken(token);
            }}
            onError={() => {
              setCaptchaToken("");
              const notice = {
                title: t("Toast.Captcha.errorTitle"),
                description: t("Toast.Captcha.errorDescription"),
              };
              setFormNotice(notice);
              toast.error(notice.title, {
                description: notice.description,
              });
            }}
            onExpire={() => {
              setCaptchaToken("");
              // Auto-reset the widget to get a new token
              turnstileRef.current?.reset?.();
            }}
            options={{
              size: "flexible",
              theme: "auto",
              language: locale,
            }}
          />
        )}

        <Button
          type="submit"
          disabled={
            !email ||
            isLoading ||
            isOtpLoading ||
            (mode === "otp" && otpCode.length !== 6) ||
            (!!process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY && !captchaToken)
          }
          className="bg-primary/90 hover:bg-primary w-full"
        >
          {isLoading || isOtpLoading ? (
            <Loader2 className="h-4 w-4 animate-spin" />
          ) : mode === "otp" ? (
            t("Button.signIn")
          ) : (
            <>
              <LinkIcon className="h-4 w-4" />
              {t("signInMethods.magicLinkMethod")}
            </>
          )}
        </Button>

        <div className="text-center">
          <Button
            type="button"
            variant="link"
            className="text-muted-foreground hover:text-primary text-xs font-normal"
            onClick={toggleMode}
          >
            {mode === "otp"
              ? `Or ${t("signInMethods.magicLinkMethod")}`
              : `Or ${t("signInMethods.otpMethod")}`}
          </Button>
        </div>
      </form>
      {formNotice && !formNotice.field && (
        <div role="alert" aria-live="assertive" className="rounded-md border p-3 text-sm">
          <p className="font-medium">{formNotice.title}</p>
          <p className="text-muted-foreground mt-1">{formNotice.description}</p>
        </div>
      )}
    </div>
  );
}
