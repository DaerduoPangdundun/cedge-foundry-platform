import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type {
  PlatformPersistenceService,
  PlatformPersistenceWriteOperation
} from "../../core/persistence/platform_persistence_service.js";
import { createMemoryPlatformPersistence } from "../../core/persistence/platform_persistence_memory.test_support.js";
import type {
  PlatformProjectResourceCreateRequest,
  PlatformProjectResourceRecord,
  PlatformProjectService
} from "../projects/platform_project_contract.js";
import { createPlatformAgentStudioService } from "./platform_agents.js";
import { AGENT_RESOURCE_TYPE } from "./platform_agent_model.js";

const NAMESPACE = "agent-create-atomic-test";
const PROJECT_ID = "agent-atomic-project";
const RESOURCE_ID = "agent-atomic-resource";
const TEST_TENANT = {
  organizationId: "org-agent-atomic-test",
  spaceId: "space-agent-atomic-test"
} as const;

describe("platform agent atomic creation", () => {
  it("submits the project resource and draft in one rejected batch without split writes", async () => {
    const calls = projectCalls();
    const projects = projectService(calls);
    const base = createMemoryPlatformPersistence();
    let rejectedOperations: PlatformPersistenceWriteOperation[] = [];
    const persistence: PlatformPersistenceService = {
      ...base,
      writeBatch: async (operations) => {
        rejectedOperations = operations;
        throw new Error("agent creation batch failed");
      }
    };
    const service = agentService(persistence, projects);

    await assert.rejects(
      () => service.create({ ...TEST_TENANT, projectId: PROJECT_ID, name: "Atomic agent", actor: "operator-1" }),
      /agent creation batch failed/
    );

    assert.equal(rejectedOperations.some((operation) => operation.kind === "project-resource.upsert"), true);
    assert.equal(rejectedOperations.some((operation) => operation.kind === "agent-draft.upsert"), true);
    assert.equal(calls.createResource, 0);
    assert.equal(calls.deleteResource, 0);
    assert.equal(calls.getResourceCreateOperations, 1);
    assert.equal(await base.projectResources!.getResource(
      NAMESPACE,
      PROJECT_ID,
      RESOURCE_ID,
      TEST_TENANT
    ), null);
    const draftOperation = rejectedOperations.find((operation) => operation.kind === "agent-draft.upsert");
    assert.ok(draftOperation && draftOperation.kind === "agent-draft.upsert");
    assert.equal(await base.agents!.getAgentDraft(
      NAMESPACE,
      draftOperation.draft.agentId,
      TEST_TENANT
    ), null);
  });

  it("confirms a fully committed atomic batch when its acknowledgement is lost", async () => {
    const calls = projectCalls();
    const projects = projectService(calls);
    const base = createMemoryPlatformPersistence();
    const committedWriteBatch = base.writeBatch.bind(base);
    const persistence: PlatformPersistenceService = {
      ...base,
      writeBatch: async (operations) => {
        await committedWriteBatch(operations);
        throw new Error("agent creation acknowledgement lost");
      }
    };
    const service = agentService(persistence, projects);

    const response = await service.create({
      ...TEST_TENANT,
      projectId: PROJECT_ID,
      name: "Committed agent",
      actor: "operator-1"
    });

    assert.equal(response.draft.resourceId, RESOURCE_ID);
    assert.equal(response.draft.name, "Committed agent");
    assert.equal(calls.createResource, 0);
    assert.equal(calls.deleteResource, 0);
    assert.equal((await base.projectResources!.getResource(
      NAMESPACE,
      PROJECT_ID,
      RESOURCE_ID,
      TEST_TENANT
    ))?.name, "Committed agent");
    assert.equal((await base.agents!.getAgentDraft(
      NAMESPACE,
      response.draft.agentId,
      TEST_TENANT
    ))?.resourceId, RESOURCE_ID);
  });

  it("rejects auto-creation when the project service cannot prepare atomic operations", async () => {
    const base = createMemoryPlatformPersistence();
    const projects = projectService(projectCalls());
    const nonAtomicProjects = {
      ...projects,
      getResourceCreateOperations: undefined
    } as unknown as PlatformProjectService;
    const service = agentService(base, nonAtomicProjects);

    await assert.rejects(
      () => service.create({ ...TEST_TENANT, projectId: PROJECT_ID, name: "Unsafe agent", actor: "operator-1" }),
      /atomic agent project resource creation is unavailable/
    );
  });
});

function agentService(persistence: PlatformPersistenceService, projects: PlatformProjectService) {
  return createPlatformAgentStudioService(
    { namespace: NAMESPACE },
    persistence,
    {
      runtimeId: "test-runtime",
      defaultModel: "test-model",
      toolNames: [],
      projects
    }
  );
}

function projectCalls() {
  return {
    createResource: 0,
    deleteResource: 0,
    getResourceCreateOperations: 0
  };
}

function projectService(calls: ReturnType<typeof projectCalls>): PlatformProjectService {
  return {
    getProject: async () => ({
      project: {
        projectId: PROJECT_ID,
        name: "Agent atomic project"
      }
    }),
    getResourceCreateOperations: async (
      _projectId: string,
      request: PlatformProjectResourceCreateRequest
    ) => {
      calls.getResourceCreateOperations += 1;
      const resource = projectResource(request.name, request.actor, request.metadata);
      return {
        resource,
        operations: [{
          ...TEST_TENANT,
          kind: "project-resource.upsert",
          namespace: NAMESPACE,
          resource,
          expectedUpdatedAt: null
        }, {
          kind: "event.append",
          event: {
            ...TEST_TENANT,
            namespace: NAMESPACE,
            area: "projects",
            eventType: "project.resource.created",
            recordId: resource.resourceId,
            payload: { projectId: PROJECT_ID, resourceId: RESOURCE_ID }
          }
        }]
      };
    },
    createResource: async () => {
      calls.createResource += 1;
      throw new Error("agent creation must not commit its project resource separately");
    },
    deleteResource: async () => {
      calls.deleteResource += 1;
      throw new Error("agent creation must not compensate project resource writes");
    },
    archiveResource: async () => {
      calls.deleteResource += 1;
      throw new Error("agent creation must not compensate project resource writes");
    }
  } as unknown as PlatformProjectService;
}

function projectResource(
  name: string | undefined,
  actor: string | undefined,
  metadata: unknown
): PlatformProjectResourceRecord {
  const now = "2026-07-22T00:00:00.000Z";
  const resourceMetadata = metadata && typeof metadata === "object" && !Array.isArray(metadata)
    ? metadata as Record<string, unknown>
    : {};
  return {
    projectId: PROJECT_ID,
    resourceId: RESOURCE_ID,
    name: name ?? "Agent",
    kind: "workspace",
    resourceType: AGENT_RESOURCE_TYPE,
    icon: "chat",
    status: "draft",
    section: "agentStudio",
    createdAt: now,
    createdBy: actor ?? "operator-1",
    updatedAt: now,
    updatedBy: actor ?? "operator-1",
    tags: ["agent-studio", AGENT_RESOURCE_TYPE],
    metadata: { ...resourceMetadata, artifactType: "agent" }
  };
}
