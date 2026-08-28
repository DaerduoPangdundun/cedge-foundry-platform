import { describe, expect, it } from "vitest";
import type {
  FoundryConfigDraftRecord,
  FoundryConfigWorkspaceResponse,
  MarketplaceInstallation
} from "../shared/types";
import {
  marketplaceInstallationDraftIds,
  marketplaceInstallationSelection
} from "./MarketplaceInstallationModel";

describe("MarketplaceInstallationModel", () => {
  it("deduplicates activated and generated draft ids in installation order", () => {
    const installation = marketplaceInstallation({
      activation: marketplaceActivation({
        activeDraftIds: ["draft-active", "draft-object"],
        pendingDraftIds: ["draft-object", "draft-pending"]
      }),
      generatedDraftIds: ["draft-pending", "draft-generated"]
    });

    expect(marketplaceInstallationDraftIds(installation)).toEqual([
      "draft-active",
      "draft-object",
      "draft-pending",
      "draft-generated"
    ]);
  });

  it("selects a generated object type draft before the raw draft record", () => {
    const objectDraft = foundryConfigDraft("draft-object", "ontology_object_type", {
      id: "asset",
      name: "Asset",
      primaryKey: "id",
      properties: [{ id: "id", label: "ID", type: "string" }]
    });
    const selection = marketplaceInstallationSelection(
      marketplaceInstallation({ generatedDraftIds: ["draft-object"] }),
      foundryConfigWorkspace([objectDraft])
    );

    expect(selection).toEqual({
      type: "objectType",
      id: "asset",
      payload: expect.objectContaining({
        draftId: "draft-object",
        id: "asset",
        localDraft: true
      })
    });
  });

  it("opens a published materialized object before stale generated drafts", () => {
    const publishedObject = {
      id: "PlatformAsset",
      apiName: "PlatformAsset",
      label: "Platform Asset",
      primaryKey: "id",
      displayField: "name",
      properties: [],
      dataSources: [],
      tools: [],
    };
    const selection = marketplaceInstallationSelection(
      marketplaceInstallation({
        generatedDraftIds: ["draft-manifest"],
        resourceStates: [{
          resourceKey: "ontology_object_type:PlatformAsset",
          kind: "ontology_object_type",
          resourceId: "PlatformAsset",
          status: "materialized",
          generatedDraftId: "draft-object",
        }],
      }),
      foundryConfigWorkspace([foundryConfigDraft("draft-manifest", "workspace", { title: "Manifest" })]),
      { objectTypes: [publishedObject] } as never,
      null,
    );

    expect(selection).toEqual({
      type: "objectType",
      id: "PlatformAsset",
      payload: publishedObject,
    });
  });

  it("falls back to the matching Foundry Config draft when no typed draft can be derived", () => {
    const draft = foundryConfigDraft("draft-workspace", "workspace", { title: "Workspace setup" });
    const selection = marketplaceInstallationSelection(
      marketplaceInstallation({ generatedDraftIds: ["draft-workspace"] }),
      foundryConfigWorkspace([draft])
    );

    expect(selection).toEqual({
      type: "foundryConfigDraft",
      id: "draft-workspace",
      payload: draft
    });
  });

  it("falls back to the marketplace installation when no draft is available", () => {
    const installation = marketplaceInstallation({ generatedDraftIds: ["missing-draft"] });

    expect(marketplaceInstallationSelection(installation, foundryConfigWorkspace([]))).toEqual({
      type: "marketplaceInstallation",
      id: installation.installationId,
      payload: installation
    });
  });
});

function marketplaceInstallation(overrides: Partial<MarketplaceInstallation> = {}): MarketplaceInstallation {
  return {
    installationId: "install-1",
    productId: "starter-kit",
    productName: "Starter kit",
    version: "1.0.0",
    projectId: "project-one",
    projectName: "Project One",
    status: "installed",
    installedAt: "2026-07-04T00:00:00.000Z",
    installedBy: "tester",
    inputValues: {},
    generatedDraftIds: [],
    ...overrides
  };
}

function marketplaceActivation(overrides: Partial<NonNullable<MarketplaceInstallation["activation"]>> = {}): NonNullable<MarketplaceInstallation["activation"]> {
  return {
    mode: "draft_only",
    status: "draft_only",
    activeDraftIds: [],
    pendingDraftIds: [],
    failedDraftIds: [],
    drafts: [],
    runtime: {
      status: "not_required",
      capabilityIds: [],
      reason: ""
    },
    ...overrides
  };
}

function foundryConfigWorkspace(drafts: FoundryConfigDraftRecord[]): FoundryConfigWorkspaceResponse {
  return {
    ok: true,
    kind: "foundry_config_workspace",
    generatedAt: "2026-07-04T00:00:00.000Z",
    root: "test",
    summary: {
      draft: drafts.filter((draft) => draft.status === "draft").length,
      in_review: 0,
      published: 0,
      rejected: 0,
      total: drafts.length,
      validated: 0
    },
    drafts,
    capabilities: [],
    nextActions: []
  };
}

function foundryConfigDraft(
  draftId: string,
  kind: FoundryConfigDraftRecord["kind"],
  payload: Record<string, unknown>
): FoundryConfigDraftRecord {
  return {
    draftId,
    kind,
    title: draftId,
    status: "draft",
    createdAt: "2026-07-04T00:00:00.000Z",
    updatedAt: "2026-07-04T00:00:00.000Z",
    createdBy: "tester",
    payload,
    notes: []
  };
}
