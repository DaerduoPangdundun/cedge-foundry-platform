import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { LogicFunctionDefinition } from "#shared/logic";
import type {
  PlatformProjectAccessOptions,
  PlatformProjectService
} from "../projects/platform_project_contract.js";
import {
  issueLogicProjectExecutionRuntimeAuthority,
  logicProjectRuntimePrincipalId
} from "./platform_logic_project_execution_credential.js";

describe("Logic project execution credential issuer", () => {
  it("derives a bounded project principal without copying initiating-user grants", async () => {
    const calls: Array<{ kind: string; actor?: string }> = [];
    const authority = await issueLogicProjectExecutionRuntimeAuthority({
      definition: definition(),
      projects: projectService(calls),
      initiatingPrincipal: {
        id: "initiator-one",
        source: "verified_session",
        groups: ["sensitive-group"],
        permissions: ["platform.admin"],
        markingIds: ["SECRET"],
        classificationIds: ["HIGH"]
      },
      tenant: { organizationId: "org-one", spaceId: "space-one" },
      now: new Date("2026-08-23T12:00:00.000Z")
    });

    const principalId = logicProjectRuntimePrincipalId("org-one", "space-one", "project-one");
    assert.equal(authority.principal.id, principalId);
    assert.equal(authority.principal.source, "function_runtime");
    assert.deepEqual(authority.principal.groups, []);
    assert.deepEqual(authority.principal.permissions, []);
    assert.deepEqual(authority.principal.markingIds, []);
    assert.deepEqual(authority.principal.classificationIds, []);
    assert.deepEqual(authority.objectAccess.datasourceAccess, {
      source: "project_acl",
      projectIds: ["project-one"],
      verifiedAt: "2026-08-23T12:00:00.000Z"
    });
    assert.deepEqual(authority.projectCredential, {
      kind: "project_scope",
      projectId: "project-one",
      principalId,
      importedResourceIds: ["dataset-one", "repository-one"],
      issuedAt: "2026-08-23T12:00:00.000Z",
      expiresAt: "2026-08-23T12:05:00.000Z"
    });
    assert.deepEqual(calls, [
      { kind: "project", actor: "initiator-one" },
      { kind: "resource", actor: "initiator-one" },
      { kind: "resources", actor: "initiator-one" }
    ]);
  });

  it("fails closed for non-session initiators and inactive imports", async () => {
    await assert.rejects(
      issueLogicProjectExecutionRuntimeAuthority({
        definition: definition(),
        projects: projectService([]),
        initiatingPrincipal: { id: "api-key-one", source: "api_key" },
        tenant: { organizationId: "org-one", spaceId: "space-one" }
      }),
      /verified initiating session/
    );
    await assert.rejects(
      issueLogicProjectExecutionRuntimeAuthority({
        definition: definition(),
        projects: projectService([], "archived"),
        initiatingPrincipal: { id: "initiator-one", source: "verified_session" },
        tenant: { organizationId: "org-one", spaceId: "space-one" }
      }),
      /active imported Function repository/
    );
  });

  it("collects the complete active project import set across cursor pages", async () => {
    const calls: string[] = [];
    const projects = projectService([]);
    projects.listResources = async (_projectId, options = {}) => {
      calls.push(options.cursor ?? "first");
      const first = !options.cursor;
      return {
        ok: true,
        kind: "platform_project_resources",
        generatedAt: "2026-08-23T12:00:00.000Z",
        total: 2,
        items: [{
          projectId: "project-one",
          resourceId: first ? "dataset-one" : "repository-one",
          resourceType: first ? "dataset" : "runtime-logic",
          status: "active"
        }],
        page: { limit: 500, nextCursor: first ? "cursor-two" : null }
      } as Awaited<ReturnType<PlatformProjectService["listResources"]>>;
    };
    const authority = await issueLogicProjectExecutionRuntimeAuthority({
      definition: definition(),
      projects,
      initiatingPrincipal: { id: "initiator-one", source: "verified_session" },
      tenant: { organizationId: "org-one", spaceId: "space-one" }
    });

    assert.deepEqual(calls, ["first", "cursor-two"]);
    assert.deepEqual(authority.projectCredential.importedResourceIds, ["dataset-one", "repository-one"]);
  });
});

function definition(): LogicFunctionDefinition {
  return {
    id: "function-one",
    execution: {
      scope: "project_scoped",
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
}

function projectService(
  calls: Array<{ kind: string; actor?: string }>,
  resourceStatus: "active" | "archived" = "active"
): PlatformProjectService {
  return {
    getProject: async (_projectId: string, options?: PlatformProjectAccessOptions) => {
      calls.push({ kind: "project", actor: options?.actor });
      return {
        ok: true,
        kind: "platform_project",
        generatedAt: "2026-08-23T12:00:00.000Z",
        project: {
          projectId: "project-one",
          name: "Project One",
          status: "active"
        }
      };
    },
    getResource: async (_projectId: string, _resourceId: string, options?: PlatformProjectAccessOptions) => {
      calls.push({ kind: "resource", actor: options?.actor });
      return {
        ok: true,
        kind: "platform_project_resource",
        generatedAt: "2026-08-23T12:00:00.000Z",
        resource: {
          projectId: "project-one",
          resourceId: "repository-one",
          resourceType: "runtime-logic",
          status: resourceStatus
        }
      };
    },
    listResources: async (_projectId: string, options?: PlatformProjectAccessOptions) => {
      calls.push({ kind: "resources", actor: options?.actor });
      return {
        ok: true,
        kind: "platform_project_resources",
        generatedAt: "2026-08-23T12:00:00.000Z",
        total: 2,
        items: [{
          projectId: "project-one",
          resourceId: "repository-one",
          resourceType: "runtime-logic",
          status: resourceStatus
        }, {
          projectId: "project-one",
          resourceId: "dataset-one",
          resourceType: "dataset",
          status: "active"
        }],
        page: { limit: 500, nextCursor: null }
      };
    }
  } as unknown as PlatformProjectService;
}
