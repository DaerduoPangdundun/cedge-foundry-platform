// @vitest-environment happy-dom
import { act, createElement, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createI18n } from "../../../i18n";
import { I18nProvider } from "../../../i18n/context";
import type { PlatformAuthAuditEvent, PlatformAuthSessionResponse } from "../../../shared/types";
import {
  ControlPanelAuditLog,
  auditEventTypeMatchesFilter,
  auditSummaryCount,
  buildAuditEventsCsv
} from "./AuditLogPanel";
import { auditSummaryMatchingCount } from "../shared/audit";

const apiGetMock = vi.fn();

vi.mock("../../../shared/api", () => ({
  apiGet: (...args: unknown[]) => apiGetMock(...args)
}));

vi.mock("@blueprintjs/core", async () => {
  const React = await vi.importActual<typeof import("react")>("react");
  return {
    Button: ({ children, icon: _icon, intent: _intent, loading, minimal: _minimal, ...props }: Record<string, unknown>) =>
      React.createElement("button", { ...props, disabled: Boolean(props.disabled || loading) }, children as ReactNode),
    Callout: ({ children, title }: { children?: ReactNode; title?: ReactNode }) =>
      React.createElement("section", null, title, children),
    Card: ({ children, interactive: _interactive, ...props }: Record<string, unknown>) =>
      React.createElement("div", props, children as ReactNode),
    FormGroup: ({ children, label }: { children?: ReactNode; label?: ReactNode }) =>
      React.createElement("label", null, label, children),
    HTMLSelect: ({ children, fill: _fill, ...props }: Record<string, unknown>) =>
      React.createElement("select", props, children as ReactNode),
    Icon: ({ icon }: { icon: string }) => React.createElement("span", null, icon),
    InputGroup: ({ leftIcon: _leftIcon, ...props }: Record<string, unknown>) => React.createElement("input", props),
    Intent: { DANGER: "danger", NONE: "none", PRIMARY: "primary", SUCCESS: "success", WARNING: "warning" },
    NonIdealState: ({ description, title }: { description?: ReactNode; title?: ReactNode }) =>
      React.createElement("section", null, title, description),
    Spinner: () => React.createElement("span", null, "loading"),
    Tag: ({ children }: { children?: ReactNode }) => React.createElement("span", null, children)
  };
});

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root | null = null;
let container: HTMLDivElement | null = null;

afterEach(() => {
  if (root && container) {
    act(() => root?.unmount());
    container.remove();
  }
  root = null;
  container = null;
  apiGetMock.mockReset();
});

describe("AuditLogPanel model", () => {
  it("classifies persisted identity event families without approval projections", () => {
    expect(auditEventTypeMatchesFilter("auth.service_account_api_key_revoked", "serviceAccount")).toBe(true);
    expect(auditEventTypeMatchesFilter("auth.password_reset", "auth")).toBe(true);
    expect(auditEventTypeMatchesFilter("auth.session_revoked", "session")).toBe(true);
    expect(auditEventTypeMatchesFilter("auth.identity_source_updated", "user")).toBe(true);
    expect(auditEventTypeMatchesFilter("control_panel.approval.approved", "all")).toBe(true);
    expect(auditEventTypeMatchesFilter("control_panel.approval.approved", "auth")).toBe(false);
  });

  it("derives exact filter counts from the complete event-type summary", () => {
    const summary = {
      total: 12,
      byEventType: {
        "auth.login": 5,
        "auth.password_reset": 2,
        "auth.service_account_created": 1,
        "auth.service_account_api_key_revoked": 1,
        "auth.session_revoked": 2,
        "auth.user_updated": 1
      }
    };
    expect(auditSummaryCount(summary, "all")).toBe(12);
    expect(auditSummaryCount(summary, "auth")).toBe(7);
    expect(auditSummaryCount(summary, "serviceAccount")).toBe(2);
    expect(auditSummaryCount(summary, "session")).toBe(7);
    expect(auditSummaryCount(summary, "user")).toBe(1);
    expect(auditSummaryMatchingCount(summary, (eventType) => eventType.includes("api_key"))).toBe(1);
  });

  it("keeps revoked API-key records in CSV audit exports", () => {
    const event: PlatformAuthAuditEvent = {
      eventId: "42",
      eventType: "auth.service_account_api_key_revoked",
      actorUserId: "user_admin",
      userId: "svc_user",
      payload: { apiKeyId: "key-one" },
      createdAt: "2026-07-11T00:00:00.000Z"
    };
    const csv = buildAuditEventsCsv([event]);
    expect(csv).toContain("auth.service_account_api_key_revoked");
    expect(csv).toContain("key-one");
  });

  it("renders exact totals independently from the bounded first page and exposes pagination", async () => {
    apiGetMock.mockResolvedValue({
      items: [auditEvent("event-2", "auth.login"), auditEvent("event-1", "auth.service_account_created")],
      summary: {
        total: 1_401,
        byEventType: { "auth.login": 1_200, "auth.service_account_created": 201 }
      },
      page: {
        limit: 50,
        nextCursor: { createdAt: "2026-07-11T00:00:00.000Z", eventId: "event-1" }
      }
    });

    await renderAuditLog();

    expect(apiGetMock).toHaveBeenCalledTimes(1);
    expect(apiGetMock).toHaveBeenCalledWith(
      "/api/auth/events?limit=50",
      expect.objectContaining({ signal: expect.anything() })
    );
    expect(container?.querySelector('[aria-label="Audit metrics"]')?.textContent).toContain("1401Total events");
    expect(container?.textContent).toContain("2 visible events");
    expect(buttonByText("Load more")).toBeDefined();
    expect(container?.textContent).not.toContain("approval");
  });
});

async function renderAuditLog() {
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  await act(async () => {
    root?.render(createElement(I18nProvider, {
      value: createI18n("en-US"),
      children: createElement(ControlPanelAuditLog, { authSession: adminSession() })
    }));
    await Promise.resolve();
    await new Promise((resolve) => window.setTimeout(resolve, 0));
  });
}

function buttonByText(text: string): HTMLButtonElement | undefined {
  return Array.from(container?.querySelectorAll<HTMLButtonElement>("button") ?? [])
    .find((button) => button.textContent === text);
}

function auditEvent(eventId: string, eventType: string): PlatformAuthAuditEvent {
  return {
    eventId,
    eventType,
    actorUserId: "admin",
    createdAt: "2026-07-11T00:00:00.000Z",
    payload: {}
  };
}

function adminSession(): PlatformAuthSessionResponse {
  return {
    ok: true,
    authenticated: true,
    auth: { authenticated: true, mode: "local", principal: { id: "admin", source: "internal" } },
    user: {
      userId: "admin",
      username: "admin",
      displayName: "Admin",
      email: "admin@example.com",
      status: "active",
      roles: [],
      groups: [],
      permissions: ["platform.admin"],
      createdAt: "2026-07-11T00:00:00.000Z",
      updatedAt: "2026-07-11T00:00:00.000Z"
    }
  } as unknown as PlatformAuthSessionResponse;
}
