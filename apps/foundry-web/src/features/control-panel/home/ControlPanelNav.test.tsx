// @vitest-environment happy-dom

import { act } from "react";
import { createRoot } from "react-dom/client";
import { describe, expect, it, vi } from "vitest";
import type { PlatformAuthSessionResponse } from "../../../shared/types";
import { ControlPanelNav } from "./ControlPanelNav";

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

vi.mock("@blueprintjs/core", async () => {
  const React = await vi.importActual<typeof import("react")>("react");
  return {
    Button: ({ children, className, onClick }: {
      children?: React.ReactNode;
      className?: string;
      onClick?: () => void;
    }) => React.createElement("button", { className, onClick, type: "button" }, children)
  };
});

vi.mock("../../../i18n/context", () => ({
  useI18n: () => ({ t: (key: string) => key })
}));

describe("ControlPanelNav", () => {
  it("shows Organization before Enrollment with AIP settings first", () => {
    const container = document.createElement("div");
    document.body.append(container);
    const root = createRoot(container);
    const noop = vi.fn();

    act(() => {
      root.render(
        <ControlPanelNav
          activeView="home"
          authSession={sessionWithPermissions(["platform.admin"])}
          favoriteViews={[]}
          onActionRegistry={noop}
          onAllSettings={noop}
          onApprovals={noop}
          onAuditLog={noop}
          onAipSettings={noop}
          onAuthentication={noop}
          onCodeWorkbook={noop}
          onContentSecurityPolicy={noop}
          onContactInformation={noop}
          onDataConnection={noop}
          onEmailSettings={noop}
          onFoundrySuite={noop}
          onGovernance={noop}
          onHome={noop}
          onLogicGovernance={noop}
          onLongTurnMemory={noop}
          onModelingObjective={noop}
          onNetworkEgress={noop}
          onObjectDatabases={noop}
          onOrganizationPermissions={noop}
          onPersistence={noop}
          onPlatformExperience={noop}
          onPluginRegistry={noop}
          onRemoteMarketplaceStores={noop}
          onFoundryProducts={noop}
          onConnectedHubs={noop}
          onResourceManagement={noop}
          onRuntimeCapabilities={noop}
          onSearch={noop}
          onSearchSetting={noop}
          onServiceAccounts={noop}
          onSessionManagement={noop}
          onSimulationPlanning={noop}
          onToolboxRegistry={noop}
          onUserActivityMetrics={noop}
        />
      );
    });

    const sections = Array.from(container.querySelectorAll(".control-panel-side-section"));
    expect(sections.map((section) => section.querySelector(":scope > span")?.textContent)).toEqual([
      "controlPanel.shell.favoriteSettings",
      "controlPanel.shell.organization",
      "controlPanel.shell.enrollment"
    ]);
    expect(Array.from(sections[1]?.querySelectorAll("button") ?? []).slice(0, 2).map((button) => button.textContent)).toEqual([
      "aipControl.title",
      "controlPanel.navigation.organizationPermissions"
    ]);

    act(() => root.unmount());
    container.remove();
  });

  it("hides unrelated administration surfaces from delegated managers", () => {
    const { container, root } = renderDelegatedNav(["auth.sessions.manage"], "sessionManagement");

    expect(container.textContent).toContain("controlPanel.sessions.title");
    expect(container.textContent).toContain("aipControl.title");
    expect(container.textContent).not.toContain("controlPanel.simulationPlanning.title");
    expect(container.textContent).not.toContain("controlPanel.navigation.organizationPermissions");
    expect(container.textContent).not.toContain("controlPanel.shell.allSettings");
    expect(container.textContent).not.toContain("common.search");

    act(() => root.unmount());
    container.remove();
  });
});

function renderDelegatedNav(permissions: string[], activeView: "sessionManagement") {
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  const noop = vi.fn();
  act(() => {
    root.render(
      <ControlPanelNav
        activeView={activeView}
        authSession={sessionWithPermissions(permissions)}
        favoriteViews={[]}
        onActionRegistry={noop}
        onAllSettings={noop}
        onApprovals={noop}
        onAuditLog={noop}
        onAipSettings={noop}
        onAuthentication={noop}
        onCodeWorkbook={noop}
        onContentSecurityPolicy={noop}
        onContactInformation={noop}
        onDataConnection={noop}
        onEmailSettings={noop}
        onFoundrySuite={noop}
        onGovernance={noop}
        onHome={noop}
        onLogicGovernance={noop}
        onLongTurnMemory={noop}
        onModelingObjective={noop}
        onNetworkEgress={noop}
        onObjectDatabases={noop}
        onOrganizationPermissions={noop}
        onPersistence={noop}
        onPlatformExperience={noop}
        onPluginRegistry={noop}
        onRemoteMarketplaceStores={noop}
        onFoundryProducts={noop}
        onConnectedHubs={noop}
        onResourceManagement={noop}
        onRuntimeCapabilities={noop}
        onSearch={noop}
        onSearchSetting={noop}
        onServiceAccounts={noop}
        onSessionManagement={noop}
        onSimulationPlanning={noop}
        onToolboxRegistry={noop}
        onUserActivityMetrics={noop}
      />
    );
  });
  return { container, root };
}

function sessionWithPermissions(permissions: string[]): PlatformAuthSessionResponse {
  return {
    authenticated: true,
    ok: true,
    user: { permissions }
  } as PlatformAuthSessionResponse;
}
