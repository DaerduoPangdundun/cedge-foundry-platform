import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { createMemoryPlatformPersistence } from "../../core/persistence/platform_persistence_memory.test_support.js";
import type { PlatformTenantScope } from "../../platform/tenancy/platform_tenant_scope.js";
import {
  ONTOLOGY_MAIN_BRANCH_ID,
  OntologyBranchError,
  archiveOntologyBranch,
  assertOntologyBranch,
  createOntologyBranch,
  getOntologyBranch,
  listOntologyBranches,
  restoreOntologyBranch
} from "./ontology_branch_model.js";

const tenant: PlatformTenantScope = { organizationId: "org-1", spaceId: "space-1" };

function input(projectId = "project-1") {
  return {
    persistence: createMemoryPlatformPersistence(),
    namespace: "foundry",
    tenant,
    projectId,
    currentVersion: "ontology-v1"
  };
}

describe("ontology branch model", () => {
  it("exposes a protected main branch without writing state", async () => {
    const value = input();
    const response = await listOntologyBranches(value);

    assert.equal(response.defaultBranchId, ONTOLOGY_MAIN_BRANCH_ID);
    assert.deepEqual(response.branches.map((branch) => branch.branchId), [ONTOLOGY_MAIN_BRANCH_ID]);
    assert.equal(response.branches[0]?.protected, true);
    assert.equal(response.branches[0]?.isDefault, true);
  });

  it("creates project-scoped branches only from main and preserves them", async () => {
    const value = input();
    const branch = await createOntologyBranch({
      ...value,
      actor: "modeler-1",
      request: {
        projectId: value.projectId,
        name: "feature/asset-schema",
        title: "Asset schema",
        description: "Isolated ontology changes",
        fromBranchId: ONTOLOGY_MAIN_BRANCH_ID
      }
    });

    assert.equal(branch.sourceBranchId, ONTOLOGY_MAIN_BRANCH_ID);
    assert.equal(branch.baseVersion, value.currentVersion);
    assert.equal((await getOntologyBranch({ ...value, branchId: branch.branchId })).name, "feature/asset-schema");
    assert.deepEqual(
      (await listOntologyBranches(value)).branches.map((candidate) => candidate.name),
      ["main", "feature/asset-schema"]
    );
    assert.deepEqual(
      (await listOntologyBranches(input("project-2"))).branches.map((candidate) => candidate.name),
      ["main"]
    );

    await assert.rejects(
      () => createOntologyBranch({
        ...value,
        actor: "modeler-1",
        request: { projectId: value.projectId, title: "Nested", fromBranchId: branch.branchId }
      }),
      (error: unknown) => error instanceof OntologyBranchError && error.status === 409
    );
    await assert.rejects(
      () => createOntologyBranch({
        ...value,
        actor: "modeler-1",
        request: { projectId: value.projectId, name: "feature/asset-schema", title: "Duplicate" }
      }),
      (error: unknown) => error instanceof OntologyBranchError && error.status === 409
    );
  });

  it("archives a feature branch with optimistic concurrency and rejects main", async () => {
    const value = input();
    const branch = await createOntologyBranch({
      ...value,
      actor: "modeler-1",
      request: { projectId: value.projectId, title: "Archive me" }
    });
    assert.equal(branch.name, "feature/archive-me");

    const archived = await archiveOntologyBranch({
      persistence: value.persistence,
      namespace: value.namespace,
      tenant: value.tenant,
      actor: "reviewer-1",
      request: { projectId: value.projectId, expectedUpdatedAt: branch.updatedAt },
      branchId: branch.branchId
    });
    assert.equal(archived.status, "archived");
    assert.deepEqual((await listOntologyBranches(value)).branches.map((candidate) => candidate.name), ["main"]);
    await assert.rejects(
      () => assertOntologyBranch({ ...value, branchId: branch.branchId }),
      (error: unknown) => error instanceof OntologyBranchError && error.status === 404
    );
    await assert.rejects(
      () => archiveOntologyBranch({
        persistence: value.persistence,
        namespace: value.namespace,
        tenant: value.tenant,
        actor: "reviewer-1",
        request: { projectId: value.projectId },
        branchId: ONTOLOGY_MAIN_BRANCH_ID
      }),
      (error: unknown) => error instanceof OntologyBranchError && error.status === 409
    );

    const restored = await restoreOntologyBranch({
      persistence: value.persistence,
      namespace: value.namespace,
      tenant: value.tenant,
      actor: "reviewer-1",
      request: { projectId: value.projectId, expectedUpdatedAt: archived.updatedAt },
      branchId: branch.branchId
    });
    assert.equal(restored.status, "active");
    assert.equal((await assertOntologyBranch({ ...value, branchId: branch.branchId })).branchId, branch.branchId);
  });
});
