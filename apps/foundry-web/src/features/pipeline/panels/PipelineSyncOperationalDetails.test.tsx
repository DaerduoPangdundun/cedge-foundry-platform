// @vitest-environment happy-dom
import { createElement, type ReactNode } from "react";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, expect, it, vi } from "vitest";
import type { DataConnectionRegistryResponse } from "../../../shared/types";
import type { I18nApi } from "../../../i18n";
import type { PipelineNode } from "../core/pipelineTypes";
import { PipelineSyncOperationalDetails } from "./PipelineSyncOperationalDetails";

vi.mock("@blueprintjs/core", () => ({
  Button: ({ children, onClick }: { children?: ReactNode; onClick?: () => void }) => createElement("button", { onClick, type: "button" }, children),
  Icon: () => createElement("span"),
  Tag: ({ children }: { children?: ReactNode }) => createElement("span", null, children)
}));

let root: Root | null = null;
let container: HTMLDivElement | null = null;

afterEach(() => {
  if (root) act(() => root?.unmount());
  container?.remove();
  root = null;
  container = null;
});

it("surfaces connection, run, blockers, and the next Data Connection action for a sync", () => {
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  act(() => root?.render(
    <PipelineSyncOperationalDetails
      activeNode={syncNode()}
      dataConnection={registry()}
      i18n={i18n()}
    />
  ));

  expect(container.textContent).toContain("Sync operational details");
  expect(container.textContent).toContain("Configured");
  expect(container.textContent).toContain("2026");
  expect(container.textContent).toContain("Resolve sync blockers in Data Connection");
  expect(container.textContent).toContain("Data Connection");
  expect(container.querySelector("button")).not.toBeNull();
});

function syncNode(): PipelineNode {
  return {
    id: "sync-node",
    kind: "sync",
    label: "Parts",
    subtitle: "batch",
    status: "partial",
    x: 0,
    y: 0,
    sourceId: "source-1",
    syncId: "sync-1",
    payload: registry().syncs[0]!,
    operationalState: {
      kind: "blocked",
      runnable: false,
      blockers: ["PartsUses missing"],
      lastCheckedAt: "2026-08-01T17:20:00.000Z",
      lastRunAt: "2026-08-01T17:27:19.006Z"
    },
    provenance: { sourceContract: "test", confidence: "declared" }
  };
}

function registry(): DataConnectionRegistryResponse {
  return {
    ok: true,
    kind: "data_connection_registry",
    generatedAt: "2026-08-01T17:30:00.000Z",
    version: "test",
    sources: [{
      id: "source-1",
      name: "Windchill",
      kind: "derived",
      status: "ready",
      runtime: "live_wrs_client",
      system: "Windchill",
      description: "",
      owner: "owner",
      authMode: "basic",
      ontologyDataSources: [],
      capabilities: [],
      syncIds: ["sync-1"],
      agentIds: [],
      webhookIds: [],
      health: { configured: true, lastCheckedAt: "2026-08-01T17:20:00.000Z", diagnostics: [] }
    }],
    syncs: [{
      id: "sync-1",
      sourceId: "source-1",
      name: "Parts",
      mode: "batch",
      status: "partial",
      target: "parts",
      description: "",
      schedule: "manual",
      lastRunAt: "2026-08-01T17:27:19.006Z",
      tools: [],
      blockers: ["PartsUses missing"],
      readiness: { requiredObjectRefs: [], availableObjectRefs: [], missingObjectRefs: ["PartsUses"], unknownDomains: [] }
    }],
    agents: [],
    webhooks: [],
    sourceTypes: []
  } as unknown as DataConnectionRegistryResponse;
}

function i18n(): I18nApi {
  const messages: Record<string, string> = {
    "pipeline.syncDetails.title": "Sync operational details",
    "pipeline.syncDetails.connectionConfigured": "Configured",
    "pipeline.syncDetails.connectionRequired": "Connection test required",
    "pipeline.syncDetails.connectionTest": "Connection test",
    "pipeline.syncDetails.checkedAt": "Checked at",
    "pipeline.syncDetails.lastSuccessfulRun": "Last successful run",
    "pipeline.syncDetails.nextAction": "Next action",
    "pipeline.syncDetails.blockers": "Blockers",
    "pipeline.syncDetails.notAvailable": "Not available",
    "pipeline.syncDetails.nextAction.resolveBlockers": "Resolve sync blockers in Data Connection",
    "pipeline.syncDetails.nextAction.configureConnection": "Configure and test the connection",
    "pipeline.syncDetails.nextAction.sourceUnavailable": "Open Data Connection to inspect the source",
    "pipeline.syncDetails.nextAction.reviewReadiness": "Review sync readiness",
    "pipeline.syncDetails.nextAction.runSync": "Run this sync",
    "pipeline.syncDetails.nextAction.previewOrRun": "Preview or run this sync",
    "pipeline.syncDetails.openDataConnection": "Open Data Connection"
  };
  return { locale: "en-US", number: String, status: String, t: (key: string) => messages[key] ?? key } as unknown as I18nApi;
}
