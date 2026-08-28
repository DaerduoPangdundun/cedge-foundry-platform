// @vitest-environment happy-dom

import { createRoot } from "react-dom/client";
import { act } from "react";
import type { ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type {
  DataConnectionMirrorSchemaReviewRecord,
  DataConnectionMirroredDatasetRowRecord,
  DataConnectionSourceMirrorCheckpointRecord
} from "#shared/data-connection";
import { createI18n } from "../../../../i18n";
import { SourceLiveVirtualTables } from "./SourceLiveVirtualTables";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

vi.mock("@blueprintjs/core", () => ({
  Button: ({
    disabled,
    loading,
    onClick,
    text,
    title
  }: {
    disabled?: boolean;
    loading?: boolean;
    onClick?: () => void;
    small?: boolean;
    text?: string;
    title?: string;
  }) => <button data-loading={loading ? "true" : undefined} disabled={disabled} onClick={onClick} title={title} type="button">{text}</button>,
  HTMLTable: ({ children }: { children: ReactNode }) => <table>{children}</table>,
  Icon: ({ icon }: { icon: string }) => <span>{icon}</span>,
  Tag: ({ children }: { children: ReactNode }) => <span>{children}</span>
}));

const mounted: Array<{ remove: () => void }> = [];

afterEach(() => {
  for (const item of mounted.splice(0)) item.remove();
});

describe("SourceLiveVirtualTables", () => {
  it("shows a verified PostgreSQL CDC capability separately from recorded mirror history", () => {
    const container = document.createElement("div");
    document.body.append(container);
    const root = createRoot(container);
    act(() => {
      root.render(
        <SourceLiveVirtualTables
          currentMirrorModes={["snapshot", "cdc"]}
          failed={false}
          checkpoints={[sourceMirrorCheckpoint({ mode: "snapshot", rowsMirrored: 2 })]}
          i18n={createI18n("en-US")}
          loading={false}
          onRefresh={vi.fn()}
          rows={[mirroredRow({ targetObjectTypeId: "table:public.example" })]}
        />
      );
    });
    mounted.push({
      remove: () => {
        act(() => root.unmount());
        container.remove();
      }
    });

    expect(container.textContent).toContain("Current mirror capabilitySnapshot (SNAPSHOT), CDC");
    expect(container.textContent).toContain("Recorded mirror modesSnapshot (SNAPSHOT)");
  });

  it("labels proven Windchill polling as incremental upsert and exposes its delete boundary", () => {
    const container = document.createElement("div");
    document.body.append(container);
    const root = createRoot(container);
    act(() => {
      root.render(
        <SourceLiveVirtualTables
          currentMirrorModes={["snapshot", "incremental"]}
          failed={false}
          checkpoints={[sourceMirrorCheckpoint({ mode: "incremental", rowsMirrored: 2 })]}
          i18n={createI18n("en-US")}
          loading={false}
          onRefresh={vi.fn()}
          rows={[mirroredRow({ targetObjectTypeId: "entityset:ProdMgmt/Parts" })]}
        />
      );
    });
    mounted.push({
      remove: () => {
        act(() => root.unmount());
        container.remove();
      }
    });

    expect(container.textContent).toContain("Current mirror capabilitySnapshot (SNAPSHOT), Incremental upsert (APPEND)");
    expect(container.textContent).toContain("Recorded mirror modesIncremental upsert (APPEND)");
    expect(container.textContent).toContain("Incremental semantics");
    expect(container.textContent).toContain("insert/update attribution is unknown and deletes require snapshot reconciliation");
    expect(container.textContent).not.toContain("CDC");
  });

  it("does not label snapshot checkpoints as incremental transactions", () => {
    const container = document.createElement("div");
    document.body.append(container);
    const root = createRoot(container);
    act(() => {
      root.render(
        <SourceLiveVirtualTables
          currentMirrorModes={["snapshot"]}
          failed={false}
          checkpoints={[sourceMirrorCheckpoint({ mode: "snapshot", rowsMirrored: 2 })]}
          i18n={createI18n("en-US")}
          loading={false}
          onRefresh={vi.fn()}
          rows={[mirroredRow({ targetObjectTypeId: "table:public.example" })]}
        />
      );
    });
    mounted.push({
      remove: () => {
        act(() => root.unmount());
        container.remove();
      }
    });

    expect(container.textContent).toContain("Snapshot (SNAPSHOT)");
    expect(container.textContent).toContain("Current mirror capability");
    expect(container.textContent).toContain("Recorded mirror modes");
    expect(container.textContent).not.toContain("Latest recorded append rows");
    expect(container.textContent).not.toContain("Next incremental run");
  });

  it("renders active mirrored rows grouped by object type", () => {
    const container = document.createElement("div");
    const onOpenSqlTable = vi.fn();
    document.body.append(container);
    const root = createRoot(container);
    act(() => {
      root.render(
        <SourceLiveVirtualTables
          currentMirrorModes={["snapshot"]}
          failed={false}
          checkpoints={[sourceMirrorCheckpoint({
            checkpoint: "2026-07-05T16:52:00.000Z",
            mode: "append",
            nextRunAt: "2026-07-05T17:52:00.000Z",
            rowsMirrored: 0,
            status: "ready",
            targetObjectTypeId: "entityset:ProdMgmt/Parts"
          })]}
          i18n={createI18n("en-US")}
          loading={false}
          onOpenSqlTable={onOpenSqlTable}
          onRefresh={vi.fn()}
          outputProjectLabel="Current Project"
          outputProjectTitle="/Current Projects/Current Project (project-current)"
          rows={[
            mirroredRow({
              rowId: "row-part-1",
              sourcePrimaryKey: "OR:wt.part.WTPart:1",
              targetObjectTypeId: "entityset:ProdMgmt/Parts",
              payload: {
                Number: "0000000001",
                Name: "Actuator"
              }
            }),
            mirroredRow({
              rowId: "row-user-1",
              sourcePrimaryKey: "OR:wt.org.WTUser:1",
              targetObjectTypeId: "entityset:PrincipalMgmt/Users",
              payload: {
                Name: "Administrator"
              }
            })
          ]}
          schemaReviews={[schemaReview({
            targetObjectTypeId: "entityset:ProdMgmt/Parts"
          })]}
          totalActiveRows={219}
        />
      );
    });
    mounted.push({
      remove: () => {
        act(() => root.unmount());
        container.remove();
      }
    });

    expect(container.textContent).toContain("2 loaded rows");
    expect(container.textContent).toContain("219 total active rows");
    expect(container.textContent).toContain("Output project");
    expect(container.textContent).toContain("Current Project");
    expect(container.textContent).toContain("entityset:ProdMgmt/Parts");
    expect(container.textContent).toContain("entityset:PrincipalMgmt/Users");
    expect(container.textContent).toContain("windchill_wrs_core_entityset_prodmgmt_parts");
    expect(container.textContent).toContain("1 pending schema reviews");
    expect(container.textContent).toContain("Schema review pending");
    expect(container.textContent).toContain("Added: Lifecycle State, Classification");
    expect(container.textContent).toContain("Removed: Legacy State");
    expect(container.textContent).toContain("Changed: Modified At");
    expect(container.textContent).toContain("Actuator");
    expect(container.textContent).toContain("Administrator");
    expect(container.textContent).toContain("1 checkpoints");
    expect(container.textContent).toContain("Current mirror capabilitySnapshot (SNAPSHOT)");
    expect(container.textContent).toContain("Recorded mirror modesAppend (APPEND)");
    expect(container.textContent).toContain("Append (APPEND)");
    expect(container.textContent).toContain("2026-07-05T16:52:00.000Z");
    expect(container.textContent).toContain("Latest recorded append rows");
    expect(container.textContent).toContain("0 new rows; 219 active rows remain available");
    expect(container.textContent).not.toContain("Next incremental run");
    expect(container.textContent).toContain("Ready");

    const sqlButton = Array.from(container.querySelectorAll("button"))
      .find((button) => button.title === "windchill_wrs_core_entityset_prodmgmt_parts");
    expect(sqlButton).toBeTruthy();
    act(() => {
      sqlButton?.click();
    });
    expect(onOpenSqlTable).toHaveBeenCalledWith("windchill_wrs_core_entityset_prodmgmt_parts");
  });

  it("filters mirrored rows to the selected connector scope", () => {
    const container = document.createElement("div");
    document.body.append(container);
    const root = createRoot(container);
    act(() => {
      root.render(
        <SourceLiveVirtualTables
          failed={false}
          i18n={createI18n("en-US")}
          loading={false}
          onRefresh={vi.fn()}
          rows={[
            mirroredRow({
              rowId: "row-part-1",
              sourcePrimaryKey: "OR:wt.part.WTPart:1",
              targetObjectTypeId: "entityset:ProdMgmt/Parts",
              payload: { Name: "Actuator" }
            }),
            mirroredRow({
              rowId: "row-user-1",
              sourcePrimaryKey: "OR:wt.org.WTUser:1",
              targetObjectTypeId: "entityset:PrincipalMgmt/Users",
              payload: { Name: "Administrator" }
            })
          ]}
          schemaReviews={[schemaReview({
            reviewId: "review-part",
            targetObjectTypeId: "entityset:ProdMgmt/Parts"
          })]}
          scopeLabels={["entityset:PrincipalMgmt/Users"]}
          targetObjectTypeIds={["entityset:PrincipalMgmt/Users"]}
        />
      );
    });
    mounted.push({
      remove: () => {
        act(() => root.unmount());
        container.remove();
      }
    });

    expect(container.textContent).toContain("entityset:PrincipalMgmt/Users");
    expect(container.textContent).toContain("Administrator");
    expect(container.textContent).not.toContain("Actuator");
    expect(container.textContent).not.toContain("Schema review pending");
  });

  it("renders only the latest active version of each logical source row", () => {
    const container = document.createElement("div");
    document.body.append(container);
    const root = createRoot(container);
    act(() => {
      root.render(
        <SourceLiveVirtualTables
          failed={false}
          i18n={createI18n("en-US")}
          loading={false}
          onRefresh={vi.fn()}
          rows={[
            mirroredRow({
              rowId: "row-part-old",
              latestEventId: "event-old",
              sourcePrimaryKey: "OR:wt.part.WTPart:1",
              targetObjectTypeId: "entityset:ProdMgmt/Parts",
              updatedAt: "2026-07-09T00:00:00.000Z",
              payload: { Name: "Old actuator" }
            }),
            mirroredRow({
              rowId: "row-part-current",
              latestEventId: "event-current",
              sourcePrimaryKey: "OR:wt.part.WTPart:1",
              targetObjectTypeId: "entityset:ProdMgmt/Parts",
              updatedAt: "2026-07-10T00:00:00.000Z",
              payload: { Name: "Current actuator" }
            })
          ]}
          totalActiveRows={1}
        />
      );
    });
    mounted.push({
      remove: () => {
        act(() => root.unmount());
        container.remove();
      }
    });

    expect(container.textContent).toContain("1 loaded rows");
    expect(container.textContent).toContain("1 total active rows");
    expect(container.textContent).toContain("Current actuator");
    expect(container.textContent).not.toContain("Old actuator");
  });

  it("does not report schema as published while schema reviews are loading", () => {
    const container = document.createElement("div");
    document.body.append(container);
    const root = createRoot(container);
    act(() => {
      root.render(
        <SourceLiveVirtualTables
          failed={false}
          i18n={createI18n("en-US")}
          loading={false}
          onRefresh={vi.fn()}
          rows={[mirroredRow({
            rowId: "row-part-1",
            sourcePrimaryKey: "OR:wt.part.WTPart:1",
            targetObjectTypeId: "entityset:ProdMgmt/Parts",
            payload: { Name: "Actuator" }
          })]}
          schemaReviewsLoading
        />
      );
    });
    mounted.push({
      remove: () => {
        act(() => root.unmount());
        container.remove();
      }
    });

    expect(container.textContent).toContain("Loading");
    expect(container.textContent).not.toContain("Schema published");
  });

  it("emits schema review decisions for pending reviews", () => {
    const container = document.createElement("div");
    const onDecideSchemaReview = vi.fn();
    document.body.append(container);
    const root = createRoot(container);
    const review = schemaReview({
      reviewId: "review-parts",
      targetObjectTypeId: "entityset:ProdMgmt/Parts"
    });
    act(() => {
      root.render(
        <SourceLiveVirtualTables
          failed={false}
          i18n={createI18n("en-US")}
          loading={false}
          onDecideSchemaReview={onDecideSchemaReview}
          onRefresh={vi.fn()}
          rows={[mirroredRow({
            rowId: "row-part-1",
            sourcePrimaryKey: "OR:wt.part.WTPart:1",
            targetObjectTypeId: "entityset:ProdMgmt/Parts",
            payload: { Name: "Actuator" }
          })]}
          schemaReviews={[review]}
        />
      );
    });
    mounted.push({
      remove: () => {
        act(() => root.unmount());
        container.remove();
      }
    });

    const approveButton = Array.from(container.querySelectorAll("button"))
      .find((button) => button.textContent === "Approve schema");
    expect(approveButton).toBeTruthy();
    act(() => {
      approveButton?.click();
    });

    expect(onDecideSchemaReview).toHaveBeenCalledWith(review, "approved");
  });

  it("does not attach a cross-object schema review to a stale target virtual table", () => {
    const container = document.createElement("div");
    const onDecideSchemaReview = vi.fn();
    document.body.append(container);
    const root = createRoot(container);
    const review = schemaReview({
      reviewId: "review-parts-profile",
      targetObjectTypeId: "entityset:ProdMgmt/Parts",
      change: {
        status: "changed",
        changedAt: "2026-07-10T06:24:00.000Z",
        previousFieldFingerprint: "previous-field-fingerprint",
        addedFields: [
          "entityset:ProdMgmt/PartAlternates.Name",
          "entityset:ProdMgmt/PartAlternates.Number"
        ],
        removedFields: [],
        changedFields: []
      }
    });
    act(() => {
      root.render(
        <SourceLiveVirtualTables
          failed={false}
          i18n={createI18n("en-US")}
          loading={false}
          onDecideSchemaReview={onDecideSchemaReview}
          onRefresh={vi.fn()}
          rows={[mirroredRow({
            rowId: "row-part-1",
            sourcePrimaryKey: "OR:wt.part.WTPart:1",
            targetObjectTypeId: "entityset:ProdMgmt/Parts",
            payload: { Name: "Actuator" }
          })]}
          schemaReviews={[review]}
        />
      );
    });
    mounted.push({
      remove: () => {
        act(() => root.unmount());
        container.remove();
      }
    });

    const partsGroup = Array.from(container.querySelectorAll(".dc-virtual-table-group"))
      .find((group) => group.textContent?.includes("entityset:ProdMgmt/Parts"));
    const unassignedReview = container.querySelector(".dc-virtual-table-schema-review-unassigned");
    expect(partsGroup?.textContent).toContain("Published");
    expect(partsGroup?.textContent).not.toContain("Schema review pending");
    expect(unassignedReview?.textContent).toContain("Schema review outside loaded tables");
    expect(unassignedReview?.textContent).toContain("entityset:ProdMgmt/PartAlternates.Name");

    const approveButton = Array.from(unassignedReview?.querySelectorAll("button") ?? [])
      .find((button) => button.textContent === "Approve schema");
    act(() => approveButton?.click());
    expect(onDecideSchemaReview).toHaveBeenCalledWith(review, "approved");
  });
});

function mirroredRow(overrides: Partial<DataConnectionMirroredDatasetRowRecord>): DataConnectionMirroredDatasetRowRecord {
  return {
    rowId: "row",
    mirrorId: "source-mirror-demo",
    projectId: "official-demo-project",
    sourceId: "source-windchill-wrs-core",
    sourcePrimaryKey: "pk",
    targetDatasetId: "ontology/windchill",
    contentDigest: "digest",
    payload: {},
    latestEventId: "event",
    lastRunId: "run",
    active: true,
    firstSeenAt: "2026-06-27T00:00:00.000Z",
    updatedAt: "2026-06-27T00:00:01.000Z",
    diagnostics: [],
    provenance: {
      provider: "source_mirror",
      sourceSystem: "PTC Windchill"
    },
    ...overrides
  };
}

function schemaReview(overrides: Partial<DataConnectionMirrorSchemaReviewRecord>): DataConnectionMirrorSchemaReviewRecord {
  return {
    reviewId: "review",
    mirrorId: "source-mirror-demo",
    runId: "run",
    projectId: "official-demo-project",
    sourceId: "source-windchill-wrs-core",
    sourceName: "Windchill WRS/OData",
    targetDatasetId: "ontology/windchill",
    targetObjectTypeId: "entityset:ProdMgmt/Parts",
    schemaDigest: "schema-digest",
    previousSchemaDigest: "previous-schema-digest",
    fieldFingerprint: "field-fingerprint",
    previousFieldFingerprint: "previous-field-fingerprint",
    change: {
      status: "changed",
      changedAt: "2026-06-27T00:00:00.000Z",
      previousFieldFingerprint: "previous-field-fingerprint",
      previousSchemaDigest: "previous-schema-digest",
      addedFields: ["Lifecycle State", "Classification"],
      removedFields: ["Legacy State"],
      changedFields: ["Modified At"]
    },
    status: "pending",
    requestedAt: "2026-06-27T00:00:00.000Z",
    evidence: [],
    provenance: {
      provider: "source_mirror_schema_review",
      sourceSystem: "PTC Windchill"
    },
    ...overrides
  };
}

function sourceMirrorCheckpoint(
  overrides: Partial<DataConnectionSourceMirrorCheckpointRecord>
): DataConnectionSourceMirrorCheckpointRecord {
  return {
    checkpointId: "checkpoint",
    mirrorId: "source-mirror-demo",
    projectId: "official-demo-project",
    sourceId: "source-windchill-wrs-core",
    sourceName: "Windchill WRS/OData",
    mode: "snapshot",
    status: "ready",
    targetDatasetId: "ontology/windchill",
    checkpoint: "cursor",
    createdAt: "2026-06-27T00:00:00.000Z",
    updatedAt: "2026-06-27T00:00:01.000Z",
    diagnostics: [],
    provenance: {
      provider: "source_mirror_checkpoint",
      sourceSystem: "PTC Windchill"
    },
    ...overrides
  };
}
