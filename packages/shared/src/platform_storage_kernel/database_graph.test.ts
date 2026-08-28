import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  PLATFORM_STORAGE_KERNEL_PRIMITIVE_PROJECTION_INTEGRITY_TABLE_ID,
  PLATFORM_STORAGE_KERNEL_PROVIDER_PRIMITIVE_RELATION_INDEX_TABLE_ID,
  PLATFORM_STORAGE_KERNEL_PROVIDER_PRIMITIVE_RELATIONS_TABLE_ID
} from "../platform_storage_kernel.js";
import {
  platformStorageKernelDatabaseTableDependencyLineageIndex as platformStorageKernelDatabaseRelationGraphDependencyLineageIndex,
  platformStorageKernelDatabaseTableDependencyCycleTableIds as platformStorageKernelDatabaseRelationGraphCycleTableIds,
  platformStorageKernelDatabaseTableDependencyOrder as platformStorageKernelDatabaseRelationGraphDependencyOrder
} from "../platform_storage_kernel_database_relation_graph.js";
import type { PlatformStorageKernelDatabaseRelationEdge } from "../platform_storage_kernel_database_relation_graph.js";

describe("platform storage kernel database relation graph", () => {
  it("audits StorageKernel database relation graph dependency cycles", () => {
    const relationGraphTableIds = [
      PLATFORM_STORAGE_KERNEL_PROVIDER_PRIMITIVE_RELATIONS_TABLE_ID,
      PLATFORM_STORAGE_KERNEL_PROVIDER_PRIMITIVE_RELATION_INDEX_TABLE_ID,
      PLATFORM_STORAGE_KERNEL_PRIMITIVE_PROJECTION_INTEGRITY_TABLE_ID
    ] as const;
    const relationGraphEdges: PlatformStorageKernelDatabaseRelationEdge[] = [{
      id: `${PLATFORM_STORAGE_KERNEL_PROVIDER_PRIMITIVE_RELATION_INDEX_TABLE_ID}.foreign_key.relationId.edge`,
      constraintId: `${PLATFORM_STORAGE_KERNEL_PROVIDER_PRIMITIVE_RELATION_INDEX_TABLE_ID}.foreign_key.relationId`,
      sourceTableId: PLATFORM_STORAGE_KERNEL_PROVIDER_PRIMITIVE_RELATION_INDEX_TABLE_ID,
      sourceColumnIds: ["relationId"],
      targetTableId: PLATFORM_STORAGE_KERNEL_PROVIDER_PRIMITIVE_RELATIONS_TABLE_ID,
      targetColumnIds: ["id"],
      status: "ready"
    }, {
      id: `${PLATFORM_STORAGE_KERNEL_PROVIDER_PRIMITIVE_RELATIONS_TABLE_ID}.foreign_key.indexId.edge`,
      constraintId: `${PLATFORM_STORAGE_KERNEL_PROVIDER_PRIMITIVE_RELATIONS_TABLE_ID}.foreign_key.indexId`,
      sourceTableId: PLATFORM_STORAGE_KERNEL_PROVIDER_PRIMITIVE_RELATIONS_TABLE_ID,
      sourceColumnIds: ["indexId"],
      targetTableId: PLATFORM_STORAGE_KERNEL_PROVIDER_PRIMITIVE_RELATION_INDEX_TABLE_ID,
      targetColumnIds: ["id"],
      status: "ready"
    }];

    assert.deepEqual(platformStorageKernelDatabaseRelationGraphDependencyOrder({
      tableIds: relationGraphTableIds,
      relationEdges: relationGraphEdges
    }), [
      PLATFORM_STORAGE_KERNEL_PRIMITIVE_PROJECTION_INTEGRITY_TABLE_ID,
      PLATFORM_STORAGE_KERNEL_PROVIDER_PRIMITIVE_RELATIONS_TABLE_ID,
      PLATFORM_STORAGE_KERNEL_PROVIDER_PRIMITIVE_RELATION_INDEX_TABLE_ID
    ]);
    assert.deepEqual(platformStorageKernelDatabaseRelationGraphCycleTableIds({
      tableIds: relationGraphTableIds,
      relationEdges: relationGraphEdges
    }), [
      PLATFORM_STORAGE_KERNEL_PROVIDER_PRIMITIVE_RELATIONS_TABLE_ID,
      PLATFORM_STORAGE_KERNEL_PROVIDER_PRIMITIVE_RELATION_INDEX_TABLE_ID
    ]);
  });

  it("derives transitive StorageKernel database dependency lineage", () => {
    const relationGraphTableIds = [
      PLATFORM_STORAGE_KERNEL_PROVIDER_PRIMITIVE_RELATIONS_TABLE_ID,
      PLATFORM_STORAGE_KERNEL_PROVIDER_PRIMITIVE_RELATION_INDEX_TABLE_ID,
      PLATFORM_STORAGE_KERNEL_PRIMITIVE_PROJECTION_INTEGRITY_TABLE_ID
    ] as const;
    const relationGraphEdges: PlatformStorageKernelDatabaseRelationEdge[] = [{
      id: `${PLATFORM_STORAGE_KERNEL_PROVIDER_PRIMITIVE_RELATION_INDEX_TABLE_ID}.foreign_key.relationId.edge`,
      constraintId: `${PLATFORM_STORAGE_KERNEL_PROVIDER_PRIMITIVE_RELATION_INDEX_TABLE_ID}.foreign_key.relationId`,
      sourceTableId: PLATFORM_STORAGE_KERNEL_PROVIDER_PRIMITIVE_RELATION_INDEX_TABLE_ID,
      sourceColumnIds: ["relationId"],
      targetTableId: PLATFORM_STORAGE_KERNEL_PROVIDER_PRIMITIVE_RELATIONS_TABLE_ID,
      targetColumnIds: ["id"],
      status: "ready"
    }, {
      id: `${PLATFORM_STORAGE_KERNEL_PROVIDER_PRIMITIVE_RELATIONS_TABLE_ID}.foreign_key.integrityId.edge`,
      constraintId: `${PLATFORM_STORAGE_KERNEL_PROVIDER_PRIMITIVE_RELATIONS_TABLE_ID}.foreign_key.integrityId`,
      sourceTableId: PLATFORM_STORAGE_KERNEL_PROVIDER_PRIMITIVE_RELATIONS_TABLE_ID,
      sourceColumnIds: ["primitive"],
      targetTableId: PLATFORM_STORAGE_KERNEL_PRIMITIVE_PROJECTION_INTEGRITY_TABLE_ID,
      targetColumnIds: ["issueId"],
      status: "ready"
    }];

    assert.deepEqual(platformStorageKernelDatabaseRelationGraphDependencyLineageIndex({
      tableIds: relationGraphTableIds,
      relationEdges: relationGraphEdges,
      direction: "upstream"
    }), {
      [PLATFORM_STORAGE_KERNEL_PROVIDER_PRIMITIVE_RELATIONS_TABLE_ID]: [
        PLATFORM_STORAGE_KERNEL_PRIMITIVE_PROJECTION_INTEGRITY_TABLE_ID
      ],
      [PLATFORM_STORAGE_KERNEL_PROVIDER_PRIMITIVE_RELATION_INDEX_TABLE_ID]: [
        PLATFORM_STORAGE_KERNEL_PROVIDER_PRIMITIVE_RELATIONS_TABLE_ID,
        PLATFORM_STORAGE_KERNEL_PRIMITIVE_PROJECTION_INTEGRITY_TABLE_ID
      ]
    });
    assert.deepEqual(platformStorageKernelDatabaseRelationGraphDependencyLineageIndex({
      tableIds: relationGraphTableIds,
      relationEdges: relationGraphEdges,
      direction: "downstream"
    }), {
      [PLATFORM_STORAGE_KERNEL_PROVIDER_PRIMITIVE_RELATIONS_TABLE_ID]: [
        PLATFORM_STORAGE_KERNEL_PROVIDER_PRIMITIVE_RELATION_INDEX_TABLE_ID
      ],
      [PLATFORM_STORAGE_KERNEL_PRIMITIVE_PROJECTION_INTEGRITY_TABLE_ID]: [
        PLATFORM_STORAGE_KERNEL_PROVIDER_PRIMITIVE_RELATIONS_TABLE_ID,
        PLATFORM_STORAGE_KERNEL_PROVIDER_PRIMITIVE_RELATION_INDEX_TABLE_ID
      ]
    });
  });
});
