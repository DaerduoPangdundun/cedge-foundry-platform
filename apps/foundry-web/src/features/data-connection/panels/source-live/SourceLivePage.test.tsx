// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createRoot, type Root } from "react-dom/client";
import { act, createElement, type ReactNode } from "react";
import type {
  DataConnectionMirroredDatasetRowRecord,
  DataConnectionSourceCredentialRecord,
  DataConnectionSourceMirrorAlertEventRecord,
  DataConnectionSourceMirrorAlertNotificationRecord,
  DataConnectionSourceMirrorAlertRecord,
  DataConnectionSourceMirrorAlertSubscriptionRecord,
  DataConnectionSourceMirrorRunRecord,
  DataConnectionStreamDefinitionRecord,
  DataConnectionSourceType,
  DataConnectionSyncTransactionType
} from "#shared/data-connection";
import { createI18n } from "../../../../i18n";
import { I18nProvider } from "../../../../i18n/context";
import type { OperationRecord, Source, SourceDetailTab, Sync } from "../../domain/dataConnectionModel";
import type { ActiveSourceDetailPanelData } from "../../domain/dataConnectionPreviewModel";
import {
  currentConnectorMirrorModes,
  SourceLivePage,
  sourceDeleteCleanupFailed,
  sourceLiveTargetDatasetLabel,
  sourceMirrorRunIsUpToDate,
  sourceSecurityPolicy,
  sourceSupportsGovernedWriteback
} from "./SourceLivePage";

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe("source mirror run result semantics", () => {
  const completedRun = {
    runId: "run-one",
    mirrorId: "mirror-one",
    sourceId: "source-one",
    sourceName: "Source one",
    mode: "snapshot",
    status: "completed",
    startedAt: "2026-07-28T02:58:00.000Z",
    diagnostics: [],
    provenance: { provider: "source_mirror", sourceSystem: "System one" }
  } satisfies DataConnectionSourceMirrorRunRecord;

  it("only treats a completed run as up to date when every persisted change counter is present and zero", () => {
    expect(sourceMirrorRunIsUpToDate({
      ...completedRun,
      changesInserted: 0,
      changesUpdated: 0,
      changesDeleted: 0
    })).toBe(true);
    expect(sourceMirrorRunIsUpToDate(completedRun)).toBe(false);
    expect(sourceMirrorRunIsUpToDate({
      ...completedRun,
      changesInserted: 0,
      changesUpdated: 1,
      changesDeleted: 0
    })).toBe(false);
  });
});

describe("source live dataset labels", () => {
  it("uses governed source metadata instead of exposing a single long dataset identifier", () => {
    const label = sourceLiveTargetDatasetLabel(
      { name: "Vessel Calls JSON snapshots" },
      { name: "Vessel Calls REST API" },
      ["dataset:project-one:data-connection-mirror-project-one-source-one-rest-records"]
    );

    expect(label).toBe("Vessel Calls");
  });

  it("keeps multiple dataset identifiers distinct when no resource-name mapping exists", () => {
    expect(sourceLiveTargetDatasetLabel(
      { name: "Multi-target snapshots" },
      { name: "Multi-target source" },
      ["dataset-one", "dataset-two"]
    )).toBe("dataset-one, dataset-two");
  });
});

describe("source deletion cleanup receipt", () => {
  const receipt = (credential: "deleted" | "failed" | "not_found", syncConfigurations: "archived" | "failed") => ({
    dataConnectionCleanup: {
      credential,
      syncConfigurations,
      mirrorHistory: "retained" as const,
      auditHistory: "retained" as const
    }
  });

  it("distinguishes complete deletion from credential or schedule cleanup failure", () => {
    expect(sourceDeleteCleanupFailed(receipt("deleted", "archived"))).toBe(false);
    expect(sourceDeleteCleanupFailed(receipt("not_found", "archived"))).toBe(false);
    expect(sourceDeleteCleanupFailed(receipt("failed", "archived"))).toBe(true);
    expect(sourceDeleteCleanupFailed(receipt("deleted", "failed"))).toBe(true);
  });
});

describe("source writeback review capability", () => {
  const governedContract = {
    kind: "governed_writeback",
    availability: "available",
    operations: ["writeBackRecords"],
    workerTypes: ["foundry_worker"],
    targetKinds: ["external_system"]
  } as NonNullable<DataConnectionSourceType["capabilityContracts"]>[number];

  it("hides writeback review unless both the governed contract and runtime operation are callable", () => {
    expect(sourceSupportsGovernedWriteback(undefined)).toBe(false);
    expect(sourceSupportsGovernedWriteback({
      effectiveOperations: ["runSync"],
      capabilityContracts: [governedContract]
    } as DataConnectionSourceType)).toBe(false);
    expect(sourceSupportsGovernedWriteback({
      effectiveOperations: ["writeBackRecords"],
      capabilityContracts: [governedContract]
    } as DataConnectionSourceType)).toBe(true);
  });
});

describe("current connector mirror capability", () => {
  const readyAppendSync: Sync[] = [{
    id: "sync-ready-append",
    sourceId: "source-ready",
    name: "Ready append sync",
    mode: "incremental",
    transactionType: "append",
    status: "ready",
    target: "dataset-ready",
    description: "Ready append fixture",
    schedule: "manual",
    tools: [],
    blockers: []
  }];

  it("distinguishes PostgreSQL CDC from Windchill incremental upsert polling", () => {
    expect(currentConnectorMirrorModes("postgresql", readyAppendSync)).toEqual(["snapshot", "cdc"]);
    expect(currentConnectorMirrorModes("windchill-wrs", readyAppendSync)).toEqual(["snapshot", "incremental"]);
    expect(currentConnectorMirrorModes("windchill-wrs", [{
      ...readyAppendSync[0],
      status: "blocked",
      blockers: ["LastModified is nullable"]
    }] as Sync[])).toEqual(["snapshot"]);
  });
});

describe("source security editor policy", () => {
  it("keeps empty principal fields as project access instead of serializing deny-all sets", () => {
    expect(sourceSecurityPolicy({
      policyId: "policy:windchill",
      markings: " export-controlled, engineering, export-controlled ",
      readActors: "",
      readGroups: "",
      operateActors: "sync-operator",
      operateGroups: "",
      manageActors: "",
      manageGroups: "source-admins"
    })).toEqual({
      policyId: "policy:windchill",
      markings: ["export-controlled", "engineering"],
      operate: { actors: ["sync-operator"], groups: [] },
      manage: { actors: [], groups: ["source-admins"] }
    });
  });
});

const sourceLiveControllerMock = vi.hoisted(() => vi.fn(() => defaultSourceLiveController()));
const dataConnectionClientMock = vi.hoisted(() => {
  const checkpoint = {
    checkpointId: "checkpoint-windchill-documents",
    mirrorId: "mirror-windchill-documents",
    resourceId: "mirror-output-documents",
    resourceType: "dataset",
    projectId: "official-demo-project",
    sourceId: "source-windchill-wrs-core",
    sourceName: "Windchill WRS/OData",
    mode: "append",
    status: "ready",
    targetDatasetId: "ontology/windchill",
    targetObjectTypeId: "entityset:DocMgmt/Documents",
    checkpoint: "2026-07-05T16:53:51.695Z",
    lastSuccessfulRunId: "run-windchill-documents",
    rowsMirrored: 0,
    createdAt: "2026-07-05T10:00:00.000Z",
    updatedAt: "2026-07-05T16:53:51.695Z",
    diagnostics: [],
    provenance: {
      provider: "source_mirror_checkpoint",
      sourceSystem: "PTC Windchill"
    }
  };
  const mirroredRows: DataConnectionMirroredDatasetRowRecord[] = Array.from({ length: 25 }, (_, index) => ({
    rowId: `mirrored-row-${index}`,
    mirrorId: "mirror-windchill-documents",
    resourceId: "mirror-output-documents",
    resourceType: "dataset",
    projectId: "official-demo-project",
    sourceId: "source-windchill-wrs-core",
    sourceInstanceId: "source-instance:source-windchill-wrs-core",
    sourcePrimaryKey: `windchill-document-${index}`,
    targetDatasetId: "ontology/windchill",
    targetObjectTypeId: "entityset:DocMgmt/Documents",
    contentDigest: `content-digest-${index}`,
    payload: {
      Name: `Document ${index}`,
      Number: `DOC-${index}`
    },
    latestEventId: `mirrored-row-event-${index}`,
    lastRunId: "run-windchill-documents",
    active: true,
    firstSeenAt: "2026-07-05T16:53:51.695Z",
    updatedAt: "2026-07-05T16:53:51.695Z",
    diagnostics: [],
    provenance: {
      provider: "source_mirror",
      sourceSystem: "PTC Windchill"
    }
  }));
  return {
    decideDataConnectionMirrorSchemaReview: vi.fn(),
    deleteDataConnectionSourceResource: vi.fn(),
    loadAllDataConnectionMirroredDatasetRows: vi.fn(async () => ({
    ok: true,
    kind: "data_connection_mirrored_dataset_rows",
    generatedAt: "2026-07-05T10:00:00.000Z",
    total: mirroredRows.length,
    summary: {
        total: mirroredRows.length,
        active: mirroredRows.length,
        deleted: 0
    },
    items: mirroredRows,
    page: { limit: 100, nextCursor: null }
})),
    loadAllDataConnectionSourceMirrorCheckpoints: vi.fn(async () => ({
    ok: true,
    kind: "data_connection_source_mirror_checkpoints",
    generatedAt: "2026-07-05T10:00:00.000Z",
    total: 1,
    items: [checkpoint],
    page: { limit: 100, nextCursor: null }
})),
    loadDataConnectionSourceMirrorHealth: vi.fn(async () => ({
      ok: true,
      kind: "data_connection_source_mirror_health",
      generatedAt: "2026-07-28T03:00:00.000Z",
      health: {
        status: "critical",
        staleAfterSeconds: 3600,
        reasons: ["checkpoint_retry_due", "expired_checkpoint_leases"]
      },
      summary: {
        totalMirrors: 1,
        healthyMirrors: 0,
        runningMirrors: 0,
        laggingMirrors: 0,
        failedMirrors: 0,
        pausedMirrors: 0,
        staleMirrors: 0,
        checkpoints: {
          total: 3,
          ready: 0,
          running: 1,
          replayRequired: 1,
          blocked: 1,
          paused: 0,
          due: 1,
          retryDue: 1,
          retryWaiting: 2,
          circuitOpen: 1,
          activeLeases: 1,
          expiredLeases: 1,
          maxConsecutiveFailures: 5
        },
        schemaReviews: {
          pending: 0,
          changed: 0
        }
      }
    })),
    loadDataConnectionSourceMirrorAlerts: vi.fn(async () => ({
      ok: true,
      kind: "data_connection_source_mirror_alerts",
      generatedAt: "2026-07-28T03:00:00.000Z",
      health: {
        status: "critical",
        staleAfterSeconds: 3600,
        reasons: ["checkpoint_retry_due", "expired_checkpoint_leases"]
      },
      summary: {
        totalMirrors: 1,
        healthyMirrors: 0,
        runningMirrors: 0,
        laggingMirrors: 0,
        failedMirrors: 0,
        pausedMirrors: 0,
        staleMirrors: 0,
        checkpoints: {
          total: 3,
          ready: 0,
          running: 1,
          replayRequired: 1,
          blocked: 1,
          paused: 0,
          due: 1,
          retryDue: 1,
          retryWaiting: 2,
          circuitOpen: 1,
          activeLeases: 1,
          expiredLeases: 1,
          maxConsecutiveFailures: 5
        },
        schemaReviews: { pending: 0, changed: 0 }
      },
      alerts: [] as DataConnectionSourceMirrorAlertRecord[],
      events: [] as DataConnectionSourceMirrorAlertEventRecord[],
      subscriptions: [] as DataConnectionSourceMirrorAlertSubscriptionRecord[],
      notifications: [] as DataConnectionSourceMirrorAlertNotificationRecord[]
    })),
    loadAllDataConnectionSourceMirrorRuns: vi.fn(async () => ({
    ok: true,
    kind: "data_connection_source_mirror_runs",
    generatedAt: "2026-07-28T03:00:00.000Z",
    items: [{
            runId: "run-windchill-persisted",
            mirrorId: "mirror-windchill-documents",
            projectId: "official-demo-project",
            sourceId: "source-windchill-wrs-core",
            sourceName: "Windchill WRS/OData",
            mode: "append",
            status: "completed",
            targetDatasetId: "ontology/windchill",
            startedAt: "2026-07-28T02:58:00.000Z",
            finishedAt: "2026-07-28T02:58:05.000Z",
            rowsMirrored: 42,
            bytesMirrored: 4096,
            changesInserted: 10,
            changesUpdated: 30,
            changesDeleted: 2,
            diagnostics: [],
            provenance: {
                provider: "source_mirror",
                sourceSystem: "PTC Windchill"
            }
        } satisfies DataConnectionSourceMirrorRunRecord],
    page: { limit: 1000, nextCursor: null },
    summary: {
        total: 1,
        running: 0,
        completed: 1,
        failed: 0,
        canceled: 0,
        rowsMirrored: 42,
        bytesMirrored: 4096,
        latestFinishedAt: "2026-07-28T02:58:05.000Z"
    }
})),
    updateDataConnectionSourceMirrorAlertSubscription: vi.fn(async (_query, request) => ({
      ok: true,
      kind: "data_connection_source_mirror_alert_subscription",
      generatedAt: "2026-07-28T03:00:00.000Z",
      subscription: {
        subscriptionId: "subscription-one",
        projectId: "official-demo-project",
        resourceId: "configured-source-resource",
        resourceType: "data-connection-source",
        sourceId: request.sourceId,
        userId: "member-user",
        enabled: request.enabled,
        minimumSeverity: request.minimumSeverity ?? "attention",
        notifyOn: request.notifyOn ?? ["opened", "resolved"],
        createdAt: "2026-07-28T03:00:00.000Z",
        updatedAt: "2026-07-28T03:00:00.000Z"
      }
    })),
    loadAllDataConnectionMirrorSchemaReviews: vi.fn(async () => ({
    ok: true,
    kind: "data_connection_mirror_schema_reviews",
    generatedAt: "2026-07-05T10:00:00.000Z",
    page: { limit: 30, nextCursor: null },
    summary: {
        total: 0,
        pending: 0,
        approved: 0,
        rejected: 0,
        superseded: 0,
        changed: 0,
        firstSeen: 0
    },
    items: [] as Array<Record<string, unknown>>
})),
    controlDataConnectionStream: vi.fn(),
    createDataConnectionStream: vi.fn(),
    loadDataConnectionStreamMetrics: vi.fn(async (_projectId: string, streamId: string) => ({
      ok: true,
      kind: "data_connection_stream_worker_metrics",
      generatedAt: "2026-07-28T00:00:00.000Z",
      projectId: "official-demo-project",
      streamId,
      status: "stopped",
      messagesRead: 0,
      messagesCommitted: 0,
      messagesAcknowledged: 0,
      retries: 0,
      consecutiveFailures: 0,
      totalFailures: 0
    })),
    loadDataConnectionStreamHealth: vi.fn(async (_projectId: string, streamId: string) => ({
      ok: true,
      kind: "data_connection_stream_health",
      generatedAt: "2026-07-28T00:00:00.000Z",
      projectId: "official-demo-project",
      streamId,
      resourceId: `${streamId}-resource`,
      sourceId: "redis-resource",
      syncId: `${streamId}-sync`,
      localWorkerAttached: false,
      health: { status: "healthy", reasons: [] },
      summary: {
        definitionStatus: "configured",
        totalPartitions: 1,
        ready: 0,
        running: 0,
        replayRequired: 0,
        paused: 0,
        stopped: 0,
        blocked: 0,
        activeLeases: 0,
        expiredLeases: 0,
        maxConsecutiveFailures: 0
      }
    })),
    loadDataConnectionStreamAlerts: vi.fn(async (_projectId: string, streamId: string) => ({
      ok: true,
      kind: "data_connection_stream_alerts",
      generatedAt: "2026-07-28T00:00:00.000Z",
      health: {
        ok: true,
        kind: "data_connection_stream_health",
        generatedAt: "2026-07-28T00:00:00.000Z",
        projectId: "official-demo-project",
        streamId,
        resourceId: `${streamId}-resource`,
        sourceId: "redis-resource",
        syncId: `${streamId}-sync`,
        localWorkerAttached: false,
        health: { status: "healthy", reasons: [] },
        summary: {
          definitionStatus: "configured",
          totalPartitions: 1,
          ready: 0,
          running: 0,
          replayRequired: 0,
          paused: 0,
          stopped: 0,
          blocked: 0,
          activeLeases: 0,
          expiredLeases: 0,
          maxConsecutiveFailures: 0
        }
      },
      alerts: [],
      events: [],
      subscriptions: [],
      notifications: []
    })),
    loadDataConnectionStreamArchives: vi.fn(async () => ({
      archives: []
    })),
    loadDataConnectionStreamRecords: vi.fn(async () => ({
      ok: true,
      kind: "data_connection_stream_records",
      generatedAt: "2026-07-28T00:00:00.000Z",
      records: []
    })),
    loadDataConnectionStreams: vi.fn(async () => ({
      ok: true,
      kind: "data_connection_streams",
      generatedAt: "2026-07-28T00:00:00.000Z",
      streams: [] as DataConnectionStreamDefinitionRecord[]
    })),
    createOpenApplyActionDrafts: vi.fn(),
    preflightOpenApplyActionDrafts: vi.fn(),
    upsertDataConnectionStreamAlertSubscription: vi.fn(),
    updateDataConnectionSourceResource: vi.fn(),
    updateDataConnectionSourceConfiguration: vi.fn(),
    updateDataConnectionSourceSecurity: vi.fn()
  };
});

vi.mock("../../shared/controllers/useSourceLivePageController", () => ({
  useSourceLivePageController: sourceLiveControllerMock
}));

vi.mock("../../shared/services/dataConnectionClient", () => dataConnectionClientMock);

vi.mock("@blueprintjs/core", () => ({
  Alert: ({ children }: { children?: ReactNode }) => createElement("div", { role: "alert" }, children),
  Button: ({
    children,
    disabled,
    loading,
    onClick,
    text,
    title,
    type = "button"
  }: {
    children?: ReactNode;
    disabled?: boolean;
    loading?: boolean;
    onClick?: () => void;
    text?: ReactNode;
    title?: string;
    type?: "button" | "submit" | "reset";
  }) => createElement("button", { "data-loading": loading ? "true" : undefined, disabled, onClick, title, type }, text ?? children),
  FormGroup: ({ children, label }: { children?: ReactNode; label?: ReactNode }) =>
    createElement("label", null, label, children),
  HTMLTable: ({ children }: { children?: ReactNode }) => createElement("table", null, children),
  Icon: ({ icon }: { icon: string }) => createElement("span", { "data-icon": icon }),
  HTMLSelect: ({ "aria-label": ariaLabel, children, disabled, onChange, options, value }: { "aria-label"?: string; children?: ReactNode; disabled?: boolean; onChange?: (event: unknown) => void; options?: string[]; value?: string }) =>
    createElement(
      "select",
      { "aria-label": ariaLabel, disabled, onChange, value },
      children ?? options?.map((option) => createElement("option", { key: option, value: option }, option))
    ),
  InputGroup: ({ "aria-label": ariaLabel, disabled, onChange, placeholder, type, value }: { "aria-label"?: string; disabled?: boolean; onChange?: (event: unknown) => void; placeholder?: string; type?: string; value?: string }) =>
    createElement("input", { "aria-label": ariaLabel, disabled, onChange, placeholder, type, value }),
  Intent: {
    DANGER: "danger",
    NONE: "none",
    PRIMARY: "primary",
    SUCCESS: "success",
    WARNING: "warning"
  },
  NonIdealState: ({ action, description, icon, title }: { action?: ReactNode; description?: ReactNode; icon?: string; title?: ReactNode }) =>
    createElement("section", { "data-icon": icon }, createElement("h2", null, title), createElement("p", null, description), action),
  ProgressBar: () => createElement("div", { role: "progressbar" }),
  Tag: ({ children }: { children?: ReactNode }) => createElement("span", null, children),
  TextArea: ({ value }: { value?: string }) => createElement("textarea", { value })
}));

let root: Root | null = null;
let container: HTMLDivElement | null = null;

beforeEach(() => {
  sourceLiveControllerMock.mockImplementation(() => defaultSourceLiveController());
});

afterEach(() => {
  vi.useRealTimers();
  if (root) {
    act(() => root?.unmount());
  }
  container?.remove();
  root = null;
  container = null;
  vi.clearAllMocks();
});

describe("SourceLivePage", () => {
  it("keeps the writeback workbench out of read-only snapshot sources", () => {
    const readOnlySource = {
      ...source,
      id: "source-oceans-x-vessel",
      kind: "oceans-x-vessel",
      name: "OCEANS-X Vessel",
      system: "OCEANS-X",
      projectBindings: [{
        projectId: "official-demo-project",
        resourceId: "project-vessel-source",
        resourceType: "data-connection-source",
        origin: "configured_source",
        configurationOwner: "project"
      }]
    } satisfies Source;
    const readOnlyType = {
      id: "oceans-x-vessel",
      effectiveOperations: ["testConnection", "discoverSources", "inspectSchema", "previewRecords", "planSync", "runSync"],
      capabilityContracts: [{
        kind: "batch_sync",
        availability: "available",
        operations: ["planSync", "runSync"],
        workerTypes: ["foundry_worker"],
        targetKinds: ["dataset"]
      }]
    } as DataConnectionSourceType;
    renderSourceLivePage({
      source: readOnlySource,
      sourceDetail: { ...sourceDetail, source: readOnlySource },
      sourceDetailTab: "logs",
      sourceType: readOnlyType
    });

    expect(container?.textContent).toContain("Operation log");
    expect(container?.textContent).not.toContain("Writeback proposals");
  });

  it("shows source access policy and data markings on the overview", () => {
    const securedSource: Source = {
      ...source,
      security: {
        policyId: "policy:windchill-engineering",
        markings: ["export-controlled"],
        read: { actors: [], groups: ["engineering-readers"] },
        operate: { actors: ["sync-operator"], groups: [] },
        manage: { actors: ["source-owner"], groups: [] }
      }
    };
    renderSourceLivePage({
      source: securedSource,
      sourceDetail: { ...sourceDetail, source: securedSource },
      sourceDetailTab: "overview"
    });

    expect(container?.textContent).toContain("Access policy and data markings");
    expect(container?.textContent).toContain("policy:windchill-engineering");
    expect(container?.textContent).toContain("export-controlled");
    expect(container?.textContent).toContain("@engineering-readers");
    expect(container?.textContent).toContain("sync-operator");
  });

  it("shows the authoritative identity update error instead of hiding it", async () => {
    const editableSource: Source = {
      ...source,
      projectBindings: [{
        projectId: "official-demo-project",
        resourceId: "project-windchill-source",
        resourceType: "data-connection-source",
        origin: "configured_source",
        configurationOwner: "project"
      }]
    };
    dataConnectionClientMock.updateDataConnectionSourceResource.mockRejectedValueOnce(
      new Error("configured source metadata rejected")
    );
    renderSourceLivePage({
      source: editableSource,
      sourceDetail: { ...sourceDetail, source: editableSource },
      sourceDetailTab: "overview"
    });
    const editButton = Array.from(container?.querySelectorAll("button") ?? [])
      .find((button) => button.title === "Edit source identity");
    expect(editButton).toBeTruthy();
    act(() => editButton?.click());
    const saveButton = Array.from(container?.querySelectorAll("button") ?? [])
      .find((button) => button.textContent === "Save");
    await act(async () => {
      saveButton?.click();
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(container?.textContent).toContain("configured source metadata rejected");
  });

  it("shows sync operation feedback on the edit syncs page", () => {
    renderSourceLivePage({ operationLog: [operation()] });

    expect(container?.textContent).toContain("Operation log");
    expect(container?.textContent).toContain("Run sync now");
    expect(container?.textContent).toContain("Windchill documents and content readiness");
  });

  it("renders persisted mirror run history separately from the transient operation log", async () => {
    const readOnlySource = {
      ...source,
      id: "source-oceans-x-vessel",
      kind: "oceans-x-vessel",
      name: "OCEANS-X Vessel",
      system: "OCEANS-X"
    } satisfies Source;
    const readOnlySync = {
      ...targetSync,
      sourceId: readOnlySource.id,
      connectorSourceId: "source-oceans-x-vessel-platform-template"
    } satisfies Sync;
    renderSourceLivePage({
      source: readOnlySource,
      sourceDetail: { ...sourceDetail, source: readOnlySource, syncs: [readOnlySync] },
      sourceDetailTab: "logs"
    });

    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(dataConnectionClientMock.loadAllDataConnectionSourceMirrorRuns).toHaveBeenCalledWith({
      projectId: "official-demo-project",
      sourceId: "source-oceans-x-vessel"
    }, expect.any(AbortSignal));
    expect(container?.textContent).toContain("Sync run history");
    expect(container?.textContent).toContain("run-windchill-persisted");
    expect(container?.textContent).toContain("42");
    expect(container?.textContent).toContain("Rows");
    expect(container?.textContent).toContain("Operation log");
  });

  it("distinguishes succeeded runs from completed runs that were already up to date", async () => {
    const readOnlySource = {
      ...source,
      id: "source-oceans-x-vessel",
      kind: "oceans-x-vessel",
      name: "OCEANS-X Vessel",
      system: "OCEANS-X"
    } satisfies Source;
    const readOnlySync = { ...targetSync, sourceId: readOnlySource.id } satisfies Sync;
    const baseRun = {
      runId: "run-with-changes",
      mirrorId: "mirror-windchill-documents",
      projectId: "official-demo-project",
      sourceId: readOnlySource.id,
      sourceName: readOnlySource.name,
      mode: "append",
      status: "completed",
      targetDatasetId: targetSync.target,
      startedAt: "2026-07-28T02:58:00.000Z",
      finishedAt: "2026-07-28T02:58:05.000Z",
      rowsMirrored: 42,
      bytesMirrored: 4096,
      changesInserted: 1,
      changesUpdated: 0,
      changesDeleted: 0,
      diagnostics: [],
      provenance: { provider: "source_mirror", sourceSystem: readOnlySource.system }
    } satisfies DataConnectionSourceMirrorRunRecord;
    dataConnectionClientMock.loadAllDataConnectionSourceMirrorRuns.mockResolvedValueOnce({
    ok: true,
    kind: "data_connection_source_mirror_runs",
    generatedAt: "2026-07-28T03:00:00.000Z",
    items: [baseRun, {
            ...baseRun,
            runId: "run-already-current",
            changesInserted: 0,
            changesUpdated: 0,
            changesDeleted: 0
        }],
    page: { limit: 1000, nextCursor: null },
    summary: {
        total: 2,
        running: 0,
        completed: 2,
        failed: 0,
        canceled: 0,
        rowsMirrored: 84,
        bytesMirrored: 8192,
        latestFinishedAt: "2026-07-28T02:58:05.000Z"
    }
});
    renderSourceLivePage({
      source: readOnlySource,
      sourceDetail: { ...sourceDetail, source: readOnlySource, syncs: [readOnlySync] },
      sourceDetailTab: "logs"
    });

    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(container?.textContent).toContain("1 succeeded");
    expect(container?.textContent).toContain("1 up to date");
    expect(container?.textContent).toContain("Succeeded");
    expect(container?.textContent).toContain("Up to date");
  });

  it("shows retry, circuit, and lease health from the source-scoped health endpoint", async () => {
    renderSourceLivePage();

    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(dataConnectionClientMock.loadDataConnectionSourceMirrorHealth).toHaveBeenCalledWith(expect.objectContaining({
      projectId: "official-demo-project",
      sourceId: "source-windchill-wrs-core"
    }), expect.any(AbortSignal));
    expect(container?.textContent).toContain("Mirror operations health");
    expect(container?.textContent).toContain("Critical");
    expect(container?.textContent).toContain("Retry due1");
    expect(container?.textContent).toContain("Retry waiting2");
    expect(container?.textContent).toContain("Circuit open1");
    expect(container?.textContent).toContain("Active leases1");
    expect(container?.textContent).toContain("Expired leases1");
    expect(container?.textContent).toContain("Max consecutive failures5");
    expect(container?.textContent).toContain("A checkpoint retry is due.");
    expect(container?.textContent).toContain("A checkpoint worker lease has expired.");
    expect(container?.textContent).not.toContain("expired_checkpoint_leases");
    expect(container?.querySelector('[data-health-severity="critical"]')).not.toBeNull();
  });

  it("shows durable inbox alert state and disables the authenticated user's subscription", async () => {
    const health = await dataConnectionClientMock.loadDataConnectionSourceMirrorHealth();
    vi.clearAllMocks();
    dataConnectionClientMock.loadDataConnectionSourceMirrorAlerts.mockResolvedValueOnce({
      ok: true,
      kind: "data_connection_source_mirror_alerts",
      generatedAt: "2026-07-28T03:00:00.000Z",
      health: health.health,
      summary: health.summary,
      alerts: [{
        alertId: "alert-one",
        projectId: "official-demo-project",
        sourceId: "source-windchill-wrs-core",
        status: "active",
        severity: "critical",
        reasons: ["checkpoint_retry_due"],
        openedAt: "2026-07-28T02:59:00.000Z",
        changedAt: "2026-07-28T03:00:00.000Z"
      }],
      events: [{
        eventId: "event-one",
        alertId: "alert-one",
        projectId: "official-demo-project",
        sourceId: "source-windchill-wrs-core",
        action: "opened",
        severity: "critical",
        reasons: ["checkpoint_retry_due"],
        timestamp: "2026-07-28T03:00:00.000Z"
      }],
      subscriptions: [{
        subscriptionId: "subscription-one",
        projectId: "official-demo-project",
        sourceId: "source-windchill-wrs-core",
        userId: "member-user",
        enabled: true,
        minimumSeverity: "critical",
        notifyOn: ["opened", "resolved"],
        createdAt: "2026-07-28T02:58:00.000Z",
        updatedAt: "2026-07-28T02:58:00.000Z"
      }],
      notifications: [{
        notificationId: "notification-one",
        subscriptionId: "subscription-one",
        alertId: "alert-one",
        eventId: "event-one",
        projectId: "official-demo-project",
        sourceId: "source-windchill-wrs-core",
        userId: "member-user",
        channel: "foundry_inbox",
        subject: "Critical Data Connection mirror health opened",
        body: "Source source-windchill-wrs-core: checkpoint_retry_due.",
        severity: "critical",
        action: "opened",
        deliveredAt: "2026-07-28T03:00:00.000Z"
      }]
    });
    renderSourceLivePage();

    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(container?.textContent).toContain("Mirror alerts");
    expect(container?.textContent).toContain("Alert opened");
    expect(container?.textContent).toContain("A checkpoint retry is due.");
    expect(container?.textContent).not.toContain("checkpoint_retry_due");
    const disableButton = Array.from(container?.querySelectorAll("button") ?? [])
      .find((candidate) => candidate.textContent === "Disable alerts");
    expect(disableButton).not.toBeUndefined();
    await act(async () => {
      disableButton?.click();
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(dataConnectionClientMock.updateDataConnectionSourceMirrorAlertSubscription).toHaveBeenCalledWith(
      expect.objectContaining({
        projectId: "official-demo-project",
        sourceId: "source-windchill-wrs-core"
      }),
      expect.objectContaining({
        sourceId: "source-windchill-wrs-core",
        enabled: false,
        minimumSeverity: "critical",
        notifyOn: ["opened", "resolved"]
      })
    );
  });

  it("shows progress on the running sync without requiring a focused sync route", () => {
    renderSourceLivePage({
      focusedSyncId: null,
      syncRunPending: true,
      syncRunPendingIds: new Set([targetSync.id]),
      syncRunProgressById: new Map([[
        targetSync.id,
        { stage: "planning", step: 1, totalSteps: 2 }
      ]])
    });

    const button = Array.from(container?.querySelectorAll("button") ?? [])
      .find((candidate) => candidate.textContent === "Running one sync");
    const progress = container?.querySelector('.dc-source-sync-progress-meter[role="progressbar"]');
    expect(button?.disabled).toBe(true);
    expect(button?.getAttribute("data-loading")).toBe("true");
    expect(progress?.hasAttribute("aria-valuenow")).toBe(false);
    expect(progress?.getAttribute("aria-label")).toBe("Validating the sync plan - Step 1 of 2");
    expect(container?.querySelector('[data-sync-stage="planning"]')).not.toBeNull();
    expect(container?.textContent).toContain("Validating the sync plan");
    expect(container?.textContent).toContain("Step 1 of 2");
  });

  it("explains which WRS surfaces make a sync partially ready", () => {
    renderSourceLivePage();

    expect(container?.textContent).toContain("Runnable with incomplete coverage");
    expect(container?.textContent).toContain("Why this sync is partially ready");
    expect(container?.textContent).toContain("Available: DocMgmt/Documents");
    expect(container?.textContent).toContain("Not exposed by the current WRS metadata: DocMgmt/DocumentContents");
    expect(container?.querySelector('[role="note"]')).not.toBeNull();
  });

  it("shows connection-test progress and the latest result on the settings page", () => {
    renderSourceLivePage({
      operationLog: [{
        id: "operation-test-source",
        title: "Test connection",
        target: source.name,
        status: "completed",
        detail: "WRS entity probe succeeded.",
        createdAt: "02:28:16",
        icon: "pulse"
      }],
      sourceDetailTab: "connectionSettings",
      sourceTestPending: true
    });

    const testButton = Array.from(container?.querySelectorAll("button") ?? [])
      .find((candidate) => candidate.textContent === "Test connection");
    expect(testButton?.getAttribute("data-loading")).toBe("true");
    expect(container?.querySelector('[role="status"]')?.textContent).toContain("Completed");
    expect(container?.querySelector('[role="status"]')?.textContent).toContain("WRS entity probe succeeded.");
    expect(container?.querySelector('[role="status"]')?.textContent).toContain("02:28:16");
    expect(container?.querySelector('[role="note"]')?.textContent).toContain("Runtime-managed configuration");
    expect(container?.querySelector('[role="note"]')?.textContent).toContain("connector runtime owns this endpoint");
  });

  it("edits project-managed connector settings without asking for the API key again", async () => {
    const editableSource: Source = {
      ...source,
      id: "data-connection-project-one-source-oceansx",
      endpoint: "https://sg-mdh-api.mpa.gov.sg",
      kind: "rest-api",
      name: "OCEANS-X vessel arrivals",
      projectBindings: [{
        projectId: "official-demo-project",
        resourceId: "data-connection-project-one-source-oceansx",
        resourceType: "data-connection-source",
        origin: "configured_source",
        configurationOwner: "project",
        configuration: {
          endpoint: "https://sg-mdh-api.mpa.gov.sg",
          apiRoot: "/api/v1/vessel/arrivals/1.0.0/date/{datetime}/hours/{hours}",
          apiKeyHeader: "ApiKey"
        }
      }]
    };
    const restType: DataConnectionSourceType = {
      id: "rest-api",
      name: "REST API",
      family: "APIs",
      status: "beta",
      description: "REST API",
      icon: "cloud-download",
      capabilities: ["Batch syncs"],
      workerSupport: ["foundry_worker"],
      setupRequirements: [],
      configuration: {
        version: "2",
        connectionModes: ["direct"],
        defaultConnectionMode: "direct",
        fields: [
          { key: "endpoint", label: "Base URL", type: "string", required: true },
          { key: "apiRoot", label: "API path", type: "string", required: false },
          { key: "apiKeyHeader", label: "API key header", type: "string", required: false }
        ],
        credentialModes: [{ id: "apiKey", label: "API key", fields: [] }]
      }
    };
    dataConnectionClientMock.updateDataConnectionSourceConfiguration.mockResolvedValueOnce({
      ok: true,
      kind: "data_connection_source_configuration_update",
      generatedAt: "2026-07-21T13:00:00.000Z",
      source: {
        projectId: "official-demo-project",
        resourceId: editableSource.id,
        resourceType: "data-connection-source",
        sourceId: editableSource.id,
        sourceTypeId: "rest-api",
        name: editableSource.name,
        syncIds: []
      },
      projectedSource: {
        ...editableSource,
        endpoint: "https://oceans-x.mpa.gov.sg",
        projectBindings: [{
          ...editableSource.projectBindings![0],
          configuration: {
            ...editableSource.projectBindings![0].configuration,
            endpoint: "https://oceans-x.mpa.gov.sg"
          }
        }]
      }
    });
    renderSourceLivePage({
      source: editableSource,
      sourceDetail: { ...sourceDetail, source: editableSource },
      sourceDetailTab: "connectionSettings",
      sourceType: restType
    });

    const editButton = Array.from(container?.querySelectorAll("button") ?? [])
      .find((button) => button.textContent === "Edit Configuration");
    expect(editButton).toBeTruthy();
    act(() => editButton?.click());
    const endpointInput = container?.querySelector<HTMLInputElement>('input[aria-label="Base URL"]');
    expect(endpointInput?.value).toBe("https://sg-mdh-api.mpa.gov.sg");
    await act(async () => {
      if (endpointInput) {
        const valueSetter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
        valueSetter?.call(endpointInput, "https://oceans-x.mpa.gov.sg");
        endpointInput.dispatchEvent(new Event("input", { bubbles: true }));
      }
      await Promise.resolve();
    });
    const saveButton = Array.from(container?.querySelectorAll("button") ?? [])
      .find((button) => button.textContent === "Save");
    await act(async () => {
      saveButton?.click();
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(dataConnectionClientMock.updateDataConnectionSourceConfiguration).toHaveBeenCalledWith({
      projectId: "official-demo-project",
      resourceId: editableSource.id,
      configuration: {
        endpoint: "https://oceans-x.mpa.gov.sg",
        apiRoot: "/api/v1/vessel/arrivals/1.0.0/date/{datetime}/hours/{hours}",
        apiKeyHeader: "ApiKey"
      }
    });
    expect(container?.textContent).toContain("https://oceans-x.mpa.gov.sg");
  });

  it("creates review-required OpenApply Action drafts from the configured project source", async () => {
    const openApplySource: Source = {
      ...source,
      id: "data-connection-project-hk-openapply",
      kind: "openapply-public-api",
      name: "Hong Kong OpenApply",
      projectBindings: [{
        projectId: "official-demo-project",
        resourceId: "data-connection-project-hk-openapply",
        resourceType: "data-connection-source",
        origin: "configured_source",
        configurationOwner: "project",
        configuration: {
          endpoint: "https://school.example.openapply.com",
          resourceConfigJson: "[]",
          actionBindingsJson: "[]"
        }
      }]
    };
    const openApplyType = {
      id: "openapply-public-api",
      name: "OpenApply Public API",
      family: "Education",
      status: "beta",
      description: "OpenApply",
      icon: "cloud-download",
      capabilities: ["Governed writeback"],
      workerSupport: ["foundry_worker"],
      setupRequirements: [],
      configuration: {
        version: "2",
        connectionModes: ["direct"],
        defaultConnectionMode: "direct",
        fields: [{ key: "resourceConfigJson", label: "Resource contract", type: "string", required: true }],
        credentialModes: [{ id: "apiToken", label: "API token", fields: [] }]
      }
    } as DataConnectionSourceType;
    dataConnectionClientMock.createOpenApplyActionDrafts.mockResolvedValueOnce({
      ok: true,
      kind: "openapply_action_drafts",
      generatedAt: "2026-08-09T00:00:00.000Z",
      projectId: "official-demo-project",
      sourceResourceId: openApplySource.id,
      drafts: [{
        draftId: "openapply-action-draft-one",
        kind: "action_type",
        title: "Update family profile",
        status: "draft",
        createdAt: "2026-08-09T00:00:00.000Z",
        updatedAt: "2026-08-09T00:00:00.000Z",
        createdBy: "route-admin",
        payload: {},
        notes: []
      }],
      reviewRequired: true,
      published: false
    });
    dataConnectionClientMock.preflightOpenApplyActionDrafts.mockResolvedValueOnce({
      ok: true,
      kind: "openapply_action_preflight",
      generatedAt: "2026-08-09T00:00:00.000Z",
      projectId: "official-demo-project",
      sourceResourceId: openApplySource.id,
      status: "ready",
      blockers: [],
      actions: [{
        actionTypeId: "update_openapply_family_profile",
        title: "Update family profile",
        objectTypeId: "SchoolFamilyProfile",
        objectRef: "resource:families",
        writableProperties: ["preferredLanguage"],
        allowedGroups: ["admissions-officers"],
        approvalGroups: ["admissions-managers"]
      }],
      nextGate: "create_and_review_foundry_config_drafts",
      mutatesState: false
    });
    renderSourceLivePage({
      source: openApplySource,
      sourceDetail: { ...sourceDetail, source: openApplySource },
      sourceDetailTab: "connectionSettings",
      sourceType: openApplyType
    });

    const validateButton = Array.from(container?.querySelectorAll("button") ?? [])
      .find((button) => button.textContent === "Validate Action bindings");
    expect(validateButton).toBeTruthy();
    await act(async () => {
      validateButton?.click();
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(dataConnectionClientMock.preflightOpenApplyActionDrafts).toHaveBeenCalledWith({
      projectId: "official-demo-project",
      sourceResourceId: openApplySource.id
    });
    expect(container?.textContent).toContain("Configuration ready");
    expect(container?.textContent).toContain("1 governed Action definition(s)");

    const createButton = Array.from(container?.querySelectorAll("button") ?? [])
      .find((button) => button.textContent === "Create governed Action drafts");
    expect(createButton).toBeTruthy();
    await act(async () => {
      createButton?.click();
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(dataConnectionClientMock.createOpenApplyActionDrafts).toHaveBeenCalledWith({
      projectId: "official-demo-project",
      sourceResourceId: openApplySource.id
    });
    expect(container?.textContent).toContain("Created 1 governed Action draft(s).");
    expect(container?.textContent).toContain("openapply-action-draft-one");
    expect(container?.textContent).toContain("remain inactive");
  });

  it("does not fabricate PostgreSQL configuration save or sync creation", () => {
    sourceLiveControllerMock.mockReturnValueOnce({
      ...defaultSourceLiveController(),
      sourceExploreBlocker: "PostgreSQL connection is unavailable."
    });
    const postgresSource = {
      ...source,
      id: "source-postgres",
      kind: "postgres",
      runtime: "postgres_client",
      status: "blocked",
      name: "PostgreSQL",
      projectBindings: [{
        projectId: "official-demo-project",
        resourceId: "source-postgres",
        resourceType: "data-connection-source",
        origin: "configured_source",
        configurationOwner: "project"
      }]
    } as Source;
    renderSourceLivePage({
      source: postgresSource,
      sourceDetail: { ...sourceDetail, source: postgresSource },
      sourceDetailTab: "connectionSettings"
    });

    expect(container?.textContent).toContain("Connection settings");
    expect(container?.textContent).toContain("PostgreSQL");
    expect(container?.textContent).not.toContain("Source saved");
    expect(container?.textContent).not.toContain("Create sync");
    expect(container?.querySelector('[role="note"]')?.textContent).toContain("Project-managed configuration");
    expect(container?.querySelector('[role="note"]')?.textContent).toContain("Manage permission is required");
  });

  it("shows the same connection-backed explorer empty state for blocked sources", () => {
    sourceLiveControllerMock.mockReturnValue({
      ...defaultSourceLiveController(),
      sourceExploreBlocker: "Windchill connection refused."
    });
    renderSourceLivePage({ sourceDetailTab: "exploreSource" });

    expect(container?.textContent).toContain("Source explorer unavailable");
    expect(container?.textContent).toContain("Windchill connection refused.");
    expect(container?.textContent).toContain("View connection settings");
    expect(container?.textContent).not.toContain("Create sync");
  });

  it("does not present unknown PostgreSQL credential facts while they are loading", () => {
    sourceLiveControllerMock.mockReturnValueOnce({
      ...defaultSourceLiveController(),
      sourceCredentialLoading: true
    });
    const postgresSource = {
      ...source,
      id: "source-postgres-loading",
      kind: "postgres",
      runtime: "postgres_client",
      authMode: "basic",
      name: "PostgreSQL"
    } as Source;
    renderSourceLivePage({
      source: postgresSource,
      sourceDetail: { ...sourceDetail, source: postgresSource },
      sourceDetailTab: "overview"
    });

    const credentialCard = container?.querySelector(".dc-source-credential-card");
    expect(credentialCard?.textContent).toContain("Loading");
    expect(credentialCard?.textContent).not.toContain("Not available");
    expect(credentialCard?.textContent).not.toContain("Not reported");
    expect(credentialCard?.textContent).not.toContain("Not required");
  });

  it("shows source mirror checkpoint state on edit sync rows", async () => {
    renderSourceLivePage();

    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(container?.textContent).toContain("Output dataset");
    expect(container?.textContent).toContain("Windchill documents and content readiness");
    const outputDataset = container?.querySelector('[data-resource-id="ontology/windchill"]');
    expect(outputDataset?.textContent).toBe("Windchill documents and content readiness");
    expect(outputDataset?.getAttribute("title")).toBe("ontology/windchill");
    expect(container?.textContent).not.toContain("ontology/windchill");
    expect(container?.textContent).toContain("Last successful mirror transaction");
    expect(container?.textContent).toContain("Incremental upsert (APPEND)");
    expect(container?.textContent).toContain("Checkpoint cursor");
    expect(container?.textContent).toContain("2026-07-05T16:53:51.695Z");
    expect(container?.textContent).toContain("Checkpoint status");
    expect(container?.textContent).toContain("ready");
  });

  it("distinguishes the last mirror mode from the next run transaction", async () => {
    dataConnectionClientMock.loadAllDataConnectionSourceMirrorCheckpoints.mockResolvedValueOnce({
    ok: true,
    kind: "data_connection_source_mirror_checkpoints",
    generatedAt: "2026-07-05T10:00:00.000Z",
    total: 1,
    items: [{
            checkpointId: "checkpoint-windchill-documents-snapshot",
            mirrorId: "mirror-windchill-documents",
            resourceId: "mirror-output-documents",
            resourceType: "dataset",
            projectId: "official-demo-project",
            sourceId: "source-windchill-wrs-core",
            sourceName: "Windchill WRS/OData",
            mode: "snapshot",
            status: "ready",
            targetDatasetId: "ontology/windchill",
            targetObjectTypeId: "entityset:DocMgmt/Documents",
            checkpoint: "2026-07-05T16:53:51.695Z",
            lastSuccessfulRunId: "run-windchill-documents-snapshot",
            rowsMirrored: 25,
            createdAt: "2026-07-05T10:00:00.000Z",
            updatedAt: "2026-07-05T16:53:51.695Z",
            diagnostics: [],
            provenance: {
                provider: "source_mirror_checkpoint",
                sourceSystem: "PTC Windchill"
            }
        }],
    page: { limit: 100, nextCursor: null }
});
    renderSourceLivePage();

    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(container?.textContent).toContain("Last successful mirror transaction");
    expect(container?.textContent).toContain("Snapshot (SNAPSHOT)");
    expect(container?.textContent).toContain("Next run transaction");
    expect(container?.textContent).toContain("Incremental upsert (APPEND)");
  });

  it("shows mirrored dataset output and opens SQL Studio from a sync row", async () => {
    const onOpenSqlStudio = vi.fn();
    renderSourceLivePage({ onOpenSqlStudio });

    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(container?.textContent).toContain("Mirrored output");
    expect(container?.textContent).toContain("25 mirrored rows");
    expect(container?.textContent).not.toContain("0 mirrored rows");
    expect(container?.textContent).toContain("Output project");
    expect(container?.textContent).toContain("Current Project");
    expect(container?.querySelector('[data-resource-id="ontology/windchill"]')?.textContent)
      .toBe("Windchill documents and content readiness");
    expect(container?.textContent).toContain("entityset:DocMgmt/Documents");
    expect(container?.textContent).toContain("windchill_wrs_core_entityset_docmgmt_documents");

    const syncLayout = container?.querySelector(".dc-source-sync-layout:not(.no-output)");
    expect(syncLayout?.querySelector(".dc-source-sync-checkpoint.with-output")).toBeTruthy();
    expect(syncLayout?.querySelector(".dc-source-sync-details")?.textContent).toContain("Last successful mirror transaction");
    expect(syncLayout?.querySelector(".dc-source-sync-details")?.textContent).toContain("Run sync now");
    expect(syncLayout?.querySelector(".dc-source-sync-details")?.textContent).toContain("Output project");
    expect(syncLayout?.querySelector(".dc-source-sync-details")?.textContent).toContain("Output dataset");
    expect(syncLayout?.querySelector(".dc-source-sync-output")?.textContent).toContain("Mirrored output");

    const mirroredOutput = container?.querySelector(".dc-source-sync-output");
    expect(mirroredOutput?.querySelector(".dc-source-sync-output-header")?.textContent).toContain("Open in SQL Studio");
    expect(mirroredOutput?.querySelector(".dc-source-sync-output-main")?.textContent).not.toContain("Output project");
    expect(mirroredOutput?.querySelector(".dc-source-sync-output-main")?.textContent).not.toContain("Output dataset");
    expect(mirroredOutput?.querySelector(".dc-source-sync-output-main")?.textContent).toContain("Object type");
    expect(mirroredOutput?.querySelector(".dc-source-sync-output-sql")?.textContent).toContain("SQL table");

    const button = Array.from(container?.querySelectorAll("button") ?? [])
      .find((candidate) => candidate.textContent === "Open in SQL Studio");
    expect(button).toBeTruthy();
    await act(async () => {
      button?.click();
      await new Promise((resolve) => setTimeout(resolve, 0));
    });

    expect(onOpenSqlStudio).toHaveBeenCalledWith("windchill_wrs_core_entityset_docmgmt_documents");
  });

  it("aggregates snapshot output rows across a multi-target connector generation", async () => {
    const principalTargets = [
      "entityset:PrincipalMgmt/Users",
      "entityset:PrincipalMgmt/Groups",
      "entityset:PrincipalMgmt/LicenseGroups",
      "entityset:PrincipalMgmt/Principals"
    ];
    const principalCounts = [295, 5, 5, 1];
    const generationAt = "2026-07-05T16:53:51.695Z";
    const principalCheckpoints = principalTargets.map((target, index) => ({
      checkpointId: `checkpoint-principal-${index}:sync-windchill-principal-directory`,
      mirrorId: "mirror-windchill-principal",
      resourceId: "mirror-output-principal",
      resourceType: "dataset",
      projectId: "official-demo-project",
      sourceId: source.id,
      sourceName: source.name,
      mode: "snapshot",
      status: "ready",
      targetDatasetId: `dataset:principal-${index}`,
      targetObjectTypeId: target,
      checkpoint: generationAt,
      lastSuccessfulRunId: `run-principal-${index}`,
      lastSuccessfulRunAt: generationAt,
      rowsMirrored: 1,
      createdAt: generationAt,
      updatedAt: generationAt,
      diagnostics: [],
      provenance: {
        provider: "source_mirror_checkpoint",
        sourceSystem: "PTC Windchill"
      }
    }));
    const principalRows: DataConnectionMirroredDatasetRowRecord[] = principalTargets.flatMap((target, targetIndex) =>
      Array.from({ length: principalCounts[targetIndex] }, (_, rowIndex) => ({
        rowId: `principal-row-${targetIndex}-${rowIndex}`,
        mirrorId: "mirror-windchill-principal",
        resourceId: "mirror-output-principal",
        resourceType: "dataset",
        projectId: "official-demo-project",
        sourceId: source.id,
        sourceInstanceId: `source-instance:${source.id}`,
        sourcePrimaryKey: `${target}-${rowIndex}`,
        targetDatasetId: `dataset:principal-${targetIndex}`,
        targetObjectTypeId: target,
        contentDigest: `principal-content-${targetIndex}-${rowIndex}`,
        payload: { id: `${target}-${rowIndex}` },
        latestEventId: `principal-event-${targetIndex}-${rowIndex}`,
        lastRunId: `run-principal-${targetIndex}`,
        active: true,
        firstSeenAt: generationAt,
        updatedAt: generationAt,
        diagnostics: [],
        provenance: {
          provider: "source_mirror",
          sourceSystem: "PTC Windchill"
        }
      }))
    );
    dataConnectionClientMock.loadAllDataConnectionSourceMirrorCheckpoints.mockResolvedValueOnce({
    ok: true,
    kind: "data_connection_source_mirror_checkpoints",
    generatedAt: generationAt,
    total: principalCheckpoints.length,
    items: principalCheckpoints,
    page: { limit: 100, nextCursor: null }
});
    dataConnectionClientMock.loadAllDataConnectionMirroredDatasetRows.mockResolvedValueOnce({
    ok: true,
    kind: "data_connection_mirrored_dataset_rows",
    generatedAt: generationAt,
    total: principalRows.length,
    summary: { total: principalRows.length, active: principalRows.length, deleted: 0 },
    items: principalRows,
    page: { limit: 100, nextCursor: null }
});
    const principalSync = {
      ...targetSync,
      id: "sync-windchill-principal-directory",
      name: "Windchill principal directory",
      // The live catalog exposes only the required Users target once the
      // connector is ready, while one connector run still materializes all
      // PrincipalMgmt artifacts. The page must follow the current checkpoint
      // generation instead of dropping the optional targets.
      objectRefs: ["entityset:PrincipalMgmt/Users"]
    } satisfies Sync;
    renderSourceLivePage({
      sourceDetail: { ...sourceDetail, syncs: [principalSync] }
    });

    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(container?.textContent).toContain("306 mirrored rows");
    expect(container?.textContent).not.toContain("1 mirrored rows");
  });

  it("exposes checkpoint-bound PostgreSQL table output when the root sync has dynamic object scope", async () => {
    const postgresSourceId = "data-connection-project-one-source-postgres";
    const postgresTarget = "table:public.platform_admin_contact_requests";
    const postgresSyncId = `${postgresSourceId}:sync-postgresql-tables`;
    const postgresSource = {
      ...source,
      id: postgresSourceId,
      kind: "postgresql",
      runtime: "postgres_client",
      system: "PostgreSQL",
      name: "PostgreSQL Runtime Closure",
      syncIds: [postgresSyncId]
    } satisfies Source;
    const postgresSync = {
      ...targetSync,
      id: postgresSyncId,
      sourceId: postgresSourceId,
      connectorSourceId: postgresSourceId,
      connectorSyncId: postgresSyncId,
      name: "PostgreSQL Runtime Closure table snapshots",
      transactionType: "snapshot",
      status: "partial",
      target: "Governed PostgreSQL table snapshots",
      objectRefs: []
    } satisfies Sync;
    dataConnectionClientMock.loadAllDataConnectionSourceMirrorCheckpoints.mockResolvedValueOnce({
    ok: true,
    kind: "data_connection_source_mirror_checkpoints",
    generatedAt: "2026-07-13T06:50:15.163Z",
    total: 1,
    items: [{
            checkpointId: `source-mirror-checkpoint:${postgresSyncId}`,
            mirrorId: "mirror-postgresql-contact-requests",
            resourceId: "mirror-output-postgresql-contact-requests",
            resourceType: "dataset",
            projectId: "official-demo-project",
            sourceId: postgresSourceId,
            sourceName: postgresSource.name,
            mode: "snapshot",
            status: "ready",
            targetDatasetId: "dataset:postgresql-contact-requests",
            targetObjectTypeId: postgresTarget,
            checkpoint: "2026-07-13T06:50:15.163Z",
            lastSuccessfulRunId: "run-postgresql-contact-requests",
            rowsMirrored: 2,
            createdAt: "2026-07-13T06:50:15.163Z",
            updatedAt: "2026-07-13T06:50:15.163Z",
            diagnostics: [],
            provenance: { provider: "source_mirror_checkpoint", sourceSystem: "PostgreSQL" }
        }],
    page: { limit: 100, nextCursor: null }
});
    dataConnectionClientMock.loadAllDataConnectionMirroredDatasetRows.mockResolvedValueOnce({
    ok: true,
    kind: "data_connection_mirrored_dataset_rows",
    generatedAt: "2026-07-13T06:50:15.163Z",
    total: 2,
    summary: { total: 2, active: 2, deleted: 0 },
    items: [0, 1].map((index) => ({
        rowId: `postgres-row-${index}`,
        mirrorId: "mirror-postgresql-contact-requests",
        resourceId: "mirror-output-postgresql-contact-requests",
        resourceType: "dataset",
        projectId: "official-demo-project",
        sourceId: postgresSourceId,
        sourcePrimaryKey: String(index + 1),
        targetDatasetId: "dataset:postgresql-contact-requests",
        targetObjectTypeId: postgresTarget,
        contentDigest: `postgres-content-${index}`,
        payload: { id: index + 1 },
        latestEventId: `postgres-event-${index}`,
        lastRunId: "run-postgresql-contact-requests",
        active: true,
        firstSeenAt: "2026-07-13T06:50:15.163Z",
        updatedAt: "2026-07-13T06:50:15.163Z",
        diagnostics: [],
        provenance: { provider: "source_mirror", sourceSystem: "PostgreSQL" }
    })),
    page: { limit: 100, nextCursor: null }
});
    const onOpenSqlStudio = vi.fn();
    renderSourceLivePage({
      onOpenSqlStudio,
      source: postgresSource,
      sourceDetail: { ...sourceDetail, source: postgresSource, syncs: [postgresSync] }
    });

    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(container?.textContent).toContain("Mirrored output");
    expect(container?.textContent).toContain("2 mirrored rows");
    expect(container?.textContent).toContain(postgresTarget);
    const button = Array.from(container?.querySelectorAll("button") ?? [])
      .find((candidate) => candidate.textContent === "Open in SQL Studio");
    expect(button).toBeTruthy();
    await act(async () => {
      button?.click();
      await Promise.resolve();
    });
    expect(onOpenSqlStudio).toHaveBeenCalledWith(expect.stringContaining("public_platform_admin_contact_requests"));
  });

  it("does not attach historical mirror output to a blocked sync", async () => {
    const blockedSync = {
      ...targetSync,
      status: "blocked",
      objectRefs: [],
      blockers: ["Required Windchill WRS entity sets are unavailable."]
    } satisfies Sync;
    renderSourceLivePage({
      focusedSyncId: blockedSync.id,
      operationLog: [operation()],
      sourceDetail: { ...sourceDetail, syncs: [blockedSync] }
    });

    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(container?.textContent).toContain("Blocked");
    expect(container?.textContent).not.toContain("Mirrored output");
    expect(container?.textContent).not.toContain("Open in SQL Studio");
    expect(container?.textContent).not.toContain("Checkpoint cursor");
    expect(container?.textContent).not.toContain("Target datasets");
    expect(container?.querySelector(".dc-source-sync-layout")?.textContent).not.toContain("Sync completed.");
  });

  it("does not expose SQL for legacy mirror rows without a project resource binding", async () => {
    dataConnectionClientMock.loadAllDataConnectionMirroredDatasetRows.mockResolvedValueOnce({
    ok: true,
    kind: "data_connection_mirrored_dataset_rows",
    generatedAt: "2026-07-05T10:00:00.000Z",
    total: 2,
    summary: { total: 2, active: 2, deleted: 0 },
    items: [{
            rowId: "mirrored-source-coverage-1",
            mirrorId: "mirror-windchill-documents",
            projectId: "official-demo-project",
            sourceId: "source-windchill-wrs-core",
            sourcePrimaryKey: "windchill-source-coverage-1",
            targetDatasetId: "ontology/windchill",
            targetObjectTypeId: "source-windchill-wrs-core",
            contentDigest: "source-coverage-content-digest",
            payload: { Domain: "ChangeMgmt" },
            latestEventId: "source-coverage-event-1",
            lastRunId: "run-windchill-documents",
            active: true,
            firstSeenAt: "2026-07-05T16:53:51.695Z",
            updatedAt: "2026-07-05T16:53:51.695Z",
            diagnostics: [],
            provenance: {
                provider: "source_mirror",
                sourceSystem: "PTC Windchill"
            }
        }, {
            rowId: "mirrored-changeable-1",
            mirrorId: "mirror-windchill-documents",
            projectId: "official-demo-project",
            sourceId: "source-windchill-wrs-core",
            sourcePrimaryKey: "windchill-changeable-1",
            targetDatasetId: "ontology/windchill",
            targetObjectTypeId: "entityset:ChangeMgmt/Changeables",
            contentDigest: "changeable-content-digest",
            payload: { Number: "CHANGEABLE-1" },
            latestEventId: "changeable-event-1",
            lastRunId: "run-windchill-documents",
            active: true,
            firstSeenAt: "2026-07-05T16:53:51.695Z",
            updatedAt: "2026-07-05T16:53:51.695Z",
            diagnostics: [],
            provenance: {
                provider: "source_mirror",
                sourceSystem: "PTC Windchill"
            }
        }],
    page: { limit: 100, nextCursor: null }
});
    renderSourceLivePage({
      sourceDetail: {
        ...sourceDetail,
        syncs: [{
          ...targetSync,
          objectRefs: [
            "entityset:DocMgmt/Documents",
            "entityset:ChangeMgmt/Changeables"
          ]
        }]
      }
    });

    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(container?.querySelector(".dc-source-sync-output")).toBeNull();
    expect(container?.textContent).not.toContain("Open in SQL Studio");
    expect(container?.textContent).not.toContain("windchill_wrs_core_entityset_changemgmt_changeables");
  });

  it("keeps successful checkpoint evidence when row loading fails independently", async () => {
    dataConnectionClientMock.loadAllDataConnectionMirroredDatasetRows.mockRejectedValueOnce(new Error("rows unavailable"));
    renderSourceLivePage();

    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(container?.textContent).not.toContain("Mirrored output");
    expect(container?.textContent).not.toContain("Checkpoints unavailable");
  });

  it("exposes only resource-bound rows owned by the current checkpoint run", async () => {
    const currentRows: DataConnectionMirroredDatasetRowRecord[] = Array.from({ length: 25 }, (_, index) => ({
      rowId: `current-row-${index}`,
      resourceId: "mirror-output-documents",
      resourceType: "dataset",
      mirrorId: "mirror-windchill-documents",
      projectId: "official-demo-project",
      sourceId: "source-windchill-wrs-core",
      sourceInstanceId: "source-instance:source-windchill-wrs-core",
      sourcePrimaryKey: `windchill-document-${index}`,
      targetDatasetId: "ontology/windchill",
      targetObjectTypeId: "entityset:DocMgmt/Documents",
      contentDigest: `current-digest-${index}`,
      payload: { Name: `Document ${index}`, Number: `DOC-${index}` },
      latestEventId: `current-event-${index}`,
      lastRunId: "run-windchill-documents",
      active: true,
      firstSeenAt: "2026-07-05T16:53:51.695Z",
      updatedAt: "2026-07-10T06:24:39.528Z",
      diagnostics: [],
      provenance: { provider: "source_mirror", sourceSystem: "PTC Windchill" }
    }));
    const legacyRows = currentRows.map((row, index) => ({
      ...row,
      rowId: `legacy-row-${index}`,
      resourceId: undefined,
      resourceType: undefined,
      mirrorId: "mirror-windchill-documents",
      contentDigest: `legacy-digest-${index}`,
      latestEventId: `legacy-event-${index}`,
      lastRunId: "legacy-run",
      updatedAt: "2026-07-05T17:17:50.642Z"
    }));
    dataConnectionClientMock.loadAllDataConnectionMirroredDatasetRows.mockResolvedValueOnce({
    ok: true,
    kind: "data_connection_mirrored_dataset_rows",
    generatedAt: "2026-07-10T06:24:39.528Z",
    total: 50,
    summary: { total: 50, active: 50, deleted: 0 },
    items: [...currentRows, ...legacyRows],
    page: { limit: 100, nextCursor: null }
});
    renderSourceLivePage();

    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(container?.textContent).toContain("25 mirrored rows");
    expect(container?.textContent).not.toContain("50 mirrored rows");
  });

  it("loads mirror state from the sync source id instead of a hardcoded connector id", async () => {
    const savedSource = {
      ...source,
      id: "data-connection-project-one-windchill-alpha",
      objectRefs: ["entityset:DocMgmt/Documents"]
    } satisfies Source;
    const savedSync = {
      ...targetSync,
      sourceId: "source-windchill-alpha"
    } satisfies Sync;
    renderSourceLivePage({
      source: savedSource,
      sourceDetail: {
        ...sourceDetail,
        source: savedSource,
        syncs: [savedSync]
      }
    });

    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(dataConnectionClientMock.loadAllDataConnectionMirroredDatasetRows).toHaveBeenCalledWith(expect.objectContaining({
      sourceId: "source-windchill-alpha"
    }), expect.any(AbortSignal));
    expect(dataConnectionClientMock.loadAllDataConnectionSourceMirrorCheckpoints).toHaveBeenCalledWith(expect.objectContaining({
      sourceId: "source-windchill-alpha"
    }), expect.any(AbortSignal));
    expect(dataConnectionClientMock.loadAllDataConnectionMirrorSchemaReviews).toHaveBeenCalledWith(expect.objectContaining({
      sourceId: "source-windchill-alpha"
    }), expect.any(AbortSignal));
    expect(dataConnectionClientMock.loadDataConnectionSourceMirrorHealth).toHaveBeenCalledWith(expect.objectContaining({
      sourceId: "source-windchill-alpha"
    }), expect.any(AbortSignal));
    expect(dataConnectionClientMock.loadAllDataConnectionMirroredDatasetRows).not.toHaveBeenCalledWith(expect.objectContaining({
      sourceId: "source-windchill-wrs-core"
    }));
  });

  it("rotates configured PostgreSQL credentials through schema fields", () => {
    const rotateSourceCredential = vi.fn();
    sourceLiveControllerMock.mockReturnValueOnce({
      ...defaultSourceLiveController(),
      rotateSourceCredential,
      sourceCredential: {
        credentialId: "postgres-credential",
        sourceId: "project-postgres",
        sourceName: "Project PostgreSQL",
        authMode: "basic",
        required: true,
        status: "configured",
        diagnostics: [],
        generatedAt: "2026-07-13T00:00:00.000Z"
      } as DataConnectionSourceCredentialRecord,
      sourceCredentialValues: { username: "reader", password: "rotated-secret" }
    });
    const postgresSource: Source = {
      ...source,
      id: "project-postgres",
      kind: "postgresql",
      runtime: "postgres_client",
      system: "PostgreSQL",
      projectBindings: [{
        projectId: "official-demo-project",
        resourceId: "project-postgres",
        resourceType: "data_connection_source",
        origin: "configured_source"
      }]
    };
    const postgresType: DataConnectionSourceType = {
      id: "postgresql",
      name: "PostgreSQL",
      family: "database",
      status: "generally_available",
      description: "PostgreSQL",
      icon: "database",
      capabilities: ["read"],
      workerSupport: ["foundry_worker"],
      setupRequirements: [],
      configuration: {
        version: "2",
        connectionModes: ["direct"],
        defaultConnectionMode: "direct",
        fields: [],
        credentialModes: [{
          id: "username_password",
          label: "Username and password",
          fields: [
            { key: "username", label: "Username", type: "string", required: true },
            { key: "password", label: "Password", type: "secret", required: true }
          ]
        }]
      }
    };
    renderSourceLivePage({
      source: postgresSource,
      sourceDetail: { ...sourceDetail, source: postgresSource },
      sourceDetailTab: "overview",
      sourceType: postgresType
    });

    const credentialInputs = Array.from(container?.querySelectorAll<HTMLInputElement>(".dc-source-credential-rotate input") ?? []);
    expect(credentialInputs).toHaveLength(2);
    expect(credentialInputs.map((input) => input.placeholder)).toEqual(["Username *", "Password *"]);
    const rotateButton = Array.from(container?.querySelectorAll("button") ?? []).find((button) => button.textContent === "Rotate credential");
    expect(rotateButton?.disabled).toBe(false);
    act(() => rotateButton?.click());
    expect(rotateSourceCredential).toHaveBeenCalledWith({ username: "reader", password: "rotated-secret" });
  });

  it("runs append syncs without sending a client-authored checkpoint cursor", async () => {
    let finishSync: ((completed: boolean) => void) | undefined;
    const onRunSync = vi.fn(() => new Promise<boolean>((resolve) => {
      finishSync = resolve;
    }));
    renderSourceLivePage({ onRunSync });

    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });
    const evidenceCalls = dataConnectionClientMock.loadAllDataConnectionMirroredDatasetRows.mock.calls as unknown;
    const initialEvidenceSignal = (evidenceCalls as [unknown, AbortSignal][])[0]?.[1];

    const button = Array.from(container?.querySelectorAll("button") ?? [])
      .find((candidate) => candidate.textContent === "Run sync now");
    expect(button).toBeTruthy();
    act(() => {
      button?.click();
    });

    expect(onRunSync).toHaveBeenCalledWith(targetSync, {
      transactionType: "append",
      objectRefs: ["entityset:DocMgmt/Documents"]
    });
    await act(async () => {
      finishSync?.(true);
      await Promise.resolve();
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(dataConnectionClientMock.loadAllDataConnectionMirroredDatasetRows).toHaveBeenCalledTimes(2);
    expect(dataConnectionClientMock.loadAllDataConnectionSourceMirrorCheckpoints).toHaveBeenCalledTimes(2);
    expect(dataConnectionClientMock.loadAllDataConnectionMirrorSchemaReviews).toHaveBeenCalledTimes(2);
    expect(initialEvidenceSignal?.aborted).toBe(true);
  });

  it("does not turn snapshot syncs into append requests when a checkpoint exists", async () => {
    const onRunSync = vi.fn(async (
      _sync: Sync,
      _options?: {
        checkpointBefore?: string;
        objectRefs?: string[];
        sourceCursor?: string;
        transactionType?: DataConnectionSyncTransactionType;
      }
    ) => true);
    const snapshotSync = {
      ...targetSync,
      transactionType: "snapshot"
    } satisfies Sync;
    renderSourceLivePage({
      onRunSync,
      sourceDetail: {
        ...sourceDetail,
        syncs: [snapshotSync]
      }
    });

    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });

    const button = Array.from(container?.querySelectorAll("button") ?? [])
      .find((candidate) => candidate.textContent === "Run sync now");
    expect(button).toBeTruthy();
    act(() => {
      button?.click();
    });

    expect(onRunSync).toHaveBeenCalledWith(snapshotSync, {
      transactionType: "snapshot",
      objectRefs: ["entityset:DocMgmt/Documents"]
    });
    expect(onRunSync.mock.calls[0]?.[1]).not.toHaveProperty("checkpointBefore");
    expect(onRunSync.mock.calls[0]?.[1]).not.toHaveProperty("sourceCursor");
  });

  it("approves pending schema reviews from the virtual table view", async () => {
    const review = {
      reviewId: "mirror-schema-review-documents",
      mirrorId: "mirror-windchill-documents",
      runId: "run-windchill-documents",
      projectId: "official-demo-project",
      resourceId: "mirror-output-documents",
      resourceType: "dataset",
      sourceId: "source-windchill-wrs-core",
      sourceName: "Windchill WRS/OData",
      targetDatasetId: "ontology/windchill",
      targetObjectTypeId: "entityset:DocMgmt/Documents",
      schemaDigest: "schema-digest",
      previousSchemaDigest: "previous-schema-digest",
      fieldFingerprint: "field-fingerprint",
      previousFieldFingerprint: "previous-field-fingerprint",
      change: {
        status: "changed",
        changedAt: "2026-07-05T16:53:51.695Z",
        previousFieldFingerprint: "previous-field-fingerprint",
        previousSchemaDigest: "previous-schema-digest",
        addedFields: ["Lifecycle State"],
        removedFields: [],
        changedFields: []
      },
      status: "pending",
      requestedAt: "2026-07-05T16:53:51.695Z",
      evidence: [],
      provenance: {
        provider: "source_mirror_schema_review",
        sourceSystem: "PTC Windchill"
      }
    } as const;
    dataConnectionClientMock.loadAllDataConnectionMirrorSchemaReviews.mockResolvedValueOnce({
    ok: true,
    kind: "data_connection_mirror_schema_reviews",
    generatedAt: "2026-07-05T10:00:00.000Z",
    page: { limit: 30, nextCursor: null },
    summary: {
        total: 1,
        pending: 1,
        approved: 0,
        rejected: 0,
        superseded: 0,
        changed: 1,
        firstSeen: 0
    },
    items: [review]
});
    dataConnectionClientMock.decideDataConnectionMirrorSchemaReview.mockResolvedValueOnce({
      ok: true,
      kind: "data_connection_mirror_schema_review",
      generatedAt: "2026-07-05T10:01:00.000Z",
      review: {
        ...review,
        status: "approved",
        decidedAt: "2026-07-05T10:01:00.000Z"
      }
    });
    renderSourceLivePage({ sourceDetailTab: "virtualTables" });

    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });

    const approveButton = Array.from(container?.querySelectorAll("button") ?? [])
      .find((candidate) => candidate.textContent === "Approve schema");
    expect(approveButton).toBeTruthy();
    act(() => {
      approveButton?.click();
    });

    expect(dataConnectionClientMock.decideDataConnectionMirrorSchemaReview).toHaveBeenCalledWith({
      projectId: "official-demo-project",
      reviewId: "mirror-schema-review-documents",
      decision: "approved",
      reason: "Data Connection schema review approved"
    });
  });

  it("opens SQL Studio from a virtual table group", async () => {
    const onOpenSqlStudio = vi.fn();
    renderSourceLivePage({ onOpenSqlStudio, sourceDetailTab: "virtualTables" });

    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });

    const button = Array.from(container?.querySelectorAll("button") ?? [])
      .find((candidate) => candidate.getAttribute("title") === "windchill_wrs_core_entityset_docmgmt_documents");
    expect(button).toBeTruthy();
    act(() => {
      button?.click();
    });

    expect(onOpenSqlStudio).toHaveBeenCalledWith("windchill_wrs_core_entityset_docmgmt_documents");
  });

  it("labels the PostgreSQL mirror surface as mirrored data instead of claiming CDC or virtual-table support", () => {
    const postgresSource = {
      ...source,
      id: "source-project-postgres",
      name: "Project PostgreSQL",
      kind: "postgresql",
      runtime: "postgres_client",
      system: "PostgreSQL",
      syncIds: []
    } satisfies Source;
    renderSourceLivePage({
      source: postgresSource,
      sourceDetail: {
        ...sourceDetail,
        source: postgresSource,
        syncs: []
      }
    });

    const tabLabels = Array.from(container?.querySelectorAll("nav button") ?? []).map((button) => button.textContent);
    expect(tabLabels).toContain("Mirrored data");
    expect(tabLabels).not.toContain("CDC syncs");
    expect(tabLabels).not.toContain("Virtual tables");
  });

  it("shows every persisted Redis Stream and keeps the source-level create form available", async () => {
    const redisSource = {
      ...source,
      id: "redis-resource",
      name: "Project Redis",
      kind: "redis",
      runtime: "redis_client",
      system: "Redis",
      syncIds: ["orders-sync", "events-sync"]
    } satisfies Source;
    dataConnectionClientMock.loadDataConnectionStreams.mockResolvedValueOnce({
      ok: true,
      kind: "data_connection_streams",
      generatedAt: "2026-07-28T00:00:00.000Z",
      streams: [
        streamDefinition("orders-stream", "orders-sync", "Orders stream", "orders"),
        streamDefinition("events-stream", "events-sync", "Events stream", "events")
      ]
    });

    renderSourceLivePage({
      source: redisSource,
      sourceDetail: {
        ...sourceDetail,
        source: redisSource,
        syncs: [
          streamingSync("orders-sync", "Orders stream"),
          streamingSync("events-sync", "Events stream")
        ]
      }
    });
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(dataConnectionClientMock.loadDataConnectionStreams).toHaveBeenCalledWith(
      "official-demo-project",
      { sourceId: "redis-resource" },
      expect.any(AbortSignal)
    );
    expect(container?.textContent).toContain("Orders stream");
    expect(container?.textContent).toContain("Events stream");
    expect(container?.textContent).toContain("Create Stream");
    expect(container?.textContent).toContain("Healthy");
    expect(container?.textContent).toContain("Active leases");
    expect(container?.textContent).not.toContain("Run sync now");
  });

  it("refreshes recent records together with metrics while a Stream is running", async () => {
    vi.useFakeTimers();
    const redisSource = {
      ...source,
      id: "redis-resource",
      name: "Project Redis",
      kind: "redis",
      runtime: "redis_client",
      system: "Redis",
      syncIds: ["orders-sync"]
    } satisfies Source;
    dataConnectionClientMock.loadDataConnectionStreams.mockResolvedValueOnce({
      ok: true,
      kind: "data_connection_streams",
      generatedAt: "2026-07-28T00:00:00.000Z",
      streams: [streamDefinition("orders-stream", "orders-sync", "Orders stream", "orders")]
    });
    dataConnectionClientMock.loadDataConnectionStreamMetrics.mockResolvedValue({
      ok: true,
      kind: "data_connection_stream_worker_metrics",
      generatedAt: "2026-07-28T00:00:00.000Z",
      projectId: "official-demo-project",
      streamId: "orders-stream",
      status: "running",
      messagesRead: 1,
      messagesCommitted: 1,
      messagesAcknowledged: 1,
      retries: 0,
      consecutiveFailures: 0,
      totalFailures: 0
    });

    renderSourceLivePage({
      source: redisSource,
      sourceDetail: {
        ...sourceDetail,
        source: redisSource,
        syncs: [streamingSync("orders-sync", "Orders stream")]
      }
    });
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
      await Promise.resolve();
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(5_000);
    });

    expect(dataConnectionClientMock.loadDataConnectionStreamMetrics).toHaveBeenCalledTimes(2);
    expect(dataConnectionClientMock.loadDataConnectionStreamRecords).toHaveBeenCalledTimes(2);
    expect(dataConnectionClientMock.loadDataConnectionStreamHealth).toHaveBeenCalledTimes(2);
    expect(dataConnectionClientMock.loadDataConnectionStreamAlerts).toHaveBeenCalledTimes(2);
    expect(dataConnectionClientMock.loadDataConnectionStreamArchives).toHaveBeenCalledTimes(2);
  });
});

function renderSourceLivePage({
  focusedSyncId = targetSync.id,
  operationLog = [],
  onOpenSqlStudio = vi.fn(),
  onRunSync = vi.fn(async () => true),
  onTestSource = vi.fn(),
  source: pageSource = source,
  sourceType,
  sourceDetail: pageSourceDetail = sourceDetail,
  sourceDetailTab = "editSyncs",
  sourceTestPending = false,
  syncRunPending = false,
  syncRunPendingIds = new Set(),
  syncRunProgressById = new Map()
}: {
  focusedSyncId?: string | null;
  operationLog?: OperationRecord[];
  onOpenSqlStudio?: (tableId?: string) => void;
  onRunSync?: (sync: Sync, options?: {
    checkpointBefore?: string;
    objectRefs?: string[];
    sourceCursor?: string;
    transactionType?: "append" | "snapshot" | "update";
  }) => Promise<boolean>;
  onTestSource?: (source: Source) => void;
  source?: Source;
  sourceType?: DataConnectionSourceType;
  sourceDetail?: ActiveSourceDetailPanelData;
  sourceDetailTab?: SourceDetailTab;
  sourceTestPending?: boolean;
  syncRunPending?: boolean;
  syncRunPendingIds?: ReadonlySet<string>;
  syncRunProgressById?: ReadonlyMap<string, {
    stage: "planning" | "running";
    step: number;
    totalSteps: number;
  }>;
} = {}) {
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  act(() => {
    root?.render(
      <I18nProvider value={createI18n("en-US")}>
        <SourceLivePage
          focusedSyncId={focusedSyncId}
          operationLog={operationLog}
          preview={null}
          projectContext={{
            id: "official-demo-project",
            kind: "project",
            name: "Current Project",
            portfolio: "Current Projects",
            role: "owner",
            icon: "folder-close"
          }}
          projectId="official-demo-project"
          source={pageSource}
          sourceType={sourceType}
          sourceDetail={pageSourceDetail}
          sourceDetailTab={sourceDetailTab}
          sourceTestPending={sourceTestPending}
          syncRunPending={syncRunPending}
          syncRunPendingIds={syncRunPendingIds}
          syncRunProgressById={syncRunProgressById}
          onApproveWriteBackProposal={vi.fn()}
          onBackToSources={vi.fn()}
          onClearOperations={vi.fn()}
          onDrainWriteBackProposals={vi.fn()}
          onExecuteWriteBackProposal={vi.fn()}
          onOpenPlanner={vi.fn()}
          onPlanWriteBack={vi.fn()}
          onRefreshWriteBackProposals={vi.fn()}
          onRejectWriteBackProposal={vi.fn()}
          onReconcileWriteBackProposal={vi.fn()}
          onRunSync={onRunSync}
          onOpenSqlStudio={onOpenSqlStudio}
          onSourceDetailTabChange={vi.fn()}
          onStartPipelining={vi.fn()}
          onTestSource={onTestSource}
          writeBackProposalLoading={false}
          writeBackProposalPendingIds={new Set()}
          writeBackProposalSummary={{
            approved: 0,
            editedResolutions: 0,
            executed: 0,
            failed: 0,
            fieldConflicts: 0,
            rejected: 0,
            review: 0,
            runnable: 0,
            waitingRetry: 0,
            total: 0
          }}
          writeBackProposals={[]}
        />
      </I18nProvider>
    );
  });
}

function operation(): OperationRecord {
  return {
    id: "operation-sync-run",
    title: "Run sync",
    target: "Windchill documents and content readiness",
    status: "completed",
    detail: "Sync completed.",
    createdAt: "10:30",
    icon: "clipboard",
    badge: "Completed"
  };
}

function streamDefinition(
  streamId: string,
  syncId: string,
  name: string,
  streamKey: string
) {
  return {
    streamId,
    projectId: "official-demo-project",
    resourceId: `${streamId}-resource`,
    sourceId: "redis-resource",
    syncId,
    sourceBinding: {
      kind: "redis_stream" as const,
      streamKey,
      consumerGroup: "foundry"
    },
    name,
    status: "configured" as const,
    partitionCount: 1,
    compression: "none" as const,
    schemaMode: "explicit" as const,
    schemaDigest: `${streamId}-schema`,
    schema: [{ name: "id", type: "string", nullable: false }],
    hotRetentionSeconds: 3600,
    createdAt: "2026-07-28T00:00:00.000Z",
    updatedAt: "2026-07-28T00:00:00.000Z"
  };
}

function streamingSync(id: string, name: string): Sync {
  return {
    id,
    sourceId: "redis-resource",
    name,
    mode: "streaming",
    transactionType: "append",
    status: "partial",
    target: name,
    materializationTarget: {
      kind: "stream",
      resourceId: `${id}-resource`,
      displayName: name,
      projectId: "official-demo-project"
    },
    description: "Continuous ingestion into a governed project Stream.",
    schedule: "Continuous",
    tools: ["stream.start", "stream.pause", "stream.resume", "stream.stop"],
    blockers: []
  };
}

const source = {
  id: "source-windchill-wrs-core",
  name: "Windchill WRS/OData",
  kind: "windchill_wrs",
  status: "ready",
  runtime: "external_http",
  system: "PTC Windchill",
  description: "Windchill connector source",
  owner: "platform",
  authMode: "basic",
  ontologyDataSources: [],
  capabilities: [],
  syncIds: ["sync-windchill-documents-content"],
  agentIds: [],
  webhookIds: [],
  health: {
    configured: true,
    diagnostics: []
  }
} satisfies Source;

const targetSync = {
  id: "sync-windchill-documents-content",
  sourceId: source.id,
  name: "Windchill documents and content readiness",
  mode: "batch",
  transactionType: "append",
  status: "partial",
  target: "WTDocument metadata and primary-content readiness",
  description: "Document content readiness",
  schedule: "on demand",
  rows: 42,
  tools: ["sync.run"],
  blockers: [],
  objectRefs: ["domain:DocMgmt", "entityset:DocMgmt/Documents", "entityset:DocMgmt/DocumentContents"],
  readiness: {
    requiredObjectRefs: ["entityset:DocMgmt/Documents", "entityset:DocMgmt/DocumentContents"],
    availableObjectRefs: ["entityset:DocMgmt/Documents"],
    missingObjectRefs: ["entityset:DocMgmt/DocumentContents"],
    unknownDomains: []
  }
} satisfies Sync;

const sourceDetail = {
  source,
  syncs: [targetSync],
  agents: [],
  webhooks: [],
  rows: [],
  capabilities: [],
  ontologyDataSources: [],
  projectBindings: [],
  diagnostics: [],
  relationCount: 0
} satisfies ActiveSourceDetailPanelData;

function defaultSourceLiveController() {
  return {
    closeSyncNotification: vi.fn(),
    runSelectedResourceSyncs: vi.fn(),
    sourceExploreBlocker: null as string | null,
    previewExploreResource: vi.fn(),
    previewResource: null,
    previewResourceId: null,
    resourceFilter: "",
    resourceDiscoveryFailed: false,
    resourceDiscoveryLoading: false,
    resourcePreview: null,
    resourcePreviewFailed: false,
    resourcePreviewLoading: false,
    resources: [],
    reloadSourceCredential: vi.fn(),
    rotateSourceCredential: vi.fn(),
    saveDiscoveredSource: vi.fn(),
    saveResourceFailedIds: new Set(),
    savedResourceIds: new Set(),
    savingResourceIds: new Set(),
    saveSyncConfiguration: vi.fn(),
    runSyncConfiguration: vi.fn(),
    selectSyncTransactionType: vi.fn(),
    selectedResourceIds: new Set(),
    selectedResources: [],
    selectedSyncContracts: [],
    selectedSyncRunFailed: false,
    selectedSyncRunSummary: null,
    sourceRoot: "Windchill",
    sourceCredential: null as DataConnectionSourceCredentialRecord | null,
    sourceCredentialFailed: false,
    sourceCredentialLoading: false,
    sourceCredentialRotateFailed: false,
    sourceCredentialRotating: false,
    sourceCredentialValue: "",
    sourceCredentialValues: {},
    syncCreationRunning: false,
    syncPaneOpen: false,
    syncPaneResources: [],
    toggleResource: vi.fn(),
    visibleResources: [],
    setResourceFilter: vi.fn(),
    setSourceCredentialValue: vi.fn(),
    setSourceCredentialValues: vi.fn(),
    setSyncPaneOpen: vi.fn()
  };
}
