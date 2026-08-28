// @vitest-environment happy-dom

import { act } from "react";
import type { ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { DataConnectionMirrorSchemaReviewRecord } from "#shared/data-connection";
import { createI18n } from "../../../../i18n";
import { SourceLiveVirtualTables } from "./SourceLiveVirtualTables";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

vi.mock("@blueprintjs/core", () => ({
  Button: ({ disabled, onClick, text }: {
    disabled?: boolean;
    loading?: boolean;
    onClick?: () => void;
    small?: boolean;
    text?: string;
  }) => <button disabled={disabled} onClick={onClick} type="button">{text}</button>,
  HTMLTable: ({ children }: { children: ReactNode }) => <table>{children}</table>,
  Icon: ({ icon }: { icon: string }) => <span>{icon}</span>,
  Tag: ({ children }: { children: ReactNode }) => <span>{children}</span>
}));

const mounted: Array<() => void> = [];

afterEach(() => {
  for (const unmount of mounted.splice(0)) unmount();
});

describe("SourceLiveVirtualTables schema governance", () => {
  it("keeps a first-publish schema review actionable when governance has blocked every mirror row", () => {
    const container = document.createElement("div");
    const root = createRoot(container);
    const review = pendingReview();
    const onDecideSchemaReview = vi.fn();
    document.body.append(container);

    act(() => {
      root.render(
        <SourceLiveVirtualTables
          failed={false}
          i18n={createI18n("en-US")}
          loading={false}
          onDecideSchemaReview={onDecideSchemaReview}
          onRefresh={vi.fn()}
          rows={[]}
          schemaReviews={[review]}
          totalActiveRows={0}
        />
      );
    });
    mounted.push(() => {
      act(() => root.unmount());
      container.remove();
    });

    expect(container.textContent).toContain("Schema review outside loaded tables");
    expect(container.textContent).toContain("No mirrored rows");
    const approve = Array.from(container.querySelectorAll("button"))
      .find((button) => button.textContent === "Approve schema");
    const reject = Array.from(container.querySelectorAll("button"))
      .find((button) => button.textContent === "Reject");
    expect(approve).toBeTruthy();
    expect(reject).toBeTruthy();

    act(() => approve?.click());
    expect(onDecideSchemaReview).toHaveBeenCalledWith(review, "approved");
  });
});

function pendingReview(): DataConnectionMirrorSchemaReviewRecord {
  return {
    reviewId: "review-windchill-parts-first-publish",
    mirrorId: "source-mirror-windchill-parts",
    runId: "run-windchill-parts",
    projectId: "project-singapore-maritime-operations-english-86949451",
    sourceId: "source-windchill-wrs-core",
    sourceName: "Windchill WRS/OData",
    targetDatasetId: "dataset-windchill-parts",
    targetObjectTypeId: "entityset:ProdMgmt/Parts",
    schemaDigest: "schema-current",
    previousSchemaDigest: "schema-previous",
    fieldFingerprint: "fields-current",
    previousFieldFingerprint: "fields-previous",
    change: {
      status: "changed",
      changedAt: "2026-08-01T17:10:07.385Z",
      previousFieldFingerprint: "fields-previous",
      previousSchemaDigest: "schema-previous",
      addedFields: ["entityset:ProdMgmt/Parts.Number"],
      removedFields: [],
      changedFields: []
    },
    status: "pending",
    requestedAt: "2026-08-01T17:10:07.385Z",
    evidence: [],
    provenance: {
      provider: "source_mirror_schema_review",
      sourceSystem: "PTC Windchill"
    }
  };
}
