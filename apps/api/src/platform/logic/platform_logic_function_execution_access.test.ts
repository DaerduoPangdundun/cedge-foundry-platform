import assert from "node:assert/strict";
import test from "node:test";
import type { LogicFunctionDefinition, LogicFunctionRunRequest } from "#shared/logic";
import type { PlatformProjectService } from "../projects/platform_project_contract.js";
import { requireLogicFunctionExecutionAccess } from "./platform_logic_function_execution_access.js";

const definition = {
  id: "function-one",
  execution: {
    defaultMode: "read_only",
    allowedModes: ["read_only"],
    reviewPolicy: "none",
    auditLevel: "full"
  },
  projectBinding: {
    projectId: "project-one",
    resourceId: "repository-one",
    resourceType: "runtime-logic"
  }
} as LogicFunctionDefinition;

const request = {
  functionId: "function-one",
  input: {},
  actor: "viewer-one",
  organizationId: "org-one",
  spaceId: "space-one"
} as LogicFunctionRunRequest;

const principal = {
  id: "viewer-one",
  groups: ["logic-viewers"],
  source: "verified_session" as const
};

test("ordinary published Function execution rechecks the active repository for the verified principal", async () => {
  const calls: unknown[][] = [];
  await requireLogicFunctionExecutionAccess({
    definition,
    request,
    principal,
    projects: projectService(async (...args) => {
      calls.push(args);
      return activeResource();
    })
  });

  assert.equal(calls.length, 1);
  assert.deepEqual(calls[0]?.slice(0, 2), ["project-one", "repository-one"]);
  assert.deepEqual(calls[0]?.[2], {
    actor: "viewer-one",
    actorGroups: ["logic-viewers"],
    organizationId: "org-one",
    spaceId: "space-one"
  });
});

test("ordinary published Function execution fails closed without a server-verified principal", async () => {
  await assert.rejects(
    requireLogicFunctionExecutionAccess({ definition, request, projects: projectService(async () => activeResource()) }),
    /server-verified principal/
  );
});

test("ordinary published Function execution fails closed after repository removal", async () => {
  await assert.rejects(
    requireLogicFunctionExecutionAccess({
      definition,
      request,
      principal,
      projects: projectService(async () => ({ ...activeResource(), resource: null }))
    }),
    /repository was not found/
  );
});

test("project-scoped execution fails closed without a server-issued project credential", async () => {
  const projectDefinition = {
    ...definition,
    execution: { ...definition.execution, scope: "project_scoped" as const }
  } as LogicFunctionDefinition;
  await assert.rejects(
    requireLogicFunctionExecutionAccess({
      definition: projectDefinition,
      request,
      principal: { id: "project-runtime-one", source: "function_runtime" }
    }),
    /server-issued project runtime credential/
  );
});

test("project-scoped execution accepts only a live credential bound to the project and imported repository", async () => {
  const projectDefinition = {
    ...definition,
    execution: { ...definition.execution, scope: "project_scoped" as const }
  } as LogicFunctionDefinition;
  let repositoryRead = false;
  await requireLogicFunctionExecutionAccess({
    definition: projectDefinition,
    request,
    principal: { id: "project-runtime-one", source: "function_runtime" },
    objectAccess: {
      mode: "use",
      projectId: "project-one",
      principal: { id: "project-runtime-one", source: "function_runtime" }
    },
    projectCredential: projectCredential(),
    projects: projectService(async () => {
      repositoryRead = true;
      return activeResource();
    })
  });
  assert.equal(repositoryRead, false);

  await assert.rejects(
    requireLogicFunctionExecutionAccess({
      definition: projectDefinition,
      request,
      principal: { id: "project-runtime-one", source: "verified_session" },
      projectCredential: projectCredential()
    }),
    /project runtime principal/
  );
  await assert.rejects(
    requireLogicFunctionExecutionAccess({
      definition: projectDefinition,
      request,
      principal: { id: "project-runtime-one", source: "function_runtime" },
      projectCredential: { ...projectCredential(), expiresAt: "2020-01-01T00:00:00.000Z" }
    }),
    /invalid or expired/
  );
});

test("Function-backed Actions use the Action permission boundary instead of repository Viewer", async () => {
  let repositoryRead = false;
  await requireLogicFunctionExecutionAccess({
    definition,
    request,
    principal,
    authority: { kind: "action_type", actionTypeId: "action-one" },
    projects: projectService(async () => {
      repositoryRead = true;
      throw new Error("must not read Function repository for Action execution");
    })
  });
  assert.equal(repositoryRead, false);
});

function activeResource() {
  return {
    ok: true,
    kind: "platform_project_resource",
    generatedAt: "2026-08-12T00:00:00.000Z",
    resource: {
      projectId: "project-one",
      resourceId: "repository-one",
      name: "Published Functions",
      kind: "file",
      resourceType: "runtime-logic",
      status: "active",
      icon: "function",
      createdAt: "2026-08-12T00:00:00.000Z",
      createdBy: "owner-one",
      updatedAt: "2026-08-12T00:00:00.000Z",
      updatedBy: "owner-one",
      tags: []
    }
  };
}

function projectService(
  getResource: (...args: unknown[]) => Promise<unknown>
): PlatformProjectService {
  return { getResource } as unknown as PlatformProjectService;
}

function projectCredential() {
  const now = Date.now();
  return {
    kind: "project_scope" as const,
    projectId: "project-one",
    principalId: "project-runtime-one",
    importedResourceIds: ["repository-one"],
    issuedAt: new Date(now - 60_000).toISOString(),
    expiresAt: new Date(now + 60_000).toISOString()
  };
}
