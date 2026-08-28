import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { PlatformAgentJobRecord } from "#shared/agents";
import type {
  PlatformProjectAccessOptions,
  PlatformProjectService
} from "../projects/platform_project_contract.js";
import { backgroundAgentOperationContext } from "./platform_agent_background_object_access.js";

const tenant = { organizationId: "org-one", spaceId: "space-one" };

function job(): PlatformAgentJobRecord {
  return {
    ...tenant,
    jobId: "job-one",
    agentId: "agent-one",
    jobType: "agent_run",
    status: "running",
    projectId: "project-one",
    resourceId: "resource-one",
    resourceType: "runtime-agent",
    projectBinding: {
      projectId: "project-one",
      resourceId: "resource-one",
      resourceType: "runtime-agent"
    },
    createdAt: "2026-08-11T00:00:00.000Z",
    updatedAt: "2026-08-11T00:00:00.000Z",
    queuedAt: "2026-08-11T00:00:00.000Z",
    createdBy: "user-one",
    updatedBy: "worker-one",
    priority: 50,
    attempts: 1,
    maxAttempts: 1,
    request: { actor: "user-one" }
  };
}

function projects(observedGroups: string[][]): PlatformProjectService {
  return {
    getProject: async () => ({ project: { projectId: "project-one" } }),
    getResource: async (
      _projectId: string,
      _resourceId: string,
      options: PlatformProjectAccessOptions = {}
    ) => {
      observedGroups.push(options.actorGroups ?? []);
      return {
        resource: {
          projectId: "project-one",
          resourceId: "resource-one",
          resourceType: "runtime-agent",
          status: "published"
        }
      };
    }
  } as unknown as PlatformProjectService;
}

describe("backgroundAgentOperationContext", () => {
  it("refreshes the principal and derives project proof from the current group ACL", async () => {
    const observedGroups: string[][] = [];
    const context = await backgroundAgentOperationContext(
      job(),
      {
        principal: { id: "user-one", roles: ["stale-role"] },
        objectAccess: {
          ...tenant,
          principal: { id: "user-one", roles: ["stale-role"] },
          datasourceAccess: { source: "system" }
        }
      },
      projects(observedGroups),
      async () => ({
        id: "user-one",
        roles: ["current-role"],
        groups: ["group-operators"],
        permissions: ["objects:read"],
        source: "verified_session"
      }),
      () => new Date("2026-08-11T01:02:03.000Z")
    );

    assert.deepEqual(observedGroups, [["group-operators"]]);
    assert.deepEqual(context?.principal?.roles, ["current-role"]);
    assert.deepEqual(context?.objectAccess?.principal?.groups, ["group-operators"]);
    assert.deepEqual(context?.objectAccess?.datasourceAccess, {
      source: "project_acl",
      projectIds: ["project-one"],
      verifiedAt: "2026-08-11T01:02:03.000Z"
    });
    assert.equal(context?.objectAccess?.projectId, "project-one");
    assert.equal(context?.objectAccess?.scope, "project");
  });

  it("fails closed when the queued actor is no longer active", async () => {
    await assert.rejects(
      backgroundAgentOperationContext(job(), undefined, projects([]), async () => null),
      /actor is no longer active/
    );
  });

  it("rejects a resolver that returns a different principal", async () => {
    await assert.rejects(
      backgroundAgentOperationContext(
        job(),
        undefined,
        projects([]),
        async () => ({ id: "different-user" })
      ),
      /does not match the current principal/
    );
  });

  it("preserves isolated test contexts when no authority is attached", async () => {
    const existing = { principal: { id: "test-user" } };
    assert.equal(
      await backgroundAgentOperationContext(job(), existing, undefined, undefined),
      existing
    );
  });
});
