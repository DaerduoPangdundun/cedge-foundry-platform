import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { OntologyRegistryResponse } from "#shared/ontology";
import type { FoundryConfigDraftRecord } from "../../platform/foundry-config/foundry_config_types.js";
import type { PlatformPersistenceService } from "../../core/persistence/platform_persistence_service.js";
import {
  applyPublishedOntologyOverlays,
  createFoundryConfigOntologyOverlayStore
} from "./platform_ontology_overlays.js";

describe("platform ontology overlay store", () => {
  it("requires PostgreSQL persistence for published Foundry Config overlays", async () => {
    const store = createFoundryConfigOntologyOverlayStore("unused-root");

    const refresh = await store.refresh();

    assert.equal(refresh.ok, false);
    assert.equal(refresh.overlays, 0);
    assert.match(refresh.errors[0] ?? "", /PostgreSQL persistence is required for Foundry Config ontology overlays/);
  });

  it("loads published overlays from dedicated Foundry Config persistence instead of generic records", async () => {
    const calls: string[] = [];
    const draft = publishedOntologyDraft("draft-dedicated", {
      objectTypes: [{
        id: "Inspection",
        label: "Inspection",
        description: "Dedicated overlay object",
        category: "quality",
        primaryKey: "inspection_id",
        displayField: "inspection_id",
        dataSources: [],
        properties: [],
        tools: []
      }]
    });
    const persistence = {
      ontologyDefinitions: {
        listPublished: async (namespace: string, _limit?: number, tenant?: { organizationId?: string; spaceId?: string }) => {
          calls.push(`ontologyDefinitions:${namespace}:${tenant?.organizationId}:${tenant?.spaceId}`);
          return [];
        }
      },
      foundryConfig: {
        listPublishedDrafts: async (namespace: string, options?: { kind?: string }) => {
          calls.push(`foundryConfig:${namespace}:${options?.kind ?? "all"}`);
          return options?.kind === "ontology" ? [draft] : [];
        }
      },
      listRecords: async () => {
        throw new Error("ontology overlays must not scan generic records");
      }
    } as unknown as PlatformPersistenceService;
    const store = createFoundryConfigOntologyOverlayStore(
      "unused-root",
      { namespace: "overlay-dedicated-test" },
      persistence,
      { organizationId: "org-one", spaceId: "space-one" }
    );

    const refresh = await store.refresh();
    const registry = store.apply(ontologyRegistry());

    assert.equal(refresh.ok, true);
    assert.equal(refresh.overlays, 1);
    assert.deepEqual(calls, [
      "ontologyDefinitions:overlay-dedicated-test:org-one:space-one",
      "foundryConfig:overlay-dedicated-test:ontology_object_type",
      "foundryConfig:overlay-dedicated-test:ontology"
    ]);
    assert.ok(registry.objectTypes.some((objectType) => objectType.id === "Inspection"));
  });

  it("reports only active validation warnings after replaying published overlays", () => {
    const base = ontologyRegistry();
    base.configuration = {
      ...base.configuration,
      configured: false,
      mode: "configuration_required",
      validation: {
        ok: true,
        errors: [],
        warnings: [
          "Ontology configuration is required before runtime object types are available."
        ]
      }
    };
    const registry = applyPublishedOntologyOverlays(base, [
      publishedOntologyDraft("draft-active-overlay", {
        objectTypes: [{
          id: "Inspection",
          label: "Inspection",
          description: "Configured overlay object",
          category: "quality",
          primaryKey: "inspection_id",
          displayField: "inspection_id",
          dataSources: [],
          properties: [{
            id: "inspection_id",
            label: "Inspection id",
            type: "string",
            required: true
          }],
          tools: []
        }],
        deletedLinkIds: ["already-absent-link"]
      })
    ], "postgres://projection-test/foundry-config/published", {
      ok: true,
      generatedAt: "2026-06-19T00:00:00.000Z",
      overlays: 1,
      errors: [],
      warnings: []
    });

    assert.equal(registry.configuration.configured, true);
    assert.equal(registry.configuration.mode, "configured_overlay");
    assert.equal(registry.configuration.validation.ok, true);
    assert.equal(registry.configuration.validation.warnings.some((warning) =>
      warning.includes("configuration is required")
      || warning.includes("already absent from the active ontology")
    ), false);
  });

  it("applies published shared properties, groups, interfaces, value types, and Ontology as Code repositories into the active registry", () => {
    const registry = applyPublishedOntologyOverlays(ontologyRegistry(), [
      publishedOntologyDraft("draft-auxiliary", {
        sharedProperties: [{
          id: "shared-property:status",
          apiName: "status",
          label: "Status",
          description: "Shared lifecycle state",
          aliases: ["Lifecycle status", "State"],
          type: "enum",
          objectTypeIds: ["Asset"],
          propertyIds: ["Asset.status"],
          valueTypeId: "value-type:asset-status",
          required: true,
          displayVisibility: "prominent",
          renderHints: ["searchable", "sortable"],
          typeClasses: ["com.palantir.status"]
        }],
        groups: [{
          id: "operations",
          apiName: "operations",
          label: "Operations",
          description: "Operational asset model",
          objectTypeIds: ["Asset"],
          searchable: true,
          filterable: true
        }],
        interfaces: [{
          id: "trackable",
          apiName: "trackable",
          label: "Trackable",
          description: "Common trackable resource contract",
          propertyIds: ["Asset.status", "shared-property:status"],
          propertyRequirements: [{
            propertyId: "Asset.status",
            label: "Status",
            required: true,
            sharedPropertyId: "shared-property:status",
            valueTypeId: "value-type:asset-status"
          }],
          linkTypeConstraints: [{
            id: "trackable:parent",
            label: "Parent asset",
            targetKind: "objectType",
            targetId: "Asset",
            cardinality: "many_to_one",
            required: false,
            fulfilledByLinkTypeIds: ["asset-parent"]
          }],
          actionTypeIds: [],
          implementedBy: ["Asset"]
        }],
        valueTypes: [{
          id: "value-type:asset-status",
          apiName: "assetStatus",
          label: "Asset status",
          description: "Asset lifecycle status",
          baseType: "enum",
          constraints: ["enum:active|retired"],
          constraintDefinitions: [{
            id: "value-type:asset-status:enum",
            kind: "enum",
            values: ["active", "retired"]
          }],
          previewValue: "active",
          usedByProperties: ["Asset.status"]
        }],
        ontologyCodeRepositories: [{
          id: "ontology-as-code:operations",
          apiName: "operationsOntologyCode",
          label: "Operations ontology code",
          description: "Code repository importing operations ontology entities",
          repositoryId: "operations-ontology",
          branch: "main",
          source: "code_repository",
          filePaths: ["src/ontology/asset.ts"],
          ontologyImports: {
            objectTypeIds: ["Asset"],
            linkTypeIds: ["asset-parent"],
            interfaceIds: ["trackable"]
          }
        }]
      })
    ], "postgres://projection-test/foundry-config/published", {
      ok: true,
      generatedAt: "2026-06-19T00:00:00.000Z",
      overlays: 1,
      errors: [],
      warnings: []
    });

    assert.equal(registry.ok, true);
    assert.equal(registry.summary.sharedProperties, 1);
    assert.equal(registry.summary.groups, 1);
    assert.equal(registry.summary.interfaces, 1);
    assert.equal(registry.summary.valueTypes, 1);
    assert.equal(registry.summary.ontologyCodeRepositories, 2);
    assert.equal(registry.sharedProperties?.[0]?.id, "shared-property:status");
    assert.deepEqual(registry.sharedProperties?.[0]?.aliases, ["Lifecycle status", "State"]);
    assert.equal(registry.sharedProperties?.[0]?.required, true);
    assert.equal(registry.sharedProperties?.[0]?.displayVisibility, "prominent");
    assert.deepEqual(registry.sharedProperties?.[0]?.renderHints, ["searchable", "sortable"]);
    assert.deepEqual(registry.sharedProperties?.[0]?.typeClasses, ["com.palantir.status"]);
    assert.equal(registry.groups?.[0]?.id, "operations");
    assert.equal(registry.interfaces?.[0]?.id, "trackable");
    assert.equal(registry.valueTypes?.[0]?.id, "value-type:asset-status");
    assert.ok(registry.ontologyCodeRepositories?.some((repository) =>
      repository.id === "ontology-as-code:operations" &&
      repository.ontologyImports?.interfaceIds.includes("trackable")
    ));
  });
});

function publishedOntologyDraft(draftId: string, payload: Record<string, unknown>): FoundryConfigDraftRecord {
  return {
    draftId,
    kind: "ontology",
    title: draftId,
    status: "published",
    createdAt: "2026-06-19T00:00:00.000Z",
    updatedAt: "2026-06-19T00:00:00.000Z",
    createdBy: "test",
    payload,
    notes: [],
    publishedAt: "2026-06-19T00:00:00.000Z",
    publishedBy: "test",
    publishedVersion: `${draftId}-v1`
  };
}

function ontologyRegistry(): OntologyRegistryResponse {
  return {
    ok: true,
    kind: "ontology_registry",
    generatedAt: "2026-06-19T00:00:00.000Z",
    version: "test",
    summary: {
      nodeTypes: 1,
      linkTypes: 0,
      dataSources: 0,
      queryPatterns: 0,
      implementedLinks: 0,
      sampleNodes: 0
    },
    objectTypes: [{
      id: "Asset",
      label: "Asset",
      description: "Asset object",
      category: "operations",
      primaryKey: "asset_id",
      displayField: "asset_id",
      dataSources: [],
      properties: [{
        id: "status",
        label: "Status",
        type: "enum",
        enumValues: ["active", "retired"],
        sharedPropertyId: "shared-property:status",
        valueTypeId: "value-type:asset-status"
      }],
      tools: [],
      groups: ["operations"],
      interfaces: ["trackable"]
    }],
    links: [{
      id: "asset-parent",
      label: "Asset parent",
      from: "Asset",
      to: "Asset",
      cardinality: "many_to_one",
      description: "Asset hierarchy",
      dataSources: [],
      resolverTools: [],
      implemented: true
    }],
    dataSources: [],
    sourceMappings: [],
    queryPatterns: [],
    configuration: {
      configured: true,
      root: "config/ontology",
      mode: "configured_overlay",
      files: [],
      validation: {
        ok: true,
        errors: [],
        warnings: []
      }
    },
    governance: {
      configurable: true,
      graphDatabase: true,
      versionedDefinitions: true,
      approvalRequiredForChanges: true,
      notes: []
    },
    gaps: [],
    nextActions: []
  };
}
