import assert from "node:assert/strict";
import test from "node:test";
import {
  deletePostgresProjectResource,
  PostgresPlatformProjectResourcePersistence,
  projectResourceKernelMetadata,
  projectResourceSearchText,
  PROJECT_RESOURCE_SEARCH_TEXT_MAX_BYTES,
  replacePostgresProjectOntologyResourceAccess,
  upsertPostgresProject,
  upsertPostgresProjectResource
} from "../domains/platform_persistence_postgres_project_resources.js";
import { encodeProjectCursor } from "../../../../platform/projects/platform_project_resource_persistence.js";
import type {
  PlatformProjectRecord,
  PlatformProjectResourceRecord
} from "../../../../platform/projects/platform_project_contract.js";
import {
  PROJECT_RESOURCE_DIRECTORY_PAYLOAD_MAX_BYTES,
  projectResourceDirectoryRecord,
  projectResourcePublicDirectoryRecord
} from "../../../../platform/projects/platform_project_resource_directory.js";

test("project resource kernel metadata does not duplicate large source metadata", () => {
  const resource: PlatformProjectResourceRecord = {
    projectId: "project-one",
    resourceId: "pipeline-one",
    name: "Pipeline",
    kind: "workspace",
    resourceType: "data-pipeline",
    status: "active",
    icon: "pipeline",
    section: "pipeline",
    createdAt: "2026-07-17T13:00:00.000Z",
    createdBy: "tester",
    updatedAt: "2026-07-17T14:00:00.000Z",
    updatedBy: "tester",
    tags: [],
    metadata: {
      pipelineWorkspace: { serialized: "x".repeat(200000) },
      benchmark: true
    }
  };

  const kernelMetadata = projectResourceKernelMetadata(resource);
  assert.deepEqual(kernelMetadata.sourceMetadata, { benchmark: true });
  assert.equal(kernelMetadata.publicResourceId, "pipeline-one");
  assert.equal(Buffer.byteLength(String(kernelMetadata.searchText), "utf8") <= PROJECT_RESOURCE_SEARCH_TEXT_MAX_BYTES, true);
  assert.equal(projectResourceSearchText(resource).includes("pipeline-one"), true);
});

test("project resource directory payload is allow-listed and bounded", () => {
  const resource: PlatformProjectResourceRecord = {
    projectId: "project-one",
    resourceId: "pipeline-one",
    name: "Pipeline",
    kind: "workspace",
    resourceType: "data-pipeline",
    status: "active",
    icon: "pipeline",
    createdAt: "2026-07-17T13:00:00.000Z",
    createdBy: "tester",
    updatedAt: "2026-07-17T14:00:00.000Z",
    updatedBy: "tester",
    tags: [],
    files: [],
    metadata: {
      path: "/Pipelines/Pipeline",
      pinned: true,
      pipelineWorkspaceSavedAt: "2026-07-17T14:00:00.000Z",
      pipelineDeployment: {
        status: "succeeded",
        deployedAt: "2026-07-17T14:00:00.000Z",
        artifacts: [{ targetId: "job-one", payload: "x".repeat(100000) }]
      },
      pipelineWorkspace: { serialized: "x".repeat(200000) }
    }
  };

  const directory = projectResourceDirectoryRecord(resource);
  assert.equal(directory.files, undefined);
  assert.deepEqual(directory.metadata, {
    path: "/Pipelines/Pipeline",
    pinned: true,
    pipelineDeploymentSchedule: {
      status: "succeeded",
      deployedAt: "2026-07-17T14:00:00.000Z",
      targetIds: ["job-one"]
    },
    pipelineWorkspaceSavedAt: "2026-07-17T14:00:00.000Z"
  });
  assert.equal("pipelineWorkspace" in (directory.metadata ?? {}), false);
  assert.deepEqual(projectResourcePublicDirectoryRecord(directory).metadata, {
    path: "/Pipelines/Pipeline",
    pinned: true
  });
  assert.equal(
    Buffer.byteLength(JSON.stringify(directory), "utf8") <= PROJECT_RESOURCE_DIRECTORY_PAYLOAD_MAX_BYTES,
    true
  );
  assert.throws(
    () => projectResourceDirectoryRecord({ ...resource, fileNames: ["x".repeat(70 * 1024)] }),
    /directory payload exceeds/
  );
});

test("upsertPostgresProject performs the version comparison inside the upsert", async () => {
  const queries: Array<{ sql: string; params?: unknown[] }> = [];
  const client = {
    query: async (sql: string, params?: unknown[]) => {
      queries.push({ sql, params });
      return { rows: [{ project_id: "project-one" }], rowCount: 1 };
    }
  };
  const project: PlatformProjectRecord = {
    projectId: "project-one",
    name: "Project one",
    portfolio: "General",
    role: "owner",
    status: "active",
    icon: "folder",
    createdAt: "2026-08-12T00:00:00.000Z",
    createdBy: "owner-one",
    updatedAt: "2026-08-12T00:00:01.000Z",
    updatedBy: "owner-one",
    tags: [],
    members: [{
      principalId: "owner-one",
      role: "owner",
      addedAt: "2026-08-12T00:00:00.000Z",
      addedBy: "owner-one"
    }]
  };

  await upsertPostgresProject(client as never, {
    kind: "project.upsert",
    namespace: "foundry-platform",
    organizationId: "org-a",
    spaceId: "space-a",
    expectedUpdatedAt: "2026-08-12T00:00:00.000Z",
    project
  });

  const write = queries.find((query) => query.sql.includes("insert into platform_projects"));
  assert.ok(write);
  assert.match(write.sql, /where platform_projects\.updated_at = \$17::timestamptz/);
  assert.match(write.sql, /returning project_id/);
  assert.equal(write.params?.[16], "2026-08-12T00:00:00.000Z");
});

test("upsertPostgresProject rejects stale and duplicate-create writes", async () => {
  const queries: Array<{ sql: string; params?: unknown[] }> = [];
  const client = {
    query: async (sql: string, params?: unknown[]) => {
      queries.push({ sql, params });
      return { rows: [], rowCount: 0 };
    }
  };
  const project: PlatformProjectRecord = {
    projectId: "project-one",
    name: "Project one",
    portfolio: "General",
    role: "owner",
    status: "active",
    icon: "folder",
    createdAt: "2026-08-12T00:00:00.000Z",
    createdBy: "owner-one",
    updatedAt: "2026-08-12T00:00:01.000Z",
    updatedBy: "owner-one",
    tags: [],
    members: [{
      principalId: "owner-one",
      role: "owner",
      addedAt: "2026-08-12T00:00:00.000Z",
      addedBy: "owner-one"
    }]
  };

  await assert.rejects(
    upsertPostgresProject(client as never, {
      kind: "project.upsert",
      namespace: "foundry-platform",
      organizationId: "org-a",
      spaceId: "space-a",
      expectedUpdatedAt: "2026-08-11T23:59:59.000Z",
      project
    }),
    /changed before atomic write/
  );
  await assert.rejects(
    upsertPostgresProject(client as never, {
      kind: "project.upsert",
      namespace: "foundry-platform",
      organizationId: "org-a",
      spaceId: "space-a",
      expectedUpdatedAt: null,
      project
    }),
    /changed before atomic write/
  );
  const create = queries.filter((query) => query.sql.includes("insert into platform_projects"))[1];
  assert.ok(create);
  assert.match(create.sql, /on conflict[^]*do nothing[^]*returning project_id/);
  assert.equal(create.params?.length, 16);
});

test("normalized Ontology resource ACL writes use per-policy CAS and replace exact grants", async () => {
  const queries: Array<{ sql: string; params?: unknown[] }> = [];
  const client = {
    query: async (sql: string, params?: unknown[]) => {
      queries.push({ sql, params });
      if (sql.includes("insert into platform_project_ontology_resource_access_policies")) {
        return { rows: [{ revision: 1 }], rowCount: 1 };
      }
      return { rows: [], rowCount: 1 };
    }
  };

  await replacePostgresProjectOntologyResourceAccess(client as never, {
    kind: "project-ontology-resource-access.replace",
    namespace: "foundry-platform",
    organizationId: "org-a",
    spaceId: "space-a",
    projectId: "project-one",
    policy: {
      resourceKind: "object_type",
      resourceId: "SensitiveAsset",
      inheritance: "restricted",
      grants: [{ principalId: "group-analysts", capabilities: ["view", "ontology.edit"] }]
    },
    expectedRevision: null,
    updatedAt: "2026-08-12T00:00:00.000Z",
    updatedBy: "owner-one"
  });

  const policyWrite = queries.find((query) => query.sql.includes("insert into platform_project_ontology_resource_access_policies"));
  const grantDelete = queries.find((query) => query.sql.includes("delete from platform_project_ontology_resource_access_grants"));
  const grantWrite = queries.find((query) => query.sql.includes("insert into platform_project_ontology_resource_access_grants"));
  assert.ok(policyWrite);
  assert.match(policyWrite.sql, /on conflict do nothing/);
  assert.ok(grantDelete);
  assert.ok(grantWrite);
  assert.match(grantDelete.sql, /resource_id_key = lower\(\$6\)/);
  assert.match(grantWrite.sql, /resource_id_key[^]*lower\(\$6\)/);
  assert.match(String(grantWrite.params?.[6]), /group-analysts/);
  assert.match(String(grantWrite.params?.[6]), /ontology\.edit/);
});

test("normalized Ontology resource ACL writes reject a stale policy revision", async () => {
  const client = {
    query: async (sql: string) => sql.includes("update platform_project_ontology_resource_access_policies")
      ? { rows: [], rowCount: 0 }
      : { rows: [], rowCount: 1 }
  };
  await assert.rejects(
    replacePostgresProjectOntologyResourceAccess(client as never, {
      kind: "project-ontology-resource-access.replace",
      namespace: "foundry-platform",
      organizationId: "org-a",
      spaceId: "space-a",
      projectId: "project-one",
      policy: {
        resourceKind: "link_type",
        resourceId: "AssetOwner",
        inheritance: "project",
        grants: []
      },
      expectedRevision: 4,
      updatedAt: "2026-08-12T00:00:00.000Z",
      updatedBy: "owner-one"
    }),
    /changed before atomic write/
  );
});

test("normalized Ontology resource ACL updates compare case-insensitive resource keys", async () => {
  const queries: string[] = [];
  const client = {
    query: async (sql: string) => {
      queries.push(sql);
      return { rows: [{ revision: 3 }], rowCount: 1 };
    }
  };
  await replacePostgresProjectOntologyResourceAccess(client as never, {
    kind: "project-ontology-resource-access.replace",
    namespace: "foundry-platform",
    organizationId: "org-a",
    spaceId: "space-a",
    projectId: "project-one",
    policy: {
      resourceKind: "object_type",
      resourceId: "sensitiveasset",
      inheritance: "project",
      grants: []
    },
    expectedRevision: 2,
    updatedAt: "2026-08-12T00:00:00.000Z",
    updatedBy: "owner-one"
  });
  const update = queries.find((sql) => sql.includes("update platform_project_ontology_resource_access_policies"));
  assert.ok(update);
  assert.match(update, /set resource_id = \$6/);
  assert.match(update, /resource_id_key = lower\(\$6\)/);
});

test("deletePostgresProjectResource hard deletes resource rows and dependent projections", async () => {
  const queries: Array<{ sql: string; params?: unknown[] }> = [];
  const client = {
    query: async (sql: string, params?: unknown[]) => {
      queries.push({ sql, params });
      return { rows: [], rowCount: 0 };
    }
  };

  await deletePostgresProjectResource(client as never, {
    kind: "project-resource.delete",
    namespace: "foundry-platform",
    organizationId: "org-a",
    spaceId: "space-a",
    projectId: "project-one",
    resourceId: "resource-one"
  });

  const sql = queries.map((query) => query.sql);
  for (const table of [
    "platform_project_resource_file_manifests",
    "platform_project_resource_file_branches",
    "platform_project_resource_file_transaction_refs",
    "platform_project_resource_file_transactions",
    "platform_project_resource_files",
    "platform_project_resource_file_summary"
  ]) {
    assert.ok(sql.some((statement) => statement.includes(`delete from ${table}`)), `must delete ${table}`);
  }
  const kernelDelete = queries.find((query) => query.sql.includes("delete from platform_resources"));
  assert.ok(kernelDelete, "must delete the canonical Resource Kernel row");
  assert.deepEqual(kernelDelete.params, [
    "org-a", "space-a", "foundry-platform",
    "project-resource/project-one/resource-one", "platform.project-resource"
  ]);
  assert.ok(sql.some((statement) => statement.includes("delete from platform_project_resource_summary")));
  assert.ok(sql.some((statement) => statement.includes("insert into platform_project_resource_summary")));

  const resourceDeletes = queries.filter((query) =>
    query.sql.includes("delete from platform_project_resource") &&
    !query.sql.includes("platform_project_resource_summary")
  );
  assert.ok(resourceDeletes.length >= 6);
  for (const query of resourceDeletes) {
    assert.deepEqual(query.params, [
      "org-a",
      "space-a",
      "foundry-platform",
      "project-one",
      "resource-one"
    ]);
  }
});

test("upsertPostgresProjectResource binds the Resource Kernel expectation query contiguously", async () => {
  const queries: Array<{ sql: string; params?: unknown[] }> = [];
  const client = {
    query: async (sql: string, params?: unknown[]) => {
      queries.push({ sql, params });
      return {
        rows: [],
        rowCount: sql.includes("select 1") || sql.includes("insert into platform_project_resource_search_projection")
          ? 1
          : 0
      };
    }
  };

  await upsertPostgresProjectResource(client as never, {
    kind: "project-resource.upsert",
    namespace: "foundry-platform",
    organizationId: "org-a",
    spaceId: "space-a",
    expectedUpdatedAt: "2026-07-17T14:00:00.000Z",
    resource: {
      projectId: "project-one",
      resourceId: "resource-one",
      name: "Runtime agent",
      kind: "workspace",
      resourceType: "runtime-agent",
      status: "draft",
      icon: "chat",
      section: "agentStudio",
      createdAt: "2026-07-17T13:00:00.000Z",
      createdBy: "tester",
      updatedAt: "2026-07-17T14:00:00.000Z",
      updatedBy: "tester",
      tags: []
    }
  });

  const expectation = queries.find((query) => query.sql.includes("select 1") && query.sql.includes("for update"));
  assert.ok(expectation, "must lock the canonical Resource Kernel row before updating it");
  assert.match(expectation.sql, /project_id = \$4 and resource_id = \$5 and kind_id = \$6/);
  assert.match(expectation.sql, /updated_at = \$7::timestamptz/);
  assert.deepEqual(expectation.params, [
    "org-a",
    "space-a",
    "foundry-platform",
    "project-one",
    "project-resource/project-one/resource-one",
    "platform.project-resource",
    "2026-07-17T14:00:00.000Z"
  ]);
  assert.ok(queries.some((query) => query.sql.includes("pg_advisory_xact_lock")), "must serialize writes for the same resource id");
  const advisoryLock = queries.find((query) => query.sql.includes("pg_advisory_xact_lock"));
  assert.equal(String(advisoryLock?.params?.[0]).includes("\0"), false, "PostgreSQL text lock keys must not contain NUL bytes");
});

test("upsertPostgresProjectResource rejects a planned create when the resource now exists", async () => {
  const queries: Array<{ sql: string; params?: unknown[] }> = [];
  const client = {
    query: async (sql: string, params?: unknown[]) => {
      queries.push({ sql, params });
      return {
        rows: [],
        rowCount: sql.includes("from platform_resources") ? 1 : 0
      };
    }
  };

  await assert.rejects(upsertPostgresProjectResource(client as never, {
    kind: "project-resource.upsert",
    namespace: "foundry-platform",
    organizationId: "org-a",
    spaceId: "space-a",
    expectedUpdatedAt: null,
    resource: {
      projectId: "project-one",
      resourceId: "resource-one",
      name: "Conflicting create",
      kind: "workspace",
      resourceType: "runtime-agent",
      status: "draft",
      icon: "chat",
      section: "agentStudio",
      createdAt: "2026-07-17T13:00:00.000Z",
      createdBy: "tester",
      updatedAt: "2026-07-17T13:00:00.000Z",
      updatedBy: "tester",
      tags: []
    }
  }), /changed before atomic write/);

  assert.ok(queries.some((query) => query.sql.includes("pg_advisory_xact_lock")));
  assert.equal(queries.some((query) => query.sql.includes("insert into platform_resources")), false);
});

test("PostgresPlatformProjectResourcePersistence pages projects with keyset cursors", async () => {
  const queries: Array<{ sql: string; params?: unknown[] }> = [];
  const client = {
    query: async (sql: string, params?: unknown[]) => {
      queries.push({ sql, params });
      if (!sql.includes("from platform_projects")) {
        return { rows: [], rowCount: 0 };
      }
      return {
        rows: [{
          payload: {
            projectId: "project-next",
            name: "Next project",
            portfolio: "General",
            role: "owner",
            status: "active",
            icon: "folder-open",
            createdAt: "2026-06-19T00:00:00.000Z",
            createdBy: "tester",
            updatedAt: "2026-06-20T00:00:00.000Z",
            updatedBy: "tester",
            tags: [],
            members: []
          }
        }],
        rowCount: 1
      };
    },
    release: () => undefined
  };
  const persistence = new PostgresPlatformProjectResourcePersistence(
    { connect: async () => client } as never,
    async () => undefined
  );

  const cursor = encodeProjectCursor({
    projectId: "project-before",
    updatedAt: "2026-06-21T00:00:00.000Z"
  });
  const projects = await persistence.listProjects("foundry-platform", {
    status: "active",
    cursor,
    limit: 500
  }, {
    organizationId: "org-a",
    spaceId: "space-a"
  });

  assert.equal(projects[0]?.projectId, "project-next");
  const query = queries.find((item) => item.sql.includes("from platform_projects"));
  assert.ok(query);
  assert.match(query.sql, /\(updated_at, project_id\) < \(\$5::timestamptz, \$6\)/);
  assert.match(query.sql, /order by updated_at desc, project_id desc/);
  assert.match(query.sql, /limit \$7/);
  assert.deepEqual(query.params, [
    "org-a",
    "space-a",
    "foundry-platform",
    "active",
    "2026-06-21T00:00:00.000Z",
    "project-before",
    500
  ]);
});

test("PostgresPlatformProjectResourcePersistence reads bounded directory payload without canonical JSON", async () => {
  const queries: Array<{ sql: string; params?: unknown[] }> = [];
  const client = {
    query: async (sql: string, params?: unknown[]) => {
      queries.push({ sql, params });
      return { rows: [], rowCount: 0 };
    },
    release: () => undefined
  };
  const persistence = new PostgresPlatformProjectResourcePersistence(
    { connect: async () => client } as never,
    async () => undefined
  );

  await persistence.listResources("foundry-platform", "project-one", {
    limit: 20,
    readShape: "directory"
  }, {
    organizationId: "org-a",
    spaceId: "space-a"
  });

  const query = queries.find((item) => item.sql.includes("from platform_project_resource_search_projection"));
  assert.ok(query);
  assert.match(query.sql, /select directory_payload as payload/);
  assert.doesNotMatch(query.sql, /platform_project_resource_read_model|platform_resources|jsonb_each/);
  assert.deepEqual(query.params, [
    "org-a",
    "space-a",
    "foundry-platform",
    "project-one",
    20
  ]);
});

test("PostgresPlatformProjectResourcePersistence searches directory projection without canonical JSON", async () => {
  const queries: Array<{ sql: string; params?: unknown[] }> = [];
  const client = {
    query: async (sql: string, params?: unknown[]) => {
      queries.push({ sql, params });
      return { rows: [], rowCount: 0 };
    },
    release: () => undefined
  };
  const persistence = new PostgresPlatformProjectResourcePersistence(
    { connect: async () => client } as never,
    async () => undefined
  );

  await persistence.searchResources("foundry-platform", {
    projectIds: ["project-one", "project-two"],
    query: "pipeline",
    readShape: "directory",
    limit: 20
  }, {
    organizationId: "org-a",
    spaceId: "space-a"
  });

  const query = queries.find((item) => item.sql.includes("cross join lateral"));
  assert.ok(query);
  assert.match(query.sql, /select matched\.directory_payload as payload/);
  assert.match(query.sql, /from platform_search_project_resource_candidates_like\(\$3, \$5\)/);
  assert.doesNotMatch(query.sql, /platform_project_resource_read_model|platform_resources|canonical\.body/);
});

test("PostgresPlatformProjectResourcePersistence searches visible project ids with one lateral query", async () => {
  const queries: Array<{ sql: string; params?: unknown[] }> = [];
  const client = {
    query: async (sql: string, params?: unknown[]) => {
      queries.push({ sql, params });
      if (!sql.includes("platform_search_project_resource_candidates_like")) {
        return { rows: [], rowCount: 0 };
      }
      return {
        rows: [{
          payload: {
            resourceId: "resource-one",
            projectId: "project-one",
            name: "Support Requests",
            kind: "file",
            resourceType: "dataset",
            status: "active",
            createdAt: "2026-06-20T00:00:00.000Z",
            createdBy: "tester",
            updatedAt: "2026-06-20T00:00:00.000Z",
            updatedBy: "tester",
            tags: []
          }
        }],
        rowCount: 1
      };
    },
    release: () => undefined
  };
  const persistence = new PostgresPlatformProjectResourcePersistence(
    { connect: async () => client } as never,
    async () => undefined
  );

  const resources = await persistence.searchResources("foundry-platform", {
    limit: 25,
    projectIds: ["project-one", "project-two", "project-one", " "],
    query: "support",
    resourceType: "dataset",
    status: "active"
  }, {
    organizationId: "org-a",
    spaceId: "space-a"
  });

  const query = queries.find((item) => item.sql.includes("cross join lateral"));
  assert.ok(query);
  assert.doesNotMatch(query.sql, /with matched_resources as materialized/);
  assert.doesNotMatch(query.sql, /row_number\(\) over/);
  assert.match(query.sql, /from unnest\(\$4::text\[\]\) as requested_project\(project_id\)/);
  assert.match(query.sql, /project_id = requested_project\.project_id/);
  assert.match(query.sql, /resource_type = \$5/);
  assert.match(query.sql, /status = \$6/);
  assert.match(query.sql, /platform_search_project_resource_candidates_like\(\$3, \$7\)/);
  assert.match(query.sql, /limit \$8/);
  assert.match(query.sql, /limit \$9/);
  assert.deepEqual(query.params, [
    "org-a",
    "space-a",
    "foundry-platform",
    ["project-one", "project-two"],
    "dataset",
    "active",
    "%support%",
    25,
    25
  ]);
  assert.equal(resources[0]?.resourceId, "resource-one");
});

test("PostgresPlatformProjectResourcePersistence omits manifests in filtered searches", async () => {
  const queries: Array<{ sql: string; params?: unknown[] }> = [];
  const client = {
    query: async (sql: string, params?: unknown[]) => {
      queries.push({ sql, params });
      if (!sql.includes("platform_search_project_resource_candidates_like")) {
        return { rows: [], rowCount: 0 };
      }
      return { rows: [], rowCount: 0 };
    },
    release: () => undefined
  };
  const persistence = new PostgresPlatformProjectResourcePersistence(
    { connect: async () => client } as never,
    async () => undefined
  );

  await persistence.searchResources("foundry-platform", {
    limit: 25,
    projectIds: ["project-one", "project-two"],
    query: "support",
    omitPayloadKeys: ["files"]
  }, {
    organizationId: "org-a",
    spaceId: "space-a"
  });

  const query = queries.find((item) => item.sql.includes("cross join lateral"));
  assert.ok(query);
  assert.match(query.sql, /canonical\.body - \$6::text\[\]/);
  assert.deepEqual(query.params, [
    "org-a",
    "space-a",
    "foundry-platform",
    ["project-one", "project-two"],
    "%support%",
    ["files"],
    25,
    25
  ]);
});

test("PostgresPlatformProjectResourcePersistence bounds batched searches per project", async () => {
  const queries: Array<{ sql: string; params?: unknown[] }> = [];
  const client = {
    query: async (sql: string, params?: unknown[]) => {
      queries.push({ sql, params });
      if (!sql.includes("from platform_project_resource_read_model")) {
        return { rows: [], rowCount: 0 };
      }
      return {
        rows: [{
          payload: {
            resourceId: "resource-archived",
            projectId: "project-one",
            name: "Archived Resource",
            kind: "file",
            resourceType: "dataset",
            status: "archived",
            createdAt: "2026-06-20T00:00:00.000Z",
            createdBy: "tester",
            updatedAt: "2026-06-20T00:00:00.000Z",
            updatedBy: "tester",
            tags: []
          }
        }],
        rowCount: 1
      };
    },
    release: () => undefined
  };
  const persistence = new PostgresPlatformProjectResourcePersistence(
    { connect: async () => client } as never,
    async () => undefined
  );

  const resources = await persistence.searchResources("foundry-platform", {
    limit: 1000,
    limitPerProject: 500,
    projectIds: ["project-one", "project-two"],
    status: "archived"
  }, {
    organizationId: "org-a",
    spaceId: "space-a"
  });

  const query = queries.find((item) => item.sql.includes("cross join lateral"));
  assert.ok(query);
  assert.doesNotMatch(query.sql, /with matched_resources as materialized/);
  assert.doesNotMatch(query.sql, /row_number\(\) over/);
  assert.match(query.sql, /from unnest\(\$4::text\[\]\) as requested_project\(project_id\)/);
  assert.match(query.sql, /cross join lateral/);
  assert.match(query.sql, /project_id = requested_project\.project_id/);
  assert.match(query.sql, /status = \$5/);
  assert.match(query.sql, /limit \$6/);
  assert.match(query.sql, /limit \$7/);
  assert.deepEqual(query.params, [
    "org-a",
    "space-a",
    "foundry-platform",
    ["project-one", "project-two"],
    "archived",
    500,
    1000
  ]);
  assert.equal(resources[0]?.resourceId, "resource-archived");
});

test("PostgresPlatformProjectResourcePersistence caps batched search result pages", async () => {
  const queries: Array<{ sql: string; params?: unknown[] }> = [];
  const client = {
    query: async (sql: string, params?: unknown[]) => {
      queries.push({ sql, params });
      if (!sql.includes("from platform_project_resource_read_model")) {
        return { rows: [], rowCount: 0 };
      }
      return { rows: [], rowCount: 0 };
    },
    release: () => undefined
  };
  const persistence = new PostgresPlatformProjectResourcePersistence(
    { connect: async () => client } as never,
    async () => undefined
  );

  await persistence.searchResources("foundry-platform", {
    limit: 250000,
    limitPerProject: 500,
    projectIds: ["project-one", "project-two"],
    status: "active"
  }, {
    organizationId: "org-a",
    spaceId: "space-a"
  });

  const query = queries.find((item) => item.sql.includes("cross join lateral"));
  assert.ok(query);
  assert.match(query.sql, /limit \$6/);
  assert.match(query.sql, /limit \$7/);
  assert.deepEqual(query.params, [
    "org-a",
    "space-a",
    "foundry-platform",
    ["project-one", "project-two"],
    "active",
    500,
    50000
  ]);
});

test("PostgresPlatformProjectResourcePersistence searches each visible project with lateral per-project limits", async () => {
  const queries: Array<{ sql: string; params?: unknown[] }> = [];
  const client = {
    query: async (sql: string, params?: unknown[]) => {
      queries.push({ sql, params });
      if (!sql.includes("platform_search_project_resource_candidates_like")) {
        return { rows: [], rowCount: 0 };
      }
      return {
        rows: [{
          payload: {
            resourceId: "resource-support",
            projectId: "project-two",
            name: "Support Resource",
            kind: "file",
            resourceType: "dataset",
            status: "active",
            createdAt: "2026-06-20T00:00:00.000Z",
            createdBy: "tester",
            updatedAt: "2026-06-20T00:00:00.000Z",
            updatedBy: "tester",
            tags: []
          }
        }],
        rowCount: 1
      };
    },
    release: () => undefined
  };
  const persistence = new PostgresPlatformProjectResourcePersistence(
    { connect: async () => client } as never,
    async () => undefined
  );

  const resources = await persistence.searchResources("foundry-platform", {
    limit: 1000,
    limitPerProject: 500,
    projectIds: ["project-one", "project-two"],
    query: "Support",
    resourceType: "dataset"
  }, {
    organizationId: "org-a",
    spaceId: "space-a"
  });

  const query = queries.find((item) => item.sql.includes("cross join lateral"));
  assert.ok(query);
  assert.doesNotMatch(query.sql, /with matched_resources as materialized/);
  assert.doesNotMatch(query.sql, /row_number\(\) over/);
  assert.match(query.sql, /from unnest\(\$4::text\[\]\) as requested_project\(project_id\)/);
  assert.match(query.sql, /resource_type = \$5/);
  assert.match(query.sql, /status not in \('archived', 'deleted'\)/);
  assert.match(query.sql, /platform_search_project_resource_candidates_like\(\$3, \$6\)/);
  assert.match(query.sql, /limit \$7/);
  assert.match(query.sql, /limit \$8/);
  assert.deepEqual(query.params, [
    "org-a",
    "space-a",
    "foundry-platform",
    ["project-one", "project-two"],
    "dataset",
    "%support%",
    500,
    1000
  ]);
  assert.equal(resources[0]?.resourceId, "resource-support");
});

test("PostgresPlatformProjectResourcePersistence infers per-project limits for batched searches", async () => {
  const queries: Array<{ sql: string; params?: unknown[] }> = [];
  const client = {
    query: async (sql: string, params?: unknown[]) => {
      queries.push({ sql, params });
      if (!sql.includes("platform_search_project_resource_candidates_like")) {
        return { rows: [], rowCount: 0 };
      }
      return {
        rows: [{
          payload: {
            resourceId: "resource-inferred",
            projectId: "project-one",
            name: "Inferred Limit Resource",
            kind: "file",
            resourceType: "dataset",
            status: "active",
            createdAt: "2026-06-20T00:00:00.000Z",
            createdBy: "tester",
            updatedAt: "2026-06-20T00:00:00.000Z",
            updatedBy: "tester",
            tags: []
          }
        }],
        rowCount: 1
      };
    },
    release: () => undefined
  };
  const persistence = new PostgresPlatformProjectResourcePersistence(
    { connect: async () => client } as never,
    async () => undefined
  );

  const resources = await persistence.searchResources("foundry-platform", {
    limit: 30,
    projectIds: ["project-one", "project-two", "project-three"],
    query: "inferred",
    status: "active"
  }, {
    organizationId: "org-a",
    spaceId: "space-a"
  });

  const query = queries.find((item) => item.sql.includes("cross join lateral"));
  assert.ok(query);
  assert.doesNotMatch(query.sql, /with matched_resources as materialized/);
  assert.doesNotMatch(query.sql, /row_number\(\) over/);
  assert.match(query.sql, /from unnest\(\$4::text\[\]\) as requested_project\(project_id\)/);
  assert.match(query.sql, /status = \$5/);
  assert.match(query.sql, /platform_search_project_resource_candidates_like\(\$3, \$6\)/);
  assert.match(query.sql, /limit \$7/);
  assert.match(query.sql, /limit \$8/);
  assert.deepEqual(query.params, [
    "org-a",
    "space-a",
    "foundry-platform",
    ["project-one", "project-two", "project-three"],
    "active",
    "%inferred%",
    30,
    30
  ]);
  assert.equal(resources[0]?.resourceId, "resource-inferred");
});
