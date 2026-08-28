import { describe, expect, it } from "vitest";
import type { PlatformSystemSummaryResponse } from "../../../shared/types";
import { capabilityRows } from "./RuntimeCapabilitiesPanel";

describe("RuntimeCapabilitiesPanel model", () => {
  it("surfaces storage kernel catalog status as runtime capability rows", () => {
    const summary: PlatformSystemSummaryResponse = {
      kernelCatalog: ({
        id: "platform_storage_kernel_catalog",
        kind: "platform_storage_kernel_catalog",
        version: "2026-06-22",
        status: "partial",
        catalogCount: 2,
        providerCount: 10,
        capabilityCount: 11,
        partialCatalogCount: 1,
        gapCount: 0,
        readyCapabilityCount: 2,
        partialCapabilityCount: 3,
        contract: {
          kind: "platform_storage_kernel_contract",
          version: "2026-06-22",
          primitiveCount: 8,
          providerCount: 10,
          memberCount: 2,
          primitives: [
            "dataset_transaction",
            "row_event",
            "active_view",
            "schema_governance",
            "lineage_contract",
            "source_mirror",
            "checkpoint",
            "governance_snapshot"
          ],
          providers: [
            "project_resource_files",
            "data_connection_mirror",
            "object_index",
            "global_search",
            "ontology_projection",
            "asset_graph",
            "workflow_lineage",
            "logic_run_history",
            "agent_run_history",
            "data_connection_source_mirror"
          ],
          primitiveOwnership: [{
            primitive: "dataset_transaction",
            memberCount: 1,
            members: ["dataset"]
          }, {
            primitive: "row_event",
            memberCount: 1,
            members: ["dataset"]
          }, {
            primitive: "active_view",
            memberCount: 1,
            members: ["dataset"]
          }, {
            primitive: "schema_governance",
            memberCount: 2,
            members: ["dataset", "mirror"]
          }, {
            primitive: "lineage_contract",
            memberCount: 1,
            members: ["dataset"]
          }, {
            primitive: "source_mirror",
            memberCount: 1,
            members: ["mirror"]
          }, {
            primitive: "checkpoint",
            memberCount: 1,
            members: ["mirror"]
          }, {
            primitive: "governance_snapshot",
            memberCount: 1,
            members: ["mirror"]
          }],
          providerOwnership: [{
            provider: "project_resource_files",
            member: "dataset",
            primitiveCount: 5,
            primitives: [
              "dataset_transaction",
              "row_event",
              "active_view",
              "schema_governance",
              "lineage_contract"
            ]
          }, {
            provider: "data_connection_source_mirror",
            member: "mirror",
            primitiveCount: 4,
            primitives: [
              "source_mirror",
              "checkpoint",
              "schema_governance",
              "governance_snapshot"
            ]
          }],
          members: [{
            member: "dataset",
            kind: "platform_dataset_kernel_contract",
            version: "2026-06-22",
            primitiveCount: 5,
            providerCount: 9,
            primitives: [
              "dataset_transaction",
              "row_event",
              "active_view",
              "schema_governance",
              "lineage_contract"
            ],
            providers: [
              "project_resource_files",
              "data_connection_mirror",
              "object_index",
              "global_search",
              "ontology_projection",
              "asset_graph",
              "workflow_lineage",
              "logic_run_history",
              "agent_run_history"
            ]
          }, {
            member: "mirror",
            kind: "platform_mirror_kernel_contract",
            version: "2026-06-22",
            primitiveCount: 4,
            providerCount: 1,
            primitives: [
              "source_mirror",
              "checkpoint",
              "schema_governance",
              "governance_snapshot"
            ],
            providers: ["data_connection_source_mirror"]
          }]
        },
        coverage: {
          status: "partial",
          partialCatalogs: ["mirror"],
          gaps: []
        },
        catalogs: [{
          id: "platform_storage_kernel_catalog.dataset",
          catalog: "dataset",
          kind: "platform_dataset_kernel_catalog",
          version: "2026-06-22",
          status: "ready",
          providerCount: 9,
          capabilityCount: 7
        }, {
          id: "platform_storage_kernel_catalog.mirror",
          catalog: "mirror",
          kind: "platform_mirror_kernel_catalog",
          version: "2026-06-22",
          status: "partial",
          providerCount: 1,
          capabilityCount: 4
        }],
        capabilities: [{
          id: "platform_storage_kernel_catalog",
          scope: "platform",
          status: "partial",
          providerCount: 10,
          capabilityCount: 11
        }, {
          id: "platform_storage_kernel_catalog.dataset",
          scope: "catalog",
          catalog: "dataset",
          status: "ready",
          providerCount: 9,
          capabilityCount: 7
        }, {
          id: "platform_storage_kernel_catalog.mirror",
          scope: "catalog",
          catalog: "mirror",
          status: "partial",
          providerCount: 1,
          capabilityCount: 4
        }, {
          id: "platform_storage_kernel_catalog.primitive.schema_governance",
          scope: "primitive",
          capability: "schema_governance",
          status: "partial",
          providerCount: 2,
          capabilityCount: 1,
          providers: ["data_connection_mirror", "data_connection_source_mirror"]
        }, {
          id: "platform_storage_kernel_catalog.primitive.source_mirror",
          scope: "primitive",
          capability: "source_mirror",
          status: "ready",
          providerCount: 1,
          capabilityCount: 1,
          providers: ["data_connection_source_mirror"]
        }]
      } as unknown as NonNullable<PlatformSystemSummaryResponse["kernelCatalog"]>),
      installedCapabilities: ["projects"],
      optionalCapabilities: {
        projects: false,
        cache: true
      }
    };

    expect(capabilityRows(summary)).toEqual([{
      id: "cache",
      enabled: true,
      kind: "optional"
    }, {
      id: "platform_storage_kernel_catalog",
      enabled: false,
      kind: "installed"
    }, {
      id: "platform_storage_kernel_catalog.dataset",
      enabled: true,
      kind: "installed"
    }, {
      id: "platform_storage_kernel_catalog.mirror",
      enabled: false,
      kind: "installed"
    }, {
      id: "platform_storage_kernel_catalog.primitive.schema_governance",
      enabled: false,
      kind: "installed"
    }, {
      id: "platform_storage_kernel_catalog.primitive.source_mirror",
      enabled: true,
      kind: "installed"
    }, {
      id: "projects",
      enabled: true,
      kind: "installed"
    }]);
  });
});
