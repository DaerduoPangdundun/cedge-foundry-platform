import { describe, expect, it } from "vitest";
import type { DataConnectionRegistryResponse } from "../../../shared/types";
import {
  combinedQuery,
  currentSelectionSnapshot,
  groupBrowserItems,
  pushSelectionHistory,
  redoSelectionHistory,
  selectedBrowserItem,
  selectionForBrowserItem,
  selectionForSnapshot,
  sourceIcon,
  sourceMapById,
  toBrowserItems,
  undoSelectionHistory,
  type SelectionSnapshot
} from "./dataConnectionSelectionModel";

const registry = {
  ok: true,
  kind: "data_connection_registry",
  generatedAt: "2026-05-24T00:00:00.000Z",
  version: "test",
  summary: {
    sources: 2,
    syncs: 2,
    agents: 1,
    webhooks: 1,
    ready: 2,
    partial: 2,
    blocked: 1,
    planned: 1
  },
  sources: [
    {
      id: "source-postgres",
      name: "Orders Postgres",
      kind: "postgresql",
      status: "ready",
      runtime: "postgres_client",
      system: "PostgreSQL",
      description: "orders warehouse",
      owner: "Data platform",
      authMode: "local_runtime",
      ontologyDataSources: ["ods-orders"],
      capabilities: ["preview"],
      syncIds: ["sync-orders"],
      agentIds: ["agent-local"],
      webhookIds: ["webhook-orders"],
      health: {
        configured: true,
        lastCheckedAt: "2026-05-24T00:00:00.000Z",
        summary: "Ready",
        diagnostics: []
      }
    },
    {
      id: "source-s3",
      name: "S3 Lake",
      kind: "cloud_export",
      status: "partial",
      runtime: "s3_client",
      system: "Object Storage",
      description: "bucket archive",
      owner: "Data platform",
      authMode: "local_runtime",
      ontologyDataSources: ["ods-archive"],
      capabilities: ["preview"],
      syncIds: ["sync-archive"],
      agentIds: [],
      webhookIds: [],
      health: {
        configured: true,
        summary: "Partial",
        diagnostics: ["Missing writeback permission"]
      }
    }
  ],
  sourceInstances: [],
  sourceTypes: [],
  syncs: [
    {
      id: "sync-orders",
      sourceId: "source-postgres",
      name: "Orders nightly",
      mode: "batch",
      status: "ready",
      target: "ri.foundry.main.dataset.orders",
      description: "orders load",
      schedule: "daily",
      rows: 42,
      tools: ["sync.run"],
      blockers: []
    },
    {
      id: "sync-archive",
      sourceId: "source-s3",
      name: "Archive push",
      mode: "incremental",
      status: "blocked",
      target: "ri.foundry.main.dataset.archive",
      description: "archive load",
      schedule: "hourly",
      tools: [],
      blockers: ["Credentials missing"]
    }
  ],
  agents: [
    {
      id: "agent-local",
      sourceId: "source-postgres",
      name: "Local Agent",
      runtime: "local_store",
      status: "partial",
      host: "127.0.0.1",
      capabilities: ["preview"],
      diagnostics: ["Queue lag"]
    }
  ],
  webhooks: [
    {
      id: "webhook-orders",
      sourceId: "source-postgres",
      name: "Approval hook",
      direction: "outbound",
      status: "planned",
      endpointPolicy: "signed callback",
      actionTypes: ["approveOrder"],
      guardrails: ["review"],
      description: "notifies actions"
    }
  ],
  configuration: {
    configured: true,
    root: "config/data-connection",
    mode: "configured_overlay",
    files: [],
    validation: {
      ok: true,
      errors: [],
      warnings: []
    }
  },
  governance: {
    credentialStorage: "runtime",
    writebackPolicy: "reviewed",
    audit: []
  },
  gaps: [],
  nextActions: []
} satisfies DataConnectionRegistryResponse;

const homeSnapshot: SelectionSnapshot = { active: null, activeTab: "sources", detailTab: "columns" };
const sourceSnapshot: SelectionSnapshot = { active: { kind: "source", id: "source-postgres" }, activeTab: "sources", detailTab: "columns" };
const syncSnapshot: SelectionSnapshot = { active: { kind: "sync", id: "sync-orders" }, activeTab: "syncs", detailTab: "details" };
const configSnapshot: SelectionSnapshot = { active: { kind: "config", id: "configuration" }, activeTab: "external", detailTab: "details" };

describe("dataConnectionSelectionModel", () => {
  it("builds filtered browser items with stable labels and source fallback subtitles", () => {
    expect(combinedQuery("  orders  ", "", "postgres")).toBe("orders postgres");
    expect(sourceIcon("windchill_wrs")).toBe("cloud");

    const sources = toBrowserItems("sources", registry, "orders");
    expect(sources).toHaveLength(1);
    expect(sources[0]).toMatchObject({
      kind: "source",
      id: "source-postgres",
      icon: "database",
      meta: "PostgreSQL"
    });

    const syncs = toBrowserItems("syncs", registry, "nightly");
    expect(syncs).toHaveLength(1);
    expect(syncs[0]).toMatchObject({
      id: "sync-orders",
      subtitle: "Orders Postgres",
      meta: "batch"
    });

    const webhooks = toBrowserItems("webhooks", registry, "approval");
    expect(webhooks).toHaveLength(1);
    expect(webhooks[0]).toMatchObject({
      id: "webhook-orders",
      label: "Approval hook",
      subtitle: "Orders Postgres",
      meta: "outbound"
    });

    const localS3Registry = {
      ...registry,
      sources: [{
        ...registry.sources[1],
        id: "source-s3-local",
        kind: "s3",
        system: "MinIO S3",
        endpoint: "http://127.0.0.1:9000/foundry-platform-demo/foundry/source/"
      }]
    } satisfies DataConnectionRegistryResponse;
    const [localS3Item] = toBrowserItems("sources", localS3Registry, "");
    expect(localS3Item).toMatchObject({
      subtitle: "s3_client",
      meta: "MinIO S3"
    });
  });

  it("resolves active browser items before falling back to the filtered tab list", () => {
    expect(selectedBrowserItem(registry, { kind: "sync", id: "sync-orders" }, "sources", "no-match")?.id).toBe("sync-orders");
    expect(selectedBrowserItem(registry, { kind: "sync", id: "missing" }, "sources", "s3")?.id).toBe("source-s3");
    expect(selectedBrowserItem(registry, { kind: "config", id: "configuration" }, "external", "")).toBeNull();
  });

  it("looks up outbound selections for browser items and restored snapshots", () => {
    const syncSelection = selectionForSnapshot(registry, syncSnapshot);
    expect(syncSelection).toMatchObject({
      type: "dataConnectionSync",
      id: "sync-orders"
    });
    expect(syncSelection?.payload).toBe(registry.syncs[0]);

    expect(selectionForSnapshot(registry, configSnapshot)).toMatchObject({
      type: "dataConnectionConfig",
      id: "configuration",
      payload: registry.configuration
    });
    expect(selectionForSnapshot(registry, homeSnapshot)).toBeUndefined();
    expect(selectionForSnapshot(registry, { ...syncSnapshot, active: { kind: "sync", id: "missing" } })).toBeUndefined();

    const agentItem = toBrowserItems("agents", registry, "")[0];
    expect(selectionForBrowserItem(agentItem)).toMatchObject({
      type: "dataConnectionAgent",
      id: "agent-local",
      displayId: "Local Agent",
      payload: registry.agents[0]
    });

    const webhookItem = toBrowserItems("webhooks", registry, "")[0];
    expect(selectionForBrowserItem(webhookItem)).toMatchObject({
      type: "dataConnectionWebhook",
      id: "webhook-orders",
      displayId: "Approval hook",
      payload: registry.webhooks[0]
    });
  });

  it("pushes and restores selection history without duplicating the current snapshot", () => {
    expect(currentSelectionSnapshot(syncSnapshot)).toEqual(syncSnapshot);

    const initialHistory = pushSelectionHistory([], homeSnapshot, 2);
    expect(pushSelectionHistory(initialHistory, homeSnapshot, 2)).toBe(initialHistory);
    expect(pushSelectionHistory(pushSelectionHistory(initialHistory, sourceSnapshot, 2), syncSnapshot, 2)).toEqual([sourceSnapshot, syncSnapshot]);

    const undone = undoSelectionHistory({
      undoStack: [homeSnapshot, sourceSnapshot],
      redoStack: [configSnapshot],
      current: syncSnapshot
    }, 2);
    expect(undone).toEqual({
      snapshot: sourceSnapshot,
      undoStack: [homeSnapshot],
      redoStack: [syncSnapshot, configSnapshot]
    });

    const redone = redoSelectionHistory({
      undoStack: [homeSnapshot],
      redoStack: [syncSnapshot, configSnapshot],
      current: sourceSnapshot
    }, 2);
    expect(redone).toEqual({
      snapshot: syncSnapshot,
      undoStack: [homeSnapshot, sourceSnapshot],
      redoStack: [configSnapshot]
    });
  });

  it("groups browser items by module source or workflow metadata", () => {
    const sourceMap = sourceMapById(registry.sources);
    const labels = {
      notAvailable: "N/A",
      statusLabel: (status: string) => status.toUpperCase()
    };

    const moduleGroups = groupBrowserItems(toBrowserItems("syncs", registry, ""), sourceMap, "syncs", "modules", labels);
    expect(moduleGroups.map(([group, items]) => [group, items.map((item) => item.id)])).toEqual([
      ["PostgreSQL", ["sync-orders"]],
      ["Object Storage", ["sync-archive"]]
    ]);

    const workflowGroups = groupBrowserItems(toBrowserItems("sources", registry, ""), sourceMap, "sources", "workflows", labels);
    expect(workflowGroups.map(([group, items]) => [group, items.map((item) => item.id)])).toEqual([
      ["READY", ["source-postgres"]],
      ["PARTIAL", ["source-s3"]]
    ]);
  });
});
