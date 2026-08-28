// @vitest-environment happy-dom

import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { act } from "react";
import type { ButtonHTMLAttributes, HTMLAttributes, InputHTMLAttributes, ReactNode, SelectHTMLAttributes } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createI18n } from "../../i18n";
import { I18nProvider } from "../../i18n/context";
import type { PlatformAuthSessionResponse } from "../../shared/types";
import { FoundryAuthScreen } from "./FoundryAuthScreen";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const apiGetMock = vi.hoisted(() => vi.fn());
const apiPostMock = vi.hoisted(() => vi.fn());

vi.mock("../../shared/api", () => ({
  apiGet: apiGetMock,
  apiPost: apiPostMock
}));

vi.mock("@blueprintjs/core", async () => {
  function Button(props: ButtonHTMLAttributes<HTMLButtonElement> & {
    fill?: boolean;
    icon?: string;
    intent?: string;
    loading?: boolean;
    minimal?: boolean;
    small?: boolean;
  }) {
    const {
      fill: _fill,
      icon: _icon,
      intent: _intent,
      loading: _loading,
      minimal: _minimal,
      small: _small,
      ...buttonProps
    } = props;
    return <button {...buttonProps} />;
  }

  function Callout(props: HTMLAttributes<HTMLDivElement> & {
    icon?: string;
    intent?: string;
    title?: string;
  }) {
    const { icon: _icon, intent: _intent, title, children, ...divProps } = props;
    return <div {...divProps}>{title ? <strong>{title}</strong> : null}{children}</div>;
  }

  function FormGroup({ children, label, labelFor }: {
    children: ReactNode;
    label?: ReactNode;
    labelFor?: string;
  }) {
    return <label htmlFor={labelFor}>{label}{children}</label>;
  }

  function InputGroup(props: InputHTMLAttributes<HTMLInputElement> & {
    rightElement?: ReactNode;
  }) {
    const { rightElement: _rightElement, ...inputProps } = props;
    return <input {...inputProps} />;
  }

  function HTMLSelect(props: SelectHTMLAttributes<HTMLSelectElement> & {
    fill?: boolean;
  }) {
    const { fill: _fill, ...selectProps } = props;
    return <select {...selectProps} />;
  }

  function Spinner() {
    return <span>Loading</span>;
  }

  return { Button, Callout, FormGroup, HTMLSelect, InputGroup, Spinner };
});

const mountedRoots: Array<{ root: Root; container: HTMLDivElement }> = [];

beforeEach(() => {
  apiGetMock.mockReset();
  apiPostMock.mockReset();
});

afterEach(() => {
  for (const { root, container } of mountedRoots.splice(0)) {
    act(() => root.unmount());
    container.remove();
  }
});

describe("FoundryAuthScreen", () => {
  it("uses the configured product brand", () => {
    const container = renderAuthScreen(authSession({ bootstrapRequired: false }));
    const brandLink = container.querySelector<HTMLAnchorElement>(".auth-brand-link");
    const brandMark = container.querySelector<HTMLImageElement>(".auth-brand-mark.brand-mark--image");

    expect(brandLink?.getAttribute("aria-label")).toBe("CedgeCo. Foundry");
    expect(brandLink?.textContent).toContain("CedgeCo. Foundry");
    expect(brandLink?.textContent).not.toContain("Foundry Platform SG");
    expect(brandMark?.getAttribute("src")).toBe("/assets/branding/cedge/mark.svg");
  });

  it("shows only the one-time administrator initialization when bootstrap is required", () => {
    const container = renderAuthScreen(authSession({ bootstrapRequired: true }));

    expect(container.textContent).toContain("Register administrator account");
    expect(container.querySelector<HTMLInputElement>("#auth-username")?.value).toBe("admin");
    expect(container.textContent).not.toContain("Recovery question");
  });

  it("exposes account registration and security-question recovery", () => {
    const container = renderAuthScreen(authSession({ bootstrapRequired: false }));
    expect(container.textContent).toContain("Create account");
    expect(container.textContent).toContain("Forgot password?");
    act(() => {
      Array.from(container.querySelectorAll<HTMLButtonElement>('[role="tab"]'))
        .find((button) => button.textContent === "Create account")
        ?.click();
    });
    expect(container.textContent).toContain("Create your account.");
    expect(container.textContent).toContain("Recovery question");
    expect(container.textContent).not.toContain("consumer");
  });

  it("creates an account with the registration profile and recovery answer", async () => {
    const onAuthenticated = vi.fn();
    apiPostMock.mockResolvedValueOnce({ ok: true });
    apiGetMock.mockResolvedValueOnce(authSession({ bootstrapRequired: false }));
    const container = renderAuthScreen(authSession({ bootstrapRequired: false }), { onAuthenticated });

    act(() => {
      Array.from(container.querySelectorAll<HTMLButtonElement>('[role="tab"]'))
        .find((button) => button.textContent === "Create account")
        ?.click();
    });
    setInputValue(container.querySelector<HTMLInputElement>("#auth-username"), "new-account");
    setInputValue(container.querySelector<HTMLInputElement>("#auth-display-name"), "New Account");
    setInputValue(container.querySelector<HTMLInputElement>("#auth-email"), "new-account@example.com");
    setInputValue(container.querySelector<HTMLInputElement>("#auth-recovery-answer"), "Launch Project");
    setInputValue(container.querySelector<HTMLInputElement>("#auth-password"), "strong-password-2026");
    await submitAuthForm(container);

    expect(apiPostMock).toHaveBeenCalledWith("/api/auth/register", {
      username: "new-account",
      email: "new-account@example.com",
      displayName: "New Account",
      password: "strong-password-2026",
      passwordRecoveryQuestion: "first_project",
      passwordRecoveryAnswer: "Launch Project",
      locale: "en-US"
    });
    expect(onAuthenticated).toHaveBeenCalledOnce();
  });

  it("resets a password after answering the configured recovery question", async () => {
    apiPostMock
      .mockResolvedValueOnce({ ok: true, identifier: "existing-account", question: "first_project" })
      .mockResolvedValueOnce({ ok: true, revokedSessions: 2 });
    const container = renderAuthScreen(authSession({ bootstrapRequired: false }));

    act(() => {
      Array.from(container.querySelectorAll<HTMLButtonElement>("button"))
        .find((button) => button.textContent === "Forgot password?")
        ?.click();
    });
    setInputValue(container.querySelector<HTMLInputElement>("#auth-organization-id"), "org-acme");
    setInputValue(container.querySelector<HTMLInputElement>("#auth-space-id"), "space-shrimp-farm");
    setInputValue(container.querySelector<HTMLInputElement>("#auth-username"), "existing-account");
    await submitAuthForm(container);
    expect(apiPostMock).toHaveBeenNthCalledWith(1, "/api/auth/password-recovery/question", {
      organizationId: "org-acme",
      spaceId: "space-shrimp-farm",
      usernameOrEmail: "existing-account"
    });
    expect(container.textContent).toContain("What was your first project name?");

    setInputValue(container.querySelector<HTMLInputElement>("#auth-password-recovery-answer"), "Launch Project");
    setInputValue(container.querySelector<HTMLInputElement>("#auth-password"), "replacement-password-2026");
    await submitAuthForm(container);

    expect(apiPostMock).toHaveBeenNthCalledWith(2, "/api/auth/password-recovery/reset", {
      organizationId: "org-acme",
      spaceId: "space-shrimp-farm",
      usernameOrEmail: "existing-account",
      answer: "Launch Project",
      newPassword: "replacement-password-2026"
    });
    expect(container.textContent).toContain("Password reset. Sign in with your new password.");
  });

  it("discovers login options with an explicit browser tenant routing scope", async () => {
    apiPostMock.mockResolvedValueOnce({
      ok: true,
      identifier: "person@example.com",
      method: "local_password",
      passwordLoginEnabled: true,
      externalLoginEnabled: false,
      identitySource: {
        sourceId: "internal",
        realmId: "internal",
        displayName: "Internal",
        type: "internal",
        authenticationMode: "local_password"
      }
    });
    const container = renderAuthScreen(authSession({ bootstrapRequired: false }));
    setInputValue(container.querySelector<HTMLInputElement>("#auth-organization-id"), "org-acme");
    setInputValue(container.querySelector<HTMLInputElement>("#auth-space-id"), "space-shrimp-farm");
    setInputValue(container.querySelector<HTMLInputElement>("#auth-username"), "person@example.com");
    await submitAuthForm(container);

    expect(apiPostMock).toHaveBeenCalledWith("/api/auth/login-options", {
      organizationId: "org-acme",
      spaceId: "space-shrimp-farm",
      usernameOrEmail: "person@example.com"
    });
    expect(container.textContent).toContain("Enter password");
    const passwordForm = container.querySelector<HTMLFormElement>(".auth-form--foundry");
    const submit = passwordForm?.querySelector<HTMLButtonElement>(".auth-submit");
    expect(passwordForm?.lastElementChild).toBe(submit);
  });

  it("does not submit an account flow with an incomplete tenant scope", async () => {
    const container = renderAuthScreen(authSession({ bootstrapRequired: false }));
    setInputValue(container.querySelector<HTMLInputElement>("#auth-organization-id"), "");
    setInputValue(container.querySelector<HTMLInputElement>("#auth-username"), "person@example.com");

    await submitAuthForm(container);

    expect(apiPostMock).not.toHaveBeenCalled();
    expect(container.textContent).toContain("Enter both the organization ID and space ID.");
  });

  it("keeps bottom spacing below the final password-login action", () => {
    const authStyles = readFileSync(resolve(process.cwd(), "apps/foundry-web/src/styles/auth/foundry-auth-overrides.css"), "utf8");

    expect(authStyles).toContain('.auth-shell--foundry[data-auth-mode="signIn"] .auth-form--foundry > .auth-submit:last-child');
    expect(authStyles).toMatch(/\.auth-submit:last-child\s*\{[^}]*margin-bottom:\s*28px;/u);
  });

  it("uses the server password minimum for one-time administrator initialization", async () => {
    const onAuthenticated = vi.fn();
    apiPostMock.mockResolvedValueOnce({ ok: true });
    apiGetMock.mockResolvedValueOnce(authSession({ bootstrapRequired: false }));
    const container = renderAuthScreen(authSession({ bootstrapRequired: true }), { onAuthenticated });

    setInputValue(container.querySelector<HTMLInputElement>("#auth-password"), "lowercase-ok");
    await submitAuthForm(container);

    expect(apiPostMock).toHaveBeenCalledWith("/api/auth/bootstrap", {
      username: "admin",
      email: undefined,
      displayName: "Platform Administrator",
      password: "lowercase-ok"
    });
    expect(onAuthenticated).toHaveBeenCalledOnce();
  });

  it("shows the authenticator input after the password endpoint requests MFA", async () => {
    apiPostMock.mockResolvedValueOnce({
      ok: true,
      identifier: "person@example.com",
      method: "local_password",
      passwordLoginEnabled: true,
      externalLoginEnabled: false,
      identitySource: {
        sourceId: "internal",
        realmId: "internal",
        displayName: "Internal",
        type: "internal",
        authenticationMode: "local_password"
      }
    });
    const container = renderAuthScreen(authSession({ bootstrapRequired: false }));
    setInputValue(container.querySelector<HTMLInputElement>("#auth-username"), "person@example.com");
    await submitAuthForm(container);
    setInputValue(container.querySelector<HTMLInputElement>("#auth-password"), "valid-password");
    apiPostMock.mockRejectedValueOnce(new Error("multi-factor authentication code is required"));

    await submitAuthForm(container);

    expect(apiPostMock).toHaveBeenNthCalledWith(2, "/api/auth/login", {
      organizationId: "platform",
      spaceId: "platform-default",
      usernameOrEmail: "person@example.com",
      password: "valid-password"
    });
    expect(container.querySelector<HTMLInputElement>("#auth-totp-code")).toBeTruthy();
    expect(container.textContent).toContain("Enter the 6-digit code from your authenticator app.");
  });

  it("ignores stale login options after the operator changes tenant routing", async () => {
    let resolveOptions: ((value: unknown) => void) | undefined;
    apiPostMock.mockReturnValueOnce(new Promise((resolve) => {
      resolveOptions = resolve;
    }));
    const container = renderAuthScreen(authSession({ bootstrapRequired: false }));
    setInputValue(container.querySelector<HTMLInputElement>("#auth-username"), "first@example.com");
    const pendingSubmit = submitAuthForm(container);
    setInputValue(container.querySelector<HTMLInputElement>("#auth-space-id"), "space-other");

    await act(async () => {
      resolveOptions?.({
        ok: true,
        identifier: "first@example.com",
        method: "local_password",
        passwordLoginEnabled: true,
        externalLoginEnabled: false,
        identitySource: {
          sourceId: "internal",
          realmId: "internal",
          displayName: "Internal",
          type: "internal",
          authenticationMode: "local_password"
        }
      });
      await pendingSubmit;
    });

    expect(container.querySelector<HTMLInputElement>("#auth-username")?.value).toBe("first@example.com");
    expect(container.querySelector<HTMLInputElement>("#auth-space-id")?.value).toBe("space-other");
    expect(container.querySelector<HTMLInputElement>("#auth-password")).toBeNull();
  });
});

function renderAuthScreen(
  auth: PlatformAuthSessionResponse,
  overrides: { onAuthenticated?: (session: PlatformAuthSessionResponse) => void } = {}
): HTMLDivElement {
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  mountedRoots.push({ root, container });
  act(() => {
    root.render(
      <I18nProvider value={createI18n("en-US")}>
        <FoundryAuthScreen
          auth={auth}
          error={null}
          loading={false}
          onAuthenticated={overrides.onAuthenticated ?? (() => undefined)}
          onRetry={() => undefined}
        />
      </I18nProvider>
    );
  });
  return container;
}

function setInputValue(input: HTMLInputElement | null, value: string): void {
  if (!input) throw new Error("input not found");
  act(() => {
    const valueSetter = Object.getOwnPropertyDescriptor(input.constructor.prototype, "value")?.set;
    valueSetter?.call(input, value);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
}

async function submitAuthForm(container: HTMLDivElement): Promise<void> {
  const form = container.querySelector<HTMLFormElement>("form");
  if (!form) throw new Error("form not found");
  await act(async () => {
    form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
  });
}

function authSession({ bootstrapRequired }: { bootstrapRequired: boolean }): PlatformAuthSessionResponse {
  return {
    ok: true,
    authenticated: false,
    auth: {
      ok: true,
      kind: "platform_auth_status",
      generatedAt: "2026-06-28T00:00:00.000Z",
      enabled: true,
      requireLogin: true,
      bootstrapRequired,
      users: {
        total: bootstrapRequired ? 0 : 1,
        active: bootstrapRequired ? 0 : 1,
        disabled: 0
      },
      sessions: {
        active: 0
      },
      persistence: {
        backend: "postgres"
      },
      cookie: {
        name: "platform_identity",
        secure: false,
        sameSite: "Lax",
        httpOnly: true,
        maxAgeSeconds: 3600
      },
      apiKeys: {
        enabled: true,
        managed: true,
        active: 0,
        credentialSources: [],
        acceptedRequestHeaders: []
      },
      externalProviders: []
    }
  };
}
