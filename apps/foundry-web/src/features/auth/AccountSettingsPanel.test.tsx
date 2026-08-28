// @vitest-environment happy-dom

import { act, createElement, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { PlatformAuthSessionResponse } from "../../shared/types";
import { AccountSettingsPanel } from "./AccountSettingsPanel";

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const apiMocks = vi.hoisted(() => ({
  apiDelete: vi.fn(),
  apiGet: vi.fn(),
  apiPost: vi.fn()
}));

vi.mock("../../shared/api", () => apiMocks);

vi.mock("../../i18n/context", () => ({
  useI18n: () => ({
    locale: "en-US",
    t: (key: string, values?: Record<string, unknown>) => values?.count === undefined
      ? key
      : `${key}:${String(values.count)}`
  })
}));

vi.mock("@blueprintjs/core", () => ({
  Alert: ({
    cancelButtonText,
    children,
    confirmButtonText,
    isOpen,
    loading,
    onCancel,
    onConfirm
  }: {
    cancelButtonText?: ReactNode;
    children?: ReactNode;
    confirmButtonText?: ReactNode;
    isOpen?: boolean;
    loading?: boolean;
    onCancel?: () => void;
    onConfirm?: () => void;
  }) => isOpen ? createElement("section", { role: "alertdialog" },
    children,
    createElement("button", { onClick: onCancel, type: "button" }, cancelButtonText),
    createElement("button", { disabled: loading, onClick: onConfirm, type: "button" }, confirmButtonText)
  ) : null,
  Button: ({
    "aria-label": ariaLabel,
    children,
    disabled,
    loading,
    onClick,
    text
  }: {
    "aria-label"?: string;
    children?: ReactNode;
    disabled?: boolean;
    loading?: boolean;
    onClick?: () => void;
    text?: ReactNode;
  }) => createElement("button", {
    "aria-label": ariaLabel,
    disabled: disabled || loading,
    onClick,
    type: "button"
  }, text ?? children),
  ButtonGroup: ({ children }: { children?: ReactNode }) => createElement("div", null, children),
  Callout: ({ children, title }: { children?: ReactNode; title?: ReactNode }) =>
    createElement("section", null, title, children),
  Card: ({ children }: { children?: ReactNode }) => createElement("section", null, children),
  Classes: { DIALOG_CLOSE_BUTTON: "dialog-close-button" },
  Dialog: ({ children, isOpen, title }: { children?: ReactNode; isOpen?: boolean; title?: ReactNode }) =>
    isOpen ? createElement("section", { "aria-label": String(title), role: "dialog" }, children) : null,
  DialogBody: ({ children }: { children?: ReactNode }) => createElement("div", null, children),
  FormGroup: ({ children, label }: { children?: ReactNode; label?: ReactNode }) =>
    createElement("label", null, label, children),
  HTMLTable: ({ children }: { children?: ReactNode }) => createElement("table", null, children),
  H2: ({ children }: { children?: ReactNode }) => createElement("h2", null, children),
  Icon: ({ icon }: { icon?: string }) => createElement("span", { "data-icon": icon }),
  InputGroup: ({
    disabled,
    onChange,
    placeholder,
    type,
    value
  }: {
    disabled?: boolean;
    onChange?: (event: { currentTarget: HTMLInputElement }) => void;
    placeholder?: string;
    type?: string;
    value?: string;
  }) => createElement("input", { disabled, onChange, placeholder, type, value }),
  Intent: { DANGER: "danger", WARNING: "warning" },
  Menu: ({ children }: { children?: ReactNode }) => createElement("nav", null, children),
  MenuDivider: ({ title }: { title?: ReactNode }) =>
    createElement("h3", { "data-menu-divider": String(title) }, title),
  MenuItem: ({
    labelElement,
    onClick,
    text
  }: {
    labelElement?: ReactNode;
    onClick?: () => void;
    text?: ReactNode;
  }) => createElement("button", {
    "data-external-entry": labelElement ? "true" : undefined,
    "data-menu-item": "true",
    onClick,
    type: "button"
  }, text),
  Spinner: () => createElement("span", { "data-spinner": "true" }),
  Tag: ({ children }: { children?: ReactNode }) => createElement("span", null, children),
  Tooltip: ({ children }: { children?: ReactNode }) => createElement("span", null, children)
}));

let root: Root | null = null;
let container: HTMLDivElement | null = null;

beforeEach(() => {
  apiMocks.apiGet.mockImplementation(async (path: string) => {
    if (path === "/api/auth/me/sessions?limit=25&status=all") return {
      items: [],
      summary: { active: 0, inactive: 0, total: 0 },
      page: { limit: 25, truncated: false }
    };
    throw new Error(`Unexpected GET ${path}`);
  });
});

afterEach(() => {
  if (root) act(() => root?.unmount());
  container?.remove();
  root = null;
  container = null;
  vi.clearAllMocks();
});

describe("AccountSettingsPanel", () => {
  it("keeps exactly three personal entries and exposes administration as external destinations", () => {
    renderPanel();

    expect(menuSectionEntries("account.settings.personalSettings").map((entry) => entry.textContent)).toEqual([
      "account.nav.profile",
      "account.nav.security",
      "account.nav.sessions"
    ]);

    const administrationEntries = menuSectionEntries("account.settings.platformAdministration");
    expect(administrationEntries.map((entry) => entry.textContent)).toEqual([
      "account.admin.usersAndPermissions",
      "account.admin.identityProviders",
      "account.admin.tenantSessions",
      "account.admin.machineIdentities",
      "account.nav.audit"
    ]);
    expect(administrationEntries.every((entry) => entry.dataset.externalEntry === "true")).toBe(true);
  });

  it("does not fetch administration resources when the account dialog opens", () => {
    renderPanel();

    expect(apiMocks.apiGet).not.toHaveBeenCalled();
    expect(apiMocks.apiPost).not.toHaveBeenCalled();
    expect(apiMocks.apiDelete).not.toHaveBeenCalled();

    const forbiddenAdministrationPaths = [
      "/api/auth/users",
      "/api/auth/groups",
      "/api/auth/identity-sources",
      "/api/auth/service-accounts",
      "/api/auth/authorization-model"
    ];
    expect(apiMocks.apiGet.mock.calls.map(([path]) => path)).not.toEqual(
      expect.arrayContaining(forbiddenAdministrationPaths)
    );
  });

  it("shows the strong-authentication requirement inside account settings", () => {
    renderPanel({ securityEnrollmentRequired: true });

    expect(container?.textContent).toContain("account.auth.strongAuthenticationRequired");
    expect(container?.textContent).toContain("account.auth.strongAuthenticationRequiredDescription");
  });

  it("resets the content scroll position when switching account views", () => {
    renderPanel();
    const main = container?.querySelector<HTMLElement>(".account-center-main");
    if (!main) throw new Error("Missing account settings content pane");
    main.scrollTop = 320;

    act(() => menuItem("account.nav.security").click());

    expect(main.scrollTop).toBe(0);
  });

  it("fetches only the current account sessions after opening the sessions view", async () => {
    renderPanel();

    await act(async () => {
      menuItem("account.nav.sessions").click();
    });
    await waitFor(() => expect(apiMocks.apiGet).toHaveBeenCalledTimes(1));

    expect(apiMocks.apiGet.mock.calls.map(([path]) => path)).toEqual(["/api/auth/me/sessions?limit=25&status=all"]);
    expect(apiMocks.apiPost).not.toHaveBeenCalled();
    expect(apiMocks.apiDelete).not.toHaveBeenCalled();
  });

  it("revokes a session through the current-account endpoint", async () => {
    const session = {
      sessionId: "session-other-device",
      userId: "user-admin",
      issuedAt: "2026-07-09T00:00:00.000Z",
      expiresAt: "2026-07-11T00:00:00.000Z",
      lastSeenAt: "2026-07-10T00:30:00.000Z",
      credentialSource: "cookie" as const,
      active: true,
      current: false
    };
    apiMocks.apiGet.mockResolvedValue({
      items: [session],
      summary: { active: 1, inactive: 0, total: 1 },
      page: { limit: 25, truncated: false }
    });
    apiMocks.apiDelete.mockResolvedValue({
      ok: true,
      session: { ...session, active: false, revokedAt: "2026-07-10T01:00:00.000Z" }
    });
    renderPanel();

    await act(async () => menuItem("account.nav.sessions").click());
    await waitFor(() => expect(apiMocks.apiGet).toHaveBeenCalledTimes(1));
    await act(async () => buttonWithText("account.sessions.revoke").click());
    await waitFor(() => expect(apiMocks.apiDelete).toHaveBeenCalledTimes(1));

    expect(apiMocks.apiDelete).toHaveBeenCalledWith("/api/auth/me/sessions/session-other-device");
  });

  it("revokes all other sessions through one self-scoped operation", async () => {
    apiMocks.apiGet.mockResolvedValue({
      items: [],
      summary: { active: 3, inactive: 2, total: 5 },
      page: { limit: 25, truncated: false }
    });
    apiMocks.apiPost.mockResolvedValue({ ok: true, revokedSessions: 2 });
    renderPanel();

    await act(async () => menuItem("account.nav.sessions").click());
    await waitFor(() => expect(apiMocks.apiGet).toHaveBeenCalledTimes(1));
    await act(async () => buttonWithText("account.sessions.revokeOthers").click());
    await act(async () => buttonWithText("account.sessions.revokeOthersConfirm").click());
    await waitFor(() => expect(apiMocks.apiPost).toHaveBeenCalledTimes(1));

    expect(apiMocks.apiPost).toHaveBeenCalledWith("/api/auth/me/sessions/revoke-others");
    expect(apiMocks.apiGet).toHaveBeenCalledTimes(2);
  });

  it("deletes a passkey through the personal credential endpoint", async () => {
    const session = adminSession();
    session.user!.mfa = {
      totpEnabled: false,
      passkeys: [{
        credentialId: "credential-laptop",
        label: "Work laptop",
        createdAt: "2026-07-10T00:00:00.000Z"
      }]
    };
    apiMocks.apiDelete.mockResolvedValue({
      ok: true,
      credentialId: "credential-laptop",
      mfa: { totpEnabled: false, passkeys: [] }
    });
    apiMocks.apiGet.mockResolvedValue({ ...session, user: { ...session.user, mfa: { totpEnabled: false, passkeys: [] } } });
    renderPanel({ session });

    await act(async () => menuItem("account.nav.security").click());
    const deleteButton = container?.querySelector<HTMLButtonElement>('[aria-label="account.passkeys.delete"]');
    if (!deleteButton) throw new Error("Missing passkey delete button");
    await act(async () => deleteButton.click());
    await act(async () => buttonWithText("account.passkeys.deleteConfirm").click());
    await waitFor(() => expect(apiMocks.apiDelete).toHaveBeenCalledTimes(1));

    expect(apiMocks.apiDelete).toHaveBeenCalledWith("/api/auth/webauthn/credentials/credential-laptop");
    expect(apiMocks.apiGet).toHaveBeenCalledWith("/api/auth/session");
  });

  it("routes machine identities and AIP credentials to their canonical control-panel targets", () => {
    const onClose = vi.fn();
    const onOpenAdministration = vi.fn();
    renderPanel({ onClose, onOpenAdministration });

    act(() => menuItem("account.admin.machineIdentities").click());
    act(() => menuItem("account.admin.aipModelCredentials").click());

    expect(onOpenAdministration.mock.calls).toEqual([
      ["serviceAccounts"],
      ["aipSettings"]
    ]);
    expect(onClose).toHaveBeenCalledTimes(2);
  });

  it("renders canonical localized grant labels instead of backend ids", () => {
    renderPanel();

    expect(container?.textContent).toContain("account.authorization.role.platformAdmin");
    expect(container?.textContent).toContain("account.authorization.permission.authUsersManage");
    expect(container?.textContent).toContain("account.authorization.category.platformSecurity");
    expect(container?.textContent).not.toContain("platform.admin");
    expect(container?.textContent).not.toContain("auth.users.manage");
  });
});

function renderPanel(overrides: {
  onClose?: () => void;
  onOpenAdministration?: (target: string) => void;
  securityEnrollmentRequired?: boolean;
  session?: PlatformAuthSessionResponse;
} = {}) {
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);

  act(() => {
    root?.render(createElement(AccountSettingsPanel, {
      open: true,
      session: overrides.session ?? adminSession(),
      onClose: overrides.onClose ?? vi.fn(),
      onLogout: vi.fn(),
      onOpenAdministration: overrides.onOpenAdministration ?? vi.fn(),
      onSessionRefresh: vi.fn(),
      securityEnrollmentRequired: overrides.securityEnrollmentRequired
    }));
  });
}

function menuSectionEntries(dividerTitle: string): HTMLButtonElement[] {
  const divider = container?.querySelector<HTMLElement>(`[data-menu-divider="${dividerTitle}"]`);
  if (!divider) throw new Error(`Missing menu divider ${dividerTitle}`);

  const entries: HTMLButtonElement[] = [];
  let sibling = divider.nextElementSibling;
  while (sibling && !sibling.hasAttribute("data-menu-divider")) {
    if (sibling instanceof HTMLButtonElement && sibling.dataset.menuItem === "true") entries.push(sibling);
    sibling = sibling.nextElementSibling;
  }
  return entries;
}

function menuItem(text: string): HTMLButtonElement {
  const entry = Array.from(container?.querySelectorAll<HTMLButtonElement>("[data-menu-item=true]") ?? [])
    .find((candidate) => candidate.textContent === text);
  if (!entry) throw new Error(`Missing menu item ${text}`);
  return entry;
}

function buttonWithText(text: string): HTMLButtonElement {
  const button = Array.from(container?.querySelectorAll<HTMLButtonElement>("button") ?? [])
    .find((candidate) => candidate.textContent === text);
  if (!button) throw new Error(`Missing button ${text}`);
  return button;
}

function adminSession(): PlatformAuthSessionResponse {
  return {
    ok: true,
    authenticated: true,
    user: {
      userId: "user-admin",
      username: "admin",
      displayName: "Platform Admin",
      email: "admin@example.com",
      status: "active",
      realmId: "internal",
      roles: ["platform-admin"],
      groups: ["administrators"],
      permissions: [],
      createdAt: "2026-07-01T00:00:00.000Z",
      updatedAt: "2026-07-10T00:00:00.000Z",
      mfa: {
        totpEnabled: false,
        passkeys: []
      }
    },
    principal: {
      id: "user-admin",
      displayName: "Platform Admin",
      roles: ["platform-admin"],
      groups: ["administrators"],
      permissions: ["platform.admin"],
      source: "verified_session"
    },
    access: {
      roles: [{
        id: "platform-admin",
        label: "Platform administrator",
        description: "Full platform administration role with all built-in permissions.",
        permissions: ["platform.admin", "auth.users.manage"],
        builtIn: true,
        assignable: true
      }],
      groups: [{ groupId: "administrators", name: "administrators", displayName: "Administrators" }],
      permissions: [
        {
          id: "platform.admin",
          label: "Full platform access",
          description: "Grants every platform permission.",
          category: "Platform security",
          grantsAll: true
        },
        {
          id: "auth.users.manage",
          label: "User and group administration",
          description: "Create users and manage groups.",
          category: "Platform security"
        }
      ]
    },
    session: {
      sessionId: "session-current",
      userId: "user-admin",
      issuedAt: "2026-07-10T00:00:00.000Z",
      expiresAt: "2026-07-11T00:00:00.000Z",
      lastSeenAt: "2026-07-10T01:00:00.000Z",
      credentialSource: "cookie"
    },
    auth: {
      ok: true,
      kind: "platform_auth_status",
      generatedAt: "2026-07-10T01:00:00.000Z",
      enabled: true,
      requireLogin: true,
      bootstrapRequired: false,
      users: { total: 1, active: 1, disabled: 0 },
      sessions: { active: 1 },
      persistence: { backend: "memory" },
      cookie: {
        name: "foundry_session",
        secure: false,
        sameSite: "Lax",
        httpOnly: true,
        maxAgeSeconds: 3600
      }
    }
  };
}

async function waitFor(assertion: () => void, attempts = 20): Promise<void> {
  let lastError: unknown;
  for (let attempt = 0; attempt < attempts; attempt += 1) {
    try {
      assertion();
      return;
    } catch (error) {
      lastError = error;
      await act(async () => Promise.resolve());
    }
  }
  throw lastError;
}
