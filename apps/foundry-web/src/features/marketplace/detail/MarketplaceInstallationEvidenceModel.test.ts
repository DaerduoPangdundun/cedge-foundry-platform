import { describe, expect, it } from "vitest";
import type { MarketplaceInstallation } from "../../../shared/types";
import {
  marketplaceInstallationEvidenceSummary,
  marketplaceInstallationResourceIntent,
} from "./MarketplaceInstallationEvidenceModel";

describe("MarketplaceInstallationEvidenceModel", () => {
  it("separates materialized resources, metadata references, governance, and transaction evidence", () => {
    const summary = marketplaceInstallationEvidenceSummary({
      installationId: "installation-1",
      productId: "starter",
      productName: "Starter",
      version: "1.0.0",
      projectId: "project-1",
      projectName: "Project",
      status: "installed",
      installedAt: "2026-08-23T00:00:00.000Z",
      installedBy: "tester",
      inputValues: { targetProject: "project-1", source: "local" },
      generatedDraftIds: ["draft-1", "draft-2"],
      resourceStates: [
        { resourceKey: "ontology_object_type:Asset", kind: "ontology_object_type", resourceId: "Asset", status: "materialized" },
        { resourceKey: "toolbox:core", kind: "toolbox", resourceId: "core", status: "metadata_only" },
        { resourceKey: "scenario:smoke", kind: "scenario", resourceId: "smoke", status: "pending" },
      ],
      activation: {
        mode: "immediate",
        status: "pending_runtime_activation",
        activeDraftIds: ["draft-1"],
        pendingDraftIds: ["draft-2"],
        failedDraftIds: [],
        drafts: [],
        runtime: { status: "not_required", capabilityIds: [], reason: "No runtime plugin." },
      },
      resourceTransaction: {
        protocolVersion: "marketplace-resource-installation-v1",
        transactionId: "transaction-1",
        status: "committed",
        attempt: 1,
        preparedAt: "2026-08-23T00:00:00.000Z",
        updatedAt: "2026-08-23T00:01:00.000Z",
        operationCount: 2,
        externalArtifacts: [],
      },
    } satisfies MarketplaceInstallation);

    expect(summary).toEqual({
      activeDrafts: 1,
      attention: 1,
      governedDrafts: 2,
      inputCount: 2,
      materialized: 1,
      pendingDrafts: 1,
      references: 1,
      resources: 3,
      transactionStatus: "committed",
    });
  });

  it("maps resource outcomes to stable visual intent", () => {
    expect(marketplaceInstallationResourceIntent("materialized")).toBe("success");
    expect(marketplaceInstallationResourceIntent("metadata_only")).toBe("primary");
    expect(marketplaceInstallationResourceIntent("pending")).toBe("warning");
    expect(marketplaceInstallationResourceIntent("failed")).toBe("danger");
  });
});
