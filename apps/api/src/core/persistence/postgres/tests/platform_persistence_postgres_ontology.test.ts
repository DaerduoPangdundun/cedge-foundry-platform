import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  activatePostgresOntologyVersion,
  PostgresPlatformOntologyDefinitionPersistence,
  replacePostgresOntologyHealthObservations
} from "../domains/platform_persistence_postgres_ontology.js";

describe("PostgresPlatformOntologyDefinitionPersistence", () => {
  it("lists published ontology projections through tenant-aware SQL", async () => {
    const queries: Array<{ sql: string; params?: unknown[] }> = [];
    const client = {
      query: async (sql: string, params?: unknown[]) => {
        queries.push({ sql, params });
        return { rows: [] };
      },
      release: () => undefined
    };
    const persistence = new PostgresPlatformOntologyDefinitionPersistence({
      connect: async () => client
    } as never, async () => undefined);

    await persistence.listPublished("foundry", 25, {
      organizationId: "org-one",
      spaceId: "space-one"
    });

    assert.match(queries[0]?.sql ?? "", /set_config/);
    const read = queries.find((item) => item.sql.includes("from platform_ontology_definitions"));
    assert.ok(read);
    assert.match(read.sql, /organization_id = \$1/);
    assert.match(read.sql, /space_id = \$2/);
    assert.deepEqual(read.params, ["org-one", "space-one", "foundry", 25]);
  });

  it("resolves active object-security reference usage inside the requested tenant", async () => {
    const queries: Array<{ sql: string; params?: unknown[] }> = [];
    const client = {
      query: async (sql: string, params?: unknown[]) => {
        queries.push({ sql, params });
        if (sql.includes("with latest_object_types")) {
          return { rows: [{
            total: 1,
            definition_id: "Asset",
            project_id: "project-one",
            layer: "object",
            policy_id: "asset-read"
          }] };
        }
        return { rows: [] };
      },
      release: () => undefined
    };
    const persistence = new PostgresPlatformOntologyDefinitionPersistence({
      connect: async () => client
    } as never, async () => undefined);

    const usage = await persistence.objectSecurityReferenceUsage("foundry", {
      userIds: [],
      groupIds: ["Operators"],
      roleIds: [],
      permissionIds: []
    }, { organizationId: "org-one", spaceId: "space-one" });

    assert.equal(usage.total, 1);
    assert.deepEqual(usage.usages[0], {
      objectTypeId: "Asset",
      projectId: "project-one",
      layer: "object",
      policyId: "asset-read"
    });
    const read = queries.find((item) => item.sql.includes("with latest_object_types"));
    assert.ok(read);
    assert.match(read.sql, /organization_id = \$1/);
    assert.match(read.sql, /distinct on \(coalesce\(project_id, ''\), definition_id\)/);
    assert.deepEqual(read.params, [
      "org-one", "space-one", "foundry", [], ["operators"], [], []
    ]);
  });

  it("reads the active version, immutable history, and health from the requested tenant", async () => {
    const queries: Array<{ sql: string; params?: unknown[] }> = [];
    const client = {
      query: async (sql: string, params?: unknown[]) => {
        queries.push({ sql, params });
        if (sql.includes("from platform_ontology_active_versions")) {
          return { rows: [{ version_id: "ontology-v1", activated_at: "2026-07-17T00:00:00.000Z", activated_by: "reviewer" }] };
        }
        if (sql.includes("from platform_ontology_versions")) {
          return { rows: [{
            version_id: "ontology-v1",
            registry_base_version: "registry-v1",
            content_hash: "a".repeat(64),
            working_state_id: "draft-1",
            working_state_revision: 1,
            published_at: "2026-07-17T00:00:00.000Z",
            published_by: "reviewer",
            affected_resources: [{ kind: "object_type", resourceId: "Asset" }],
            definition_count: 1,
            source_mapping_ids: ["mapping:asset-source"],
            change_set: { objectTypes: [{ id: "Asset" }] }
          }] };
        }
        if (sql.includes("from platform_ontology_health_observations")) {
          return { rows: [{
            issue_id: "issue-1",
            code: "source_inaccessible",
            detail: "Source is blocked",
            resource_id: "source:asset",
            resource_kind: "source_mapping",
            severity: "error",
            blocks_publication: true,
            evidence: ["connection failed"],
            status: "open",
            first_observed_at: "2026-07-17T00:00:00.000Z",
            last_observed_at: "2026-07-17T00:00:00.000Z",
            occurrence_count: 1,
            ontology_version_id: "ontology-v1"
          }] };
        }
        return { rows: [] };
      },
      release: () => undefined
    };
    const persistence = new PostgresPlatformOntologyDefinitionPersistence({
      connect: async () => client
    } as never, async () => undefined);
    const tenant = { organizationId: "org-1", spaceId: "space-1" };

    assert.equal((await persistence.getActiveVersion("foundry", tenant))?.versionId, "ontology-v1");
    assert.equal((await persistence.listVersions("foundry", 10, tenant))[0]?.sourceMappingIds[0], "mapping:asset-source");
    assert.equal((await persistence.listHealthObservations("foundry", 20, tenant))[0]?.issueId, "issue-1");

    for (const query of queries.filter((item) => item.sql.includes("platform_ontology_"))) {
      assert.deepEqual(query.params?.slice(0, 3), ["org-1", "space-1", "foundry"]);
    }
  });

  it("locks and advances the active version pointer while keeping health observations historical", async () => {
    const queries: Array<{ sql: string; params?: unknown[] }> = [];
    const client = {
      query: async (sql: string, params?: unknown[]) => {
        queries.push({ sql, params });
        if (sql.includes("from platform_ontology_active_versions") && sql.includes("for update")) return { rows: [], rowCount: 0 };
        if (sql.includes("insert into platform_ontology_versions")) return { rows: [{ content_hash: "b".repeat(64) }], rowCount: 1 };
        return { rows: [], rowCount: 1 };
      }
    };
    await activatePostgresOntologyVersion(client as never, {
      kind: "ontology-version.activate",
      namespace: "foundry",
      organizationId: "org-1",
      spaceId: "space-1",
      version: {
        versionId: "ontology-v1",
        registryBaseVersion: "registry-v1",
        contentHash: "b".repeat(64),
        workingStateId: "draft-1",
        workingStateRevision: 1,
        publishedAt: "2026-07-17T00:00:00.000Z",
        publishedBy: "reviewer",
        affectedResources: [{ kind: "object_type", id: "Asset", resourceId: "Asset" }],
        definitionCount: 1,
        sourceMappingIds: [],
        changeSet: { objectTypes: [{ id: "Asset" }] }
      },
      activation: {
        versionId: "ontology-v1",
        activatedAt: "2026-07-17T00:00:00.000Z",
        activatedBy: "reviewer"
      }
    });
    await replacePostgresOntologyHealthObservations(client as never, {
      kind: "ontology-health.observations.replace",
      namespace: "foundry",
      organizationId: "org-1",
      spaceId: "space-1",
      evaluatedAt: "2026-07-17T01:00:00.000Z",
      activeVersionId: "ontology-v1",
      observations: [{
        issueId: "issue-1",
        code: "source_inaccessible",
        detail: "Source is blocked",
        resourceId: "source:asset",
        resourceKind: "source_mapping",
        severity: "error",
        blocksPublication: true,
        evidence: [],
        status: "open",
        firstObservedAt: "2026-07-17T01:00:00.000Z",
        lastObservedAt: "2026-07-17T01:00:00.000Z",
        occurrenceCount: 1
      }]
    });

    assert.ok(queries.some((item) => item.sql.includes("for update")));
    assert.ok(queries.some((item) => item.sql.includes("insert into platform_ontology_versions")));
    assert.ok(queries.some((item) => item.sql.includes("insert into platform_ontology_active_versions")));
    assert.ok(queries.some((item) => item.sql.includes("status = 'resolved'")));
    assert.ok(queries.some((item) => item.sql.includes("occurrence_count = platform_ontology_health_observations.occurrence_count + 1")));
  });

  it("bounds health observation payloads and stages active issue ids without one whole-operation array", async () => {
    const queries: Array<{ sql: string; params?: unknown[] }> = [];
    const client = {
      query: async (sql: string, params?: unknown[]) => {
        queries.push({ sql, params });
        return { rows: [], rowCount: 1 };
      }
    };
    const largeDetail = "x".repeat(3 * 1024 * 1024);

    await replacePostgresOntologyHealthObservations(client as never, {
      kind: "ontology-health.observations.replace",
      namespace: "foundry",
      organizationId: "org-1",
      spaceId: "space-1",
      evaluatedAt: "2026-07-17T01:00:00.000Z",
      observations: Array.from({ length: 3 }, (_, index) => ({
        issueId: `issue-${index}`,
        code: "source_inaccessible" as const,
        detail: `${largeDetail}-${index}`,
        resourceId: `source:${index}`,
        resourceKind: "source_mapping" as const,
        severity: "error" as const,
        blocksPublication: true,
        evidence: [],
        status: "open" as const,
        firstObservedAt: "2026-07-17T01:00:00.000Z",
        lastObservedAt: "2026-07-17T01:00:00.000Z",
        occurrenceCount: 1
      }))
    });

    const activeIssueWrites = queries.filter((item) =>
      item.sql.includes("insert into pg_temp.platform_ontology_health_active_issue_ids")
    );
    assert.equal(activeIssueWrites.length, 1);
    assert.equal(JSON.parse(String(activeIssueWrites[0]?.params?.[0])).length, 3);
    const observationWrites = queries.filter((item) =>
      item.sql.includes("insert into platform_ontology_health_observations")
    );
    assert.deepEqual(
      observationWrites.map((item) => JSON.parse(String(item.params?.[3])).length),
      [2, 1]
    );
    assert.ok(observationWrites.every((item) => Buffer.byteLength(String(item.params?.[3]), "utf8") <= 8 * 1024 * 1024));
    const resolve = queries.find((item) => item.sql.includes("set status = 'resolved'"));
    assert.ok(resolve?.sql.includes("pg_temp.platform_ontology_health_active_issue_ids"));
    assert.equal(resolve?.params?.length, 4);
  });
});
