import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type {
  PlatformObjectProviderRegistryResponse,
  PlatformObjectSetAccessRequest
} from "../../core/runtime/platform_runtime_services.js";
import type { OntologyRegistryResponse } from "#shared/ontology";
import { createMemoryPlatformPersistence } from "../../core/persistence/platform_persistence_memory.test_support.js";
import { createIndexedObjectService, createStaticObjectService } from "./platform_object_service.js";
import { objectQueryRequestWithAccessScope } from "./platform_object_saved_sets.js";

describe("platform object service", () => {
  it("drops unprivileged all scope at the object service boundary", () => {
    assert.deepEqual(objectQueryRequestWithAccessScope({}, {
      mode: "read",
      scope: "all",
      principal: { id: "ordinary-user", permissions: [] }
    }), {});
    assert.deepEqual(objectQueryRequestWithAccessScope({}, {
      mode: "read",
      scope: "all",
      principal: { id: "admin-user", permissions: ["platform.admin"] }
    }), { scope: "all" });
  });

  it("isolates saved ObjectSets and policies with identical ids by tenant", async () => {
    const service = createStaticObjectService([]);
    const tenantA = tenantAccess("org-a", "space-a");
    const tenantB = tenantAccess("org-b", "space-b");

    await service.saveObjectSet?.({
      objectSetId: "shared-id",
      name: "Tenant A set",
      owner: "admin-user",
      query: {}
    }, tenantA);
    await service.saveObjectSet?.({
      objectSetId: "shared-id",
      name: "Tenant B set",
      owner: "admin-user",
      query: {}
    }, tenantB);
    await service.saveObjectSetPolicy?.({
      policyId: "shared-policy",
      label: "Tenant A policy",
      expectedUpdatedAt: null,
      actor: "admin-user"
    }, tenantA);
    await service.saveObjectSetPolicy?.({
      policyId: "shared-policy",
      label: "Tenant B policy",
      expectedUpdatedAt: null,
      actor: "admin-user"
    }, tenantB);

    assert.equal((await service.getSavedObjectSet?.("shared-id", tenantA))?.objectSet.name, "Tenant A set");
    assert.equal((await service.getSavedObjectSet?.("shared-id", tenantB))?.objectSet.name, "Tenant B set");
    assert.deepEqual(
      (await service.listSavedObjectSets?.(10, tenantA))?.objectSets.map(({ name }) => name),
      ["Tenant A set"]
    );
    assert.deepEqual(
      (await service.listSavedObjectSets?.(10, tenantB))?.objectSets.map(({ name }) => name),
      ["Tenant B set"]
    );
    assert.equal(
      (await service.listObjectSetPolicies?.(tenantA))?.policies
        .find(({ policyId }) => policyId === "shared-policy")?.label,
      "Tenant A policy"
    );
    assert.equal(
      (await service.listObjectSetPolicies?.(tenantB))?.policies
        .find(({ policyId }) => policyId === "shared-policy")?.label,
      "Tenant B policy"
    );
  });

  it("uses the request tenant for persisted ObjectSet policy writes and reads", async () => {
    const service = createIndexedObjectService([], {}, createMemoryPlatformPersistence());
    const tenantA = tenantAccess("org-a", "space-a");
    const tenantB = tenantAccess("org-b", "space-b");

    await service.saveObjectSetPolicy?.({
      policyId: "persisted-shared-policy",
      label: "Persisted tenant A",
      expectedUpdatedAt: null,
      actor: "admin-user"
    }, tenantA);
    await service.saveObjectSetPolicy?.({
      policyId: "persisted-shared-policy",
      label: "Persisted tenant B",
      expectedUpdatedAt: null,
      actor: "admin-user"
    }, tenantB);

    assert.equal(
      (await service.listObjectSetPolicies?.(tenantA))?.policies
        .find(({ policyId }) => policyId === "persisted-shared-policy")?.label,
      "Persisted tenant A"
    );
    assert.equal(
      (await service.listObjectSetPolicies?.(tenantB))?.policies
        .find(({ policyId }) => policyId === "persisted-shared-policy")?.label,
      "Persisted tenant B"
    );
  });

  it("fails every persisted online read closed before an Object Index snapshot exists", async () => {
    let sourceReads = 0;
    const service = createIndexedObjectService(async () => {
      sourceReads += 1;
      return [{
        objectTypeId: "Part",
        objectId: "P-1",
        displayName: "Part one",
        properties: { state: "Draft" }
      }];
    }, { namespace: "object-service-no-online-source-fallback" }, createMemoryPlatformPersistence());

    const operations = [
      () => service.query({ objectTypeId: "Part", query: "part" }),
      () => service.aggregate!({ objectTypeId: "Part", metric: { operation: "count" } }),
      () => service.objectSet({ objectTypeId: "Part" }),
      () => service.saveObjectSet!({ name: "Parts", query: { objectTypeId: "Part" } }),
      () => service.get("Part", "P-1"),
      () => service.explainSecurity!("Part", "P-1"),
      () => service.traverse({
        objectTypeId: "Part",
        objectId: "P-1",
        linkTypeId: "part-child",
        direction: "outgoing"
      })
    ];
    for (const operation of operations) {
      await assert.rejects(operation, /requires an authoritative Object Index read/);
    }
    assert.equal(sourceReads, 0);
  });

  it("scopes object provider registry by runtime scope", async () => {
    const service = createStaticObjectService([], objectProviderRegistry());
    assert.ok(service.providers);

    let registry = await service.providers();
    assert.deepEqual(providerIds(registry), ["global-sales"]);
    assert.equal(registry.summary.providers, 1);

    registry = await service.providers({ scope: "global", projectId: "project-one" });
    assert.deepEqual(providerIds(registry), ["global-sales"]);
    assert.equal(registry.summary.providers, 1);

    registry = await service.providers({ projectId: "project-one" });
    assert.deepEqual(providerIds(registry), ["global-sales", "project-one-sales", "project-one-quality"]);
    assert.equal(registry.summary.providers, 3);
    assert.equal(registry.summary.objectTypes, 2);
    assert.equal(registry.kernel?.adapters?.[0]?.provider, "object_index");
    assert.deepEqual(registry.kernel?.lineage.downstream.map((ref) => ref.datasetId), [
      "source.global",
      "dataset:project-one:resource-one",
      "dataset:project-one:resource-two"
    ]);

    registry = await service.providers({ projectId: "project-one", resourceId: "resource-one" });
    assert.deepEqual(providerIds(registry), ["global-sales", "project-one-sales"]);
    assert.equal(registry.summary.providers, 2);
    assert.deepEqual(registry.kernel?.lineage.downstream.map((ref) => ref.datasetId), [
      "source.global",
      "dataset:project-one:resource-one"
    ]);

    registry = await service.providers(
      { scope: "all" },
      { mode: "read", scope: "all", principal: { id: "admin-user", permissions: ["platform.admin"] } }
    );
    assert.deepEqual(providerIds(registry), [
      "global-sales",
      "project-one-sales",
      "project-one-quality",
      "project-two-sales"
    ]);
    assert.equal(registry.summary.providers, 4);
    assert.deepEqual(registry.kernel?.lineage.downstream.map((ref) => ref.datasetId), [
      "source.global",
      "dataset:project-one:resource-one",
      "dataset:project-one:resource-two",
      "dataset:project-two:resource-three"
    ]);
  });

  it("validates provider registry metadata without loading the record plane", async () => {
    let recordLoads = 0;
    const service = createStaticObjectService(async () => {
      recordLoads += 1;
      throw new Error("record plane must remain untouched");
    }, objectProviderRegistry());

    const result = await service.validateOntologyProviders?.(objectProviderOntology());

    assert.equal(recordLoads, 0);
    assert.equal(result?.summary.records, 0);
    assert.equal(result?.summary.providers, 4);
  });

  it("validates only providers visible in an explicit project scope", async () => {
    const service = createStaticObjectService([], objectProviderRegistry());

    const result = await service.validateOntologyProviders?.(
      objectProviderOntology(),
      { projectId: "project-one" }
    );

    assert.equal(result?.summary.providers, 3);
    assert.equal(result?.issues.some((issue) => issue.recordId?.includes("project-two")), false);
  });
});

function tenantAccess(organizationId: string, spaceId: string): PlatformObjectSetAccessRequest {
  return {
    organizationId,
    spaceId,
    mode: "write",
    scope: "all",
    principal: { id: "admin-user", permissions: ["platform.admin"] }
  };
}

function providerIds(registry: PlatformObjectProviderRegistryResponse): string[] {
  return registry.providers.map((provider) => provider.id);
}

function objectProviderRegistry(): PlatformObjectProviderRegistryResponse {
  const providers: PlatformObjectProviderRegistryResponse["providers"] = [
    objectProvider("global-sales", "Sales", "source.global"),
    objectProvider("project-one-sales", "Sales", "dataset:project-one:resource-one"),
    objectProvider("project-one-quality", "Quality", "dataset:project-one:resource-two"),
    objectProvider("project-two-sales", "Sales", "dataset:project-two:resource-three")
  ];
  return {
    ok: true,
    kind: "object_provider_registry",
    generatedAt: "2026-06-03T00:00:00.000Z",
    summary: {
      providers: providers.length,
      objectTypes: 2,
      dataSources: providers.length,
      links: 0,
      modes: { dataset: providers.length }
    },
    providers
  };
}

function objectProviderOntology(): OntologyRegistryResponse {
  const registry = objectProviderRegistry();
  return {
    ok: true,
    kind: "ontology_registry",
    generatedAt: "2026-07-23T00:00:00.000Z",
    version: "provider-boundary-test",
    objectTypes: ["Sales", "Quality"].map((id) => ({
      id,
      label: id,
      description: `${id} records`,
      category: "test",
      primaryKey: "id",
      displayField: "id",
      properties: [{ id: "id", label: "ID", type: "string", required: true }],
      dataSources: registry.providers
        .filter((provider) => provider.objectTypeId === id)
        .map((provider) => provider.dataSourceId),
      tools: []
    })),
    links: [],
    dataSources: registry.providers.map((provider) => ({
      id: provider.dataSourceId,
      label: provider.dataSourceId,
      kind: "dataset",
      status: "ready" as const,
      description: "Provider boundary test source",
      evidence: ["test"]
    })),
    summary: {
      nodeTypes: 2,
      linkTypes: 0,
      dataSources: 4,
      queryPatterns: 0,
      implementedLinks: 0,
      sampleNodes: 0
    },
    sourceMappings: [],
    queryPatterns: [],
    configuration: {
      configured: true,
      root: "test",
      mode: "configured_overlay",
      files: [],
      validation: { ok: true, errors: [], warnings: [] }
    },
    governance: {
      configurable: true,
      graphDatabase: false,
      versionedDefinitions: true,
      approvalRequiredForChanges: false,
      notes: []
    },
    gaps: [],
    nextActions: []
  };
}

function objectProvider(
  id: string,
  objectTypeId: string,
  dataSourceId: string
): PlatformObjectProviderRegistryResponse["providers"][number] {
  return {
    id,
    objectTypeId,
    dataSourceId,
    mode: "dataset",
    primaryKey: "id",
    displayField: "id",
    lineage: {
      providerVersion: "object-provider-test-v1",
      pluginId: id
    },
    links: []
  };
}
