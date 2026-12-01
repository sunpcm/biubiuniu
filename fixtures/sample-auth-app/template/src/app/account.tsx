"use client";

import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { createAuthClientInstance } from "@sunpcm/niu-auth/client";

const client = createAuthClientInstance({
  capabilities: { emailOTP: true, organization: true },
});

type Organization = { id: string; name: string };
type Workspace = { userId: string; organizationId: string | null };
type Phase = "loading" | "signed-out" | "signed-in";
type PendingAction = "otp" | "sign-in" | "refresh" | "logout" | "create" | "switch";
type RecoveryAction = "check-session" | "retry-sign-out";
type FieldName = "email" | "otp" | "organization";
type FieldErrors = Partial<Record<FieldName, string>>;

class ApiRequestError extends Error {
  constructor(readonly status: number) {
    super("Auth request failed");
    this.name = "ApiRequestError";
  }
}

function sdkErrorStatus(error: unknown): number {
  if (typeof error === "object" && error !== null && "status" in error) {
    const status = (error as { status?: unknown }).status;
    if (typeof status === "number" && Number.isInteger(status)) return status;
  }
  return 0;
}

function isConfirmedAccessFailure(status: number): boolean {
  return status === 401 || status === 403;
}

function assertSdkSuccess(result: { error: unknown }): void {
  if (result.error) throw new ApiRequestError(sdkErrorStatus(result.error));
}

function emailError(value: string): string | undefined {
  const email = value.trim();
  if (!email) return "请输入邮箱地址。";
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return "请输入有效的邮箱地址。";
  return undefined;
}

function otpError(value: string): string | undefined {
  if (!/^\d{6}$/.test(value)) return "请输入 6 位数字验证码。";
  return undefined;
}

function organizationError(value: string): string | undefined {
  const name = value.trim();
  if (name.length < 2) return "组织名称至少需要 2 个字符。";
  if (name.length > 48) return "组织名称不能超过 48 个字符。";
  return undefined;
}

function failureMessage(error: unknown, fallback: string): string {
  if (error instanceof ApiRequestError) {
    if (error.status === 401 || error.status === 403) return "当前操作没有权限或会话已失效。";
    if (error.status === 409) return "请求已处理，请刷新后确认当前状态。";
    if (error.status === 429) return "请求过于频繁，请稍后再试。";
    return fallback;
  }
  return "网络连接失败，请检查连接后重试。";
}

async function authPost(path: string, body: object): Promise<Response> {
  const response = await fetch(`/api/auth/${path}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
  if (!response.ok) throw new ApiRequestError(response.status);
  return response;
}

export function Account() {
  const [phase, setPhase] = useState<Phase>("loading");
  const [email, setEmail] = useState("");
  const [otp, setOtp] = useState("");
  const [organizationName, setOrganizationName] = useState("");
  const [userEmail, setUserEmail] = useState<string | null>(null);
  const [organizations, setOrganizations] = useState<Organization[]>([]);
  const [workspace, setWorkspace] = useState<Workspace | null>(null);
  const [notice, setNotice] = useState("使用邮箱验证码登录或注册。");
  const [globalError, setGlobalError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  const [pending, setPending] = useState<PendingAction | null>(null);
  const [recoveryAction, setRecoveryAction] = useState<RecoveryAction | null>(null);
  const pendingRef = useRef<PendingAction | null>(null);
  const refreshGeneration = useRef(0);

  const clearAccount = useCallback(() => {
    setUserEmail(null);
    setOrganizations([]);
    setWorkspace(null);
  }, []);

  const refreshSession = useCallback(async () => {
    const generation = ++refreshGeneration.current;
    setPhase("loading");
    setGlobalError(null);
    setRecoveryAction(null);
    clearAccount();
    try {
      const session = await client.getSession();
      assertSdkSuccess(session);
      if (generation !== refreshGeneration.current) return;
      if (!session.data?.user) {
        setPhase("signed-out");
        setNotice("当前没有登录会话。");
        return;
      }
      const [organizationResponse, workspaceResponse] = await Promise.all([
        fetch("/api/auth/organization/list"),
        fetch("/api/workspace"),
      ]);
      if (generation !== refreshGeneration.current) return;
      if (!organizationResponse.ok || !workspaceResponse.ok) {
        clearAccount();
        setPhase("signed-out");
        if (
          [organizationResponse.status, workspaceResponse.status].some(isConfirmedAccessFailure)
        ) {
          setGlobalError(null);
          setRecoveryAction(null);
          setNotice("会话或工作区状态已变化，请重新登录。");
        } else {
          setGlobalError("暂时无法确认工作区状态，请检查网络连接后重试。");
          setNotice("当前账号与组织信息已从界面清除，避免继续显示陈旧信息。");
          setRecoveryAction("check-session");
        }
        return;
      }
      const listed = (await organizationResponse.json()) as Organization[];
      const current = (await workspaceResponse.json()) as Workspace;
      if (generation !== refreshGeneration.current) return;
      setUserEmail(session.data.user.email);
      setOrganizations(Array.isArray(listed) ? listed : []);
      setWorkspace(current);
      setPhase("signed-in");
      setNotice("会话与工作区已刷新。");
    } catch (error) {
      if (generation !== refreshGeneration.current) return;
      clearAccount();
      setPhase("signed-out");
      if (error instanceof ApiRequestError && isConfirmedAccessFailure(error.status)) {
        setGlobalError(null);
        setNotice("当前会话已失效，请重新登录。");
        setRecoveryAction(null);
      } else {
        setGlobalError("暂时无法确认登录状态，请检查网络连接后重试。");
        setNotice("当前账号信息已从界面清除，避免继续显示陈旧信息。");
        setRecoveryAction("check-session");
      }
    }
  }, [clearAccount]);

  useEffect(() => {
    void refreshSession();
  }, [refreshSession]);

  async function run(
    action: PendingAction,
    work: () => Promise<void>,
    fallback: string,
  ): Promise<void> {
    if (pendingRef.current) return;
    pendingRef.current = action;
    setPending(action);
    setGlobalError(null);
    try {
      await work();
    } catch (error) {
      setGlobalError(failureMessage(error, fallback));
    } finally {
      pendingRef.current = null;
      setPending(null);
    }
  }

  function setFieldError(name: FieldName, message?: string) {
    setFieldErrors((current) => {
      const next = { ...current };
      if (message) next[name] = message;
      else delete next[name];
      return next;
    });
  }

  function sendOtp() {
    const invalidEmail = emailError(email);
    if (invalidEmail) {
      setFieldError("email", invalidEmail);
      setNotice("请先修正邮箱输入。");
      return;
    }
    setFieldError("email");
    void run(
      "otp",
      async () => {
        await authPost("email-otp/send-verification-otp", {
          email: email.trim(),
          type: "sign-in",
        });
        setNotice("验证码已发送。请查看本轮合成收件箱。");
      },
      "验证码发送失败，请重试。",
    );
  }

  function signIn(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const nextErrors: FieldErrors = {};
    const invalidEmail = emailError(email);
    const invalidOtp = otpError(otp);
    if (invalidEmail) nextErrors.email = invalidEmail;
    if (invalidOtp) nextErrors.otp = invalidOtp;
    setFieldErrors(nextErrors);
    if (invalidEmail || invalidOtp) {
      setNotice("请修正标记的输入项。");
      return;
    }
    void run(
      "sign-in",
      async () => {
        await authPost("sign-in/email-otp", { email: email.trim(), otp });
        setOtp("");
        await refreshSession();
      },
      "登录失败，请确认验证码后重试。",
    );
  }

  function createOrganization(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const invalidName = organizationError(organizationName);
    if (invalidName) {
      setFieldError("organization", invalidName);
      setNotice("请先修正组织名称。");
      return;
    }
    setFieldError("organization");
    void run(
      "create",
      async () => {
        await authPost("organization/create", {
          name: organizationName.trim(),
          slug: `sample-${crypto.randomUUID()}`,
        });
        setOrganizationName("");
        await refreshSession();
        setNotice("组织已创建。");
      },
      "组织创建失败，请重试。",
    );
  }

  function switchWorkspace(organizationId: string | null) {
    void run(
      "switch",
      async () => {
        await authPost("organization/set-active", { organizationId });
        await refreshSession();
        setNotice(organizationId ? "已切换到组织工作区。" : "已切换到个人工作区。");
      },
      "工作区切换失败，请重试。",
    );
  }

  function refresh() {
    void run("refresh", refreshSession, "状态刷新失败，请重试。");
  }

  function signOut() {
    refreshGeneration.current += 1;
    clearAccount();
    setPhase("signed-out");
    setRecoveryAction(null);
    setNotice("正在退出会话。");
    void run(
      "logout",
      async () => {
        let result: Awaited<ReturnType<typeof client.signOut>>;
        try {
          result = await client.signOut();
        } catch {
          setGlobalError("退出请求未完成，服务端退出尚未确认。");
          setNotice("当前账号信息已从界面清除。");
          setRecoveryAction("retry-sign-out");
          return;
        }
        if (result.error) {
          setGlobalError("退出请求未完成，服务端退出尚未确认。");
          setNotice("当前账号信息已从界面清除。");
          setRecoveryAction("retry-sign-out");
          return;
        }
        setOtp("");
        setNotice("已退出登录。");
      },
      "退出请求未完成，当前界面已清空。",
    );
  }

  function recover() {
    if (recoveryAction === "retry-sign-out") signOut();
    else if (recoveryAction === "check-session") refresh();
  }

  const busy = pending !== null || phase === "loading";
  const currentOrganization = organizations.find(
    (organization) => organization.id === workspace?.organizationId,
  );

  return (
    <main className="auth-shell" aria-busy={busy}>
      <header className="auth-header">
        <p className="eyebrow">Auth + 组织私有样板</p>
        <h1>账号与工作区</h1>
        <p className="lede">
          这个私有样板只展示邮箱 OTP、会话与五席组织。它不包含 Commerce、Nano、SSO 或生产邮件。
        </p>
      </header>

      <p id="account-status" className="status-line" role="status" aria-live="polite">
        {phase === "loading" ? "正在检查会话…" : notice}
      </p>
      {globalError ? (
        <div className="alert" role="alert">
          {globalError}
        </div>
      ) : null}

      {phase === "loading" ? (
        <section className="panel loading-panel" aria-labelledby="loading-title">
          <h2 id="loading-title">加载中</h2>
          <p>正在读取可信会话和工作区，请稍候。</p>
        </section>
      ) : null}

      {phase === "signed-out" ? (
        <section className="panel" aria-labelledby="login-title">
          {recoveryAction ? (
            <div className="actions recovery-actions" aria-label="会话恢复">
              <button className="secondary-button" type="button" onClick={recover} disabled={busy}>
                {pending === "refresh"
                  ? "正在重新检查…"
                  : pending === "logout"
                    ? "正在重试退出…"
                    : recoveryAction === "retry-sign-out"
                      ? "重试退出"
                      : "重新检查会话"}
              </button>
            </div>
          ) : null}
          <div className="section-heading">
            <div>
              <p className="step">第一步</p>
              <h2 id="login-title">邮箱验证码登录或注册</h2>
            </div>
            <span className="badge">首次登录即注册</span>
          </div>
          <form className="form-grid" onSubmit={signIn} noValidate>
            <div className="field">
              <label htmlFor="email">邮箱</label>
              <input
                id="email"
                name="email"
                type="email"
                inputMode="email"
                autoComplete="username"
                value={email}
                aria-invalid={Boolean(fieldErrors.email)}
                aria-describedby={fieldErrors.email ? "email-error" : "email-help"}
                onChange={(event) => {
                  setEmail(event.target.value);
                  setFieldError("email");
                }}
                disabled={busy}
              />
              <p id="email-help" className="help">
                验证码只通过本轮父子进程合成收件箱传递。
              </p>
              {fieldErrors.email ? (
                <p id="email-error" className="field-error" role="alert">
                  {fieldErrors.email}
                </p>
              ) : null}
            </div>
            <button className="secondary-button" type="button" onClick={sendOtp} disabled={busy}>
              {pending === "otp" ? "正在发送…" : "发送验证码"}
            </button>
            <div className="field">
              <label htmlFor="otp">验证码</label>
              <input
                id="otp"
                name="otp"
                type="text"
                inputMode="numeric"
                autoComplete="one-time-code"
                pattern="[0-9]{6}"
                value={otp}
                aria-invalid={Boolean(fieldErrors.otp)}
                aria-describedby={fieldErrors.otp ? "otp-error" : "otp-help"}
                onChange={(event) => {
                  setOtp(event.target.value);
                  setFieldError("otp");
                }}
                disabled={busy}
              />
              <p id="otp-help" className="help">
                输入本轮收件箱中的 6 位数字验证码。
              </p>
              {fieldErrors.otp ? (
                <p id="otp-error" className="field-error" role="alert">
                  {fieldErrors.otp}
                </p>
              ) : null}
            </div>
            <button className="primary-button" type="submit" disabled={busy}>
              {pending === "sign-in" ? "正在登录…" : "登录或创建账号"}
            </button>
          </form>
        </section>
      ) : null}

      {phase === "signed-in" ? (
        <div className="signed-in-grid">
          <section className="panel" aria-labelledby="session-title">
            <div className="section-heading">
              <div>
                <p className="step">当前会话</p>
                <h2 id="session-title">{userEmail}</h2>
              </div>
              <span className="badge">Auth profile</span>
            </div>
            <dl className="facts">
              <div>
                <dt>当前工作区</dt>
                <dd>
                  {currentOrganization?.name ?? (workspace?.organizationId ? "组织已失效" : "个人")}
                </dd>
              </div>
              <div>
                <dt>组织数量</dt>
                <dd>{organizations.length}</dd>
              </div>
              <div>
                <dt>席位合同</dt>
                <dd>固定 5 席</dd>
              </div>
            </dl>
            <div className="actions" aria-label="会话操作">
              <button className="secondary-button" type="button" onClick={refresh} disabled={busy}>
                {pending === "refresh" ? "正在刷新…" : "刷新会话与工作区"}
              </button>
              <button className="quiet-button" type="button" onClick={signOut} disabled={busy}>
                {pending === "logout" ? "正在退出…" : "退出登录"}
              </button>
            </div>
          </section>

          <section className="panel" aria-labelledby="workspace-title">
            <p className="step">工作区</p>
            <h2 id="workspace-title">个人与组织</h2>
            <button
              className="workspace-choice"
              type="button"
              aria-pressed={!workspace?.organizationId}
              onClick={() => switchWorkspace(null)}
              disabled={busy || !workspace?.organizationId}
            >
              <span>个人</span>
              <span className="workspace-meta">仅当前账号</span>
            </button>
            {organizations.length ? (
              <ul className="organization-list" aria-label="可用组织">
                {organizations.map((organization) => (
                  <li key={organization.id}>
                    <button
                      className="workspace-choice"
                      type="button"
                      aria-pressed={workspace?.organizationId === organization.id}
                      onClick={() => switchWorkspace(organization.id)}
                      disabled={busy || workspace?.organizationId === organization.id}
                    >
                      <span>{organization.name}</span>
                      <span className="workspace-meta">固定 5 席组织</span>
                    </button>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="empty-state">还没有组织。创建后可在个人与组织工作区之间切换。</p>
            )}
          </section>

          <section className="panel" aria-labelledby="create-title">
            <p className="step">组织设置</p>
            <h2 id="create-title">创建组织</h2>
            <form className="form-grid" onSubmit={createOrganization} noValidate>
              <div className="field">
                <label htmlFor="organization-name">组织名称</label>
                <input
                  id="organization-name"
                  name="organization-name"
                  value={organizationName}
                  aria-invalid={Boolean(fieldErrors.organization)}
                  aria-describedby={
                    fieldErrors.organization ? "organization-error" : "organization-help"
                  }
                  onChange={(event) => {
                    setOrganizationName(event.target.value);
                    setFieldError("organization");
                  }}
                  disabled={busy}
                />
                <p id="organization-help" className="help">
                  组织使用静态五席合同，不创建订阅或支付记录。
                </p>
                {fieldErrors.organization ? (
                  <p id="organization-error" className="field-error" role="alert">
                    {fieldErrors.organization}
                  </p>
                ) : null}
              </div>
              <button className="primary-button" type="submit" disabled={busy}>
                {pending === "create" ? "正在创建…" : "创建组织"}
              </button>
            </form>
          </section>
        </div>
      ) : null}
    </main>
  );
}
