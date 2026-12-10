// @vitest-environment happy-dom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import { createI18n } from "../../../i18n";
import { I18nProvider } from "../../../i18n/context";
import type { PlatformAuthSessionResponse } from "../../../shared/types";
import { ControlPanelDataConnectionGovernance } from "./DataConnectionGovernancePanel";
import { ControlPanelNetworkEgress } from "./NetworkEgressPanel";

const authSession = { principal: { permissions: ["platform.admin"] } } as PlatformAuthSessionResponse;

vi.mock("../../../shared/api", () => ({
  apiGet: async (url: string) => url.startsWith("/api/control-panel/approvals") ? {
    summary: { total: 1, byStatus: { pending: 1 } },
    page: { nextCursor: null },
    items: [{
      approvalId: "demo-approval",
      status: "pending",
      payload: { networkSourceId: "demo-postgres", dataConnectionGovernanceRowId: "source-demo-postgres" }
    }]
  } : { items: [] },
  apiPost: vi.fn()
}));

vi.mock("../shared/projectDataConnection", () => ({
  loadProjectDataConnectionRegistry: async () => ({
    configuration: { mode: "project", validation: { ok: true, errors: [], warnings: [] } },
    governance: { audit: [] },
    summary: { sources: 2 },
    sources: [
      { id: "demo-postgres", name: "Example PostgreSQL", kind: "postgresql", runtime: "postgres_client", system: "PostgreSQL" },
      { id: "demo-http", name: "HTTP source", kind: "http", runtime: "external_http", system: "HTTP" }
    ].map((source) => ({
      ...source,
      status: "blocked",
      capabilities: [],
      agentIds: [],
      syncIds: [],
      webhookIds: [],
      health: { diagnostics: [] }
    })),
    syncs: [],
    agents: [],
    webhooks: [],
    gaps: []
  })
}));

it.each([
  { view: "Network egress", panel: <ControlPanelNetworkEgress authSession={authSession} projectId="demo" onOpenDataConnection={() => {}} /> },
  { view: "Data Connection", panel: <ControlPanelDataConnectionGovernance authSession={authSession} projectId="demo" onNavigate={() => {}} /> }
])("skips PostgreSQL manual approvals in $view while retaining other source approvals", async ({ panel }) => {
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  try {
    await act(async () => root.render(<I18nProvider value={createI18n("en-US")}>{panel}</I18nProvider>));

    const rows = [...container.querySelectorAll(".aip-control-network-source-card, .aip-control-data-row")];
    const postgres = rows.find((row) => row.textContent?.includes("Example PostgreSQL"));
    const http = rows.find((row) => row.textContent?.includes("HTTP source"));

    expect(postgres).toBeDefined();
    expect(postgres?.querySelector("button")).toBeNull();
    expect(http?.querySelector("button")?.textContent).toContain("Request approval");
  } finally {
    act(() => root.unmount());
    container.remove();
    vi.unstubAllGlobals();
  }
});
