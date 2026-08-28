// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from "vitest";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import type { PlatformAuthSessionResponse } from "../../../shared/types";
import { createI18n } from "../../../i18n";
import { I18nProvider } from "../../../i18n/context";
import { ControlPanelApprovals } from "./ApprovalsPanel";

const apiGetMock = vi.fn();
const apiPostMock = vi.fn();

vi.mock("../../../shared/api", () => ({
  apiGet: (...args: unknown[]) => apiGetMock(...args),
  apiPost: (...args: unknown[]) => apiPostMock(...args)
}));

vi.mock("@blueprintjs/core", async () => {
  const React = await vi.importActual<typeof import("react")>("react");
  const stripButtonProps = ({
    alignText: _alignText,
    children,
    fill: _fill,
    icon: _icon,
    intent: _intent,
    loading: _loading,
    minimal: _minimal,
    outlined: _outlined,
    small: _small,
    ...props
  }: Record<string, unknown>) => ({ children, props });
  return {
    Button: (buttonProps: Record<string, unknown>) => {
      const { children, props } = stripButtonProps(buttonProps);
      return React.createElement("button", props, children as React.ReactNode);
    },
    Callout: ({ children, title }: { children?: React.ReactNode; title?: React.ReactNode }) =>
      React.createElement("section", null, title, children),
    Card: ({ children, interactive: _interactive, ...props }: Record<string, unknown>) =>
      React.createElement("div", props, children as React.ReactNode),
    Collapse: ({ children, isOpen }: { children?: React.ReactNode; isOpen?: boolean }) =>
      isOpen ? React.createElement("div", null, children) : null,
    FormGroup: ({ children, label }: { children?: React.ReactNode; label?: React.ReactNode }) =>
      React.createElement("label", null, label, children),
    HTMLSelect: ({ children, fill: _fill, ...props }: Record<string, unknown>) =>
      React.createElement("select", props, children as React.ReactNode),
    Icon: ({ icon }: { icon: string }) => React.createElement("span", null, icon),
    InputGroup: ({ fill: _fill, ...props }: Record<string, unknown>) => React.createElement("input", props),
    Intent: {
      DANGER: "danger",
      NONE: "none",
      PRIMARY: "primary",
      SUCCESS: "success",
      WARNING: "warning"
    },
    Tag: ({ children }: { children?: React.ReactNode }) => React.createElement("span", null, children),
    TextArea: ({ fill: _fill, ...props }: Record<string, unknown>) => React.createElement("textarea", props)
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
  apiPostMock.mockReset();
});

describe("ControlPanelApprovals", () => {
  it("renders Workshop publish approval summaries with a draft link", async () => {
    apiGetMock.mockImplementation((path: string) => {
      if (path === "/api/control-panel/approvals?limit=50&status=pending") {
        return Promise.resolve({
          ok: true,
          kind: "control_panel_approvals",
          generatedAt: "2026-06-19T00:00:00.000Z",
          items: [{
            approvalId: "approval-workshop-one",
            kind: "control_panel_approval",
            moduleId: "workshop",
            title: "Publish Workshop app: Document search app",
            status: "pending",
            createdAt: "2026-06-19T00:00:00.000Z",
            updatedAt: "2026-06-19T00:00:00.000Z",
            requestedAt: "2026-06-19T00:00:00.000Z",
            requestedBy: "builder",
            summary: "Review publishing version 3 of Document search app.",
            payload: {
              producer: "workshop",
              action: "publish",
              draftId: "draft-one",
              title: "Document search app",
              projectId: "project-one",
              resourceId: "resource-one",
              resourceType: "runtime-workshop",
              draftVersion: 3,
              validation: {
                ok: true,
                errors: 0,
                warnings: 2
              }
            }
          }],
          summary: {
            total: 120,
            byStatus: { pending: 50, approved: 40, rejected: 30 }
          },
          page: {
            limit: 50,
            truncated: true,
            nextCursor: { createdAt: "2026-06-19T00:00:00.000Z", approvalId: "approval-workshop-one" }
          }
        });
      }
      if (path === "/api/control-panel/modules") {
        return Promise.resolve({
          ok: true,
          kind: "control_panel_modules",
          generatedAt: "2026-06-19T00:00:00.000Z",
          modules: [{
            moduleId: "workshop",
            title: "Workshop applications",
            description: "Workshop release approvals.",
            category: "governance",
            icon: "application",
            route: "/control-panel/workshop",
            capabilityIds: ["core.control-panel"],
            tags: ["Workshop"],
            status: "ready",
            order: 550
          }]
        });
      }
      throw new Error(`Unexpected API request: ${path}`);
    });

    await renderApprovals();

    expect(container?.textContent).toContain("Workshop publish review");
    expect(container?.textContent).toContain("Document search app");
    expect(container?.textContent).toContain("project-one");
    expect(container?.textContent).toContain("v3");
    expect(container?.textContent).toContain("0 / 2");
    expect(container?.textContent).toContain("Validation passed");
    expect(container?.textContent).toContain("50Pending");
    expect(container?.textContent).toContain("120Total requests");
    expect(container?.textContent).toContain("Load more");
    const draftLink = container?.querySelector<HTMLAnchorElement>('a[href*="workshopAppId=draft-one"]');
    expect(draftLink?.textContent).toContain("Open draft");
    expect(draftLink?.href).toContain("projectId=project-one");
    expect(draftLink?.href).toContain("resourceId=resource-one");
  });

  it("blocks self-approval while allowing the requester to reject their own request", async () => {
    apiGetMock.mockImplementation((path: string) => {
      if (path === "/api/control-panel/approvals?limit=50&status=pending") {
        return Promise.resolve({
          ok: true,
          kind: "control_panel_approvals",
          generatedAt: "2026-07-16T00:00:00.000Z",
          items: [{
            approvalId: "approval-self-review",
            kind: "control_panel_approval",
            moduleId: "actions",
            title: "Review governed action",
            status: "pending",
            createdAt: "2026-07-16T00:00:00.000Z",
            updatedAt: "2026-07-16T00:00:00.000Z",
            requestedAt: "2026-07-16T00:00:00.000Z",
            requestedBy: "ADMIN"
          }],
          summary: { total: 1, byStatus: { pending: 1, approved: 0, rejected: 0 } },
          page: { limit: 50, truncated: false }
        });
      }
      if (path === "/api/control-panel/modules") {
        return Promise.resolve({
          ok: true,
          kind: "control_panel_modules",
          generatedAt: "2026-07-16T00:00:00.000Z",
          modules: []
        });
      }
      throw new Error(`Unexpected API request: ${path}`);
    });

    await renderApprovals();

    expect(container?.textContent).toContain("A different account must approve this request");
    const approve = Array.from(container?.querySelectorAll("button") ?? [])
      .find((button) => button.textContent === "Approve");
    const reject = Array.from(container?.querySelectorAll("button") ?? [])
      .find((button) => button.textContent === "Reject");
    expect(approve?.disabled).toBe(true);
    expect(reject?.disabled).toBe(false);
  });

  it("routes training-label decisions through the resource-scoped Action endpoint", async () => {
    const governedApproval = {
      approvalId: "approval-label-one",
      kind: "control_panel_approval",
      moduleId: "actions",
      title: "Review PortCall readiness label",
      status: "pending",
      createdAt: "2026-07-22T10:00:00.000Z",
      updatedAt: "2026-07-22T10:00:00.000Z",
      requestedAt: "2026-07-22T10:00:00.000Z",
      requestedBy: "operator-one",
      payload: {
        kind: "action_training_label",
        projectId: "project-one",
        actionResourceId: "sg-maritime-actions",
        actionResourceType: "action-type",
        actionTypeId: "sg.maritime.request_port_call_readiness_assessment",
        actionTypeVersion: "1.6.0",
        sourceObjectDisplayName: "TENAGA BARU I",
        labelValue: "ready",
        labelContractVersion: "port_call_readiness_label@2.0.0",
        sourceObjectUpdatedAt: "2026-07-22T00:10:00.000Z",
        evidenceSnapshotDigest: "a".repeat(64),
        requiredApprovalRoles: ["maritime_approver"],
        requiredApprovalGroups: ["sg-maritime-approvers"]
      }
    } as const;
    apiGetMock.mockImplementation((path: string) => {
      if (path === "/api/control-panel/approvals?limit=50&status=pending") {
        return Promise.resolve({
          ok: true,
          kind: "control_panel_approvals",
          generatedAt: governedApproval.updatedAt,
          items: [governedApproval],
          summary: { total: 1, byStatus: { pending: 1, approved: 0, rejected: 0 } },
          page: { limit: 50, truncated: false }
        });
      }
      if (path === "/api/control-panel/modules") {
        return Promise.resolve({ ok: true, kind: "control_panel_modules", generatedAt: governedApproval.updatedAt, modules: [] });
      }
      throw new Error(`Unexpected API request: ${path}`);
    });
    apiPostMock.mockResolvedValue({
      ok: true,
      kind: "control_panel_approval",
      generatedAt: governedApproval.updatedAt,
      approval: { ...governedApproval, status: "approved" }
    });

    await renderApprovals();
    expect(container?.textContent).toContain("Governed training-label review");
    expect(container?.textContent).toContain("TENAGA BARU I");
    const approve = Array.from(container?.querySelectorAll("button") ?? [])
      .find((button) => button.textContent === "Approve");
    await act(async () => {
      approve?.click();
      await Promise.resolve();
      await new Promise((resolve) => window.setTimeout(resolve, 0));
    });

    expect(apiPostMock).toHaveBeenCalledWith(
      "/api/action-types/sg.maritime.request_port_call_readiness_assessment/training-label-approvals/approval-label-one/approve"
      + "?projectId=project-one&resourceId=sg-maritime-actions&resourceType=action-type",
      expect.objectContaining({ expectedStatus: "pending", expectedUpdatedAt: governedApproval.updatedAt })
    );
  });
});

async function renderApprovals() {
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  await act(async () => {
    root?.render(
      <I18nProvider value={createI18n("en-US")}>
        <ControlPanelApprovals authSession={adminSession()} />
      </I18nProvider>
    );
    await Promise.resolve();
    await new Promise((resolve) => window.setTimeout(resolve, 0));
  });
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
      createdAt: "2026-06-19T00:00:00.000Z",
      updatedAt: "2026-06-19T00:00:00.000Z"
    }
  } as unknown as PlatformAuthSessionResponse;
}
