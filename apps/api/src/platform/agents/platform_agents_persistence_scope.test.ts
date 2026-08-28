import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type {
  PlatformAgentDraftRecord,
  PlatformAgentHarnessRunRecord,
  PlatformAgentHarnessSuiteRecord,
  PlatformAgentJobRecord,
  PlatformAgentRunRecord
} from "#shared/agents";
import { MCP_LOGIC_PUBLICATION_SURFACE } from "#shared/logic";
import { createPlatformAgentStudioService } from "./platform_agents.js";
import { createPlatformAgentDraftStore } from "./platform_agent_draft_store.js";
import { createMemoryPlatformPersistence } from "../../core/persistence/platform_persistence_memory.test_support.js";
import type { PlatformPersistenceStatus } from "../../core/persistence/platform_persistence_primitives.js";
import type {
  PlatformPersistenceService,
  PlatformPersistenceWriteOperation
} from "../../core/persistence/platform_persistence_service.js";
import type {
  PlatformProjectAccessOptions,
  PlatformProjectService
} from "../projects/platform_project_contract.js";
import { projectServiceAccessElevation } from "../projects/platform_project_access_elevation.js";

const PROJECT_ID = "demo-manufacturing-ops";
const RESOURCE_ID = "resource-agent-1";
const RESOURCE_TYPE = "runtime-agent";
const TEST_TENANT = {
  organizationId: "org-agent-persistence-test",
  spaceId: "space-agent-persistence-test"
} as const;
describe("platform agent persistence scope", () => {
  it("uses the registered default model when creating drafts without an explicit model", async () => {
    let observedTenant: unknown;
    const service = createPlatformAgentStudioService(
      { namespace: "agent-registered-default-model-test" },
      undefined,
      {
        runtimeId: "foundry-platform",
        defaultProjectId: PROJECT_ID,
        defaultModel: "registered-chat-model",
        resolveDefaultModel: async (tenant) => {
          observedTenant = tenant;
          return "deepseek-v4-pro";
        },
        toolNames: []
      }
    );

    const created = await service.create({
      ...TEST_TENANT,
      projectId: PROJECT_ID,
      resourceId: RESOURCE_ID,
      resourceType: RESOURCE_TYPE,
      name: "Registered Default Model Agent",
      actor: "tester",
      organizationId: "org-agent-default",
      spaceId: "space-agent-default"
    });

    assert.equal(created.draft.model, "deepseek-v4-pro");
    assert.deepEqual(observedTenant, {
      projectId: PROJECT_ID,
      resourceId: RESOURCE_ID,
      resourceType: RESOURCE_TYPE,
      name: "Registered Default Model Agent",
      actor: "tester",
      organizationId: "org-agent-default",
      spaceId: "space-agent-default"
    });
  });

  it("falls back to the runtime default sentinel instead of a concrete legacy model", async () => {
    const service = createPlatformAgentStudioService(
      { namespace: "agent-runtime-default-model-test" },
      undefined,
      {
        runtimeId: "foundry-platform",
        defaultProjectId: PROJECT_ID,
        toolNames: []
      }
    );

    const created = await service.create({
      ...TEST_TENANT,
      projectId: PROJECT_ID,
      resourceId: RESOURCE_ID,
      resourceType: RESOURCE_TYPE,
      name: "Runtime Default Model Agent",
      actor: "tester"
    });

    assert.equal(created.draft.model, "runtime-default");
  });

  it("does not seed implicit runtime assistants into an empty registry", async () => {
    const service = createPlatformAgentStudioService(
      { namespace: "agent-seed-empty-test" },
      undefined,
      {
        runtimeId: "foundry-platform",
        defaultProjectId: PROJECT_ID,
        defaultModel: "registered-chat-model",
        toolNames: []
      }
    );

    const listed = await service.list(25, { ...TEST_TENANT, projectId: PROJECT_ID });

    assert.equal(listed.total, 0);
    assert.deepEqual(listed.items, []);
  });

  it("keeps non-default tenant drafts readable only in their authenticated tenant", async () => {
    const service = createPlatformAgentStudioService(
      { namespace: "agent-service-tenant-test" },
      undefined,
      {
        runtimeId: "foundry-platform",
        defaultProjectId: PROJECT_ID,
        defaultModel: "registered-chat-model",
        toolNames: []
      }
    );
    const tenant = { organizationId: "org-a", spaceId: "space-a" };
    const created = await service.create({
      ...tenant,
      projectId: PROJECT_ID,
      resourceId: RESOURCE_ID,
      resourceType: RESOURCE_TYPE,
      name: "Tenant Agent",
      actor: "tester"
    });

    assert.equal((await service.get(created.draft.agentId, tenant))?.name, "Tenant Agent");
    await assert.rejects(
      () => service.get(created.draft.agentId),
      /agent tenant context is required/
    );

    const updated = await service.update(created.draft.agentId, {
      ...tenant,
      projectId: PROJECT_ID,
      resourceId: RESOURCE_ID,
      resourceType: RESOURCE_TYPE,
      projectBinding: {
        projectId: PROJECT_ID,
        resourceId: RESOURCE_ID,
        resourceType: RESOURCE_TYPE
      },
      name: "Updated Tenant Agent",
      actor: "tester"
    });
    assert.equal(updated.draft.name, "Updated Tenant Agent");
    assert.equal((await service.get(created.draft.agentId, tenant))?.version, 2);
  });

  it("filters persisted agents and published apps by project resource", async () => {
    const first = agentDraft({
      agentId: "agent-one",
      name: "Agent One",
      status: "published",
      updatedAt: "2026-05-25T00:00:00.000Z",
      publishedAt: "2026-05-25T00:00:00.000Z",
      publishedBy: "tester"
    });
    const second = agentDraft({
      agentId: "agent-two",
      name: "Agent Two",
      resourceId: "resource-agent-2",
      projectBinding: {
        projectId: PROJECT_ID,
        resourceId: "resource-agent-2",
        resourceType: RESOURCE_TYPE
      },
      status: "published",
      updatedAt: "2026-05-26T00:00:00.000Z",
      publishedAt: "2026-05-26T00:00:00.000Z",
      publishedBy: "tester"
    });
    const service = createPlatformAgentStudioService(
      { namespace: "agent-resource-filter-test" },
      fakeAgentPersistence([first, second], "agent-resource-filter-test"),
      {
        runtimeId: "foundry-platform",
        defaultProjectId: PROJECT_ID,
        defaultModel: "registered-chat-model",
        toolNames: []
      }
    );

    const listed = await service.list(25, {
      ...TEST_TENANT,
      projectId: PROJECT_ID,
      resourceId: RESOURCE_ID,
      resourceType: RESOURCE_TYPE
    });
    const apps = await service.listPublishedApps(25, {
      ...TEST_TENANT,
      projectId: PROJECT_ID,
      resourceId: RESOURCE_ID,
      resourceType: RESOURCE_TYPE
    });

    assert.deepEqual(listed.items.map((agent) => agent.agentId), [first.agentId]);
    assert.equal(listed.resourceId, RESOURCE_ID);
    assert.equal(listed.resourceType, RESOURCE_TYPE);
    assert.deepEqual(apps.apps.map((app) => app.agentId), [first.agentId]);
    assert.equal(apps.resourceId, RESOURCE_ID);
    assert.equal(apps.resourceType, RESOURCE_TYPE);
  });

  it("uses scoped persistence filters for published app detail reads", async () => {
    const first = agentDraft({
      agentId: "agent-one",
      name: "Agent One",
      status: "published",
      updatedAt: "2026-05-25T00:00:00.000Z",
      publishedAt: "2026-05-25T00:00:00.000Z",
      publishedBy: "tester"
    });
    const service = createPlatformAgentStudioService(
      { namespace: "agent-detail-filter-test" },
      fakeAgentPersistence([first], "agent-detail-filter-test", { failGetRecord: true }),
      {
        runtimeId: "foundry-platform",
        defaultProjectId: PROJECT_ID,
        defaultModel: "registered-chat-model",
        toolNames: []
      }
    );

    const scoped = await service.getPublishedApp(first.agentId, {
      ...TEST_TENANT,
      projectId: PROJECT_ID,
      resourceId: RESOURCE_ID,
      resourceType: RESOURCE_TYPE
    });

    assert.equal(scoped.app?.agentId, first.agentId);
  });

  it("keeps Agent execution and public-link service purposes isolated", async () => {
    const service = createPlatformAgentStudioService(
      { namespace: "agent-service-capability-test" },
      undefined,
      {
        runtimeId: "foundry-platform",
        defaultProjectId: PROJECT_ID,
        defaultModel: "registered-chat-model",
        toolNames: []
      }
    );
    const schedulerAccess = projectServiceAccessElevation(
      "platform-agent-job-scheduler",
      "resolve governed agent project resources for scheduled jobs"
    );
    const publicLinkAccess = projectServiceAccessElevation(
      "platform-agent-lite-public-link",
      "verify governed Agent Lite public link",
      { projectId: "project-one", resourceId: "resource-one", resourceType: "runtime-agent" }
    );

    await assert.rejects(
      () => service.getPublishedApp("agent-one", { ...TEST_TENANT, ...schedulerAccess }),
      /does not allow capability 'agent.public-link.verify'/
    );
    await assert.rejects(
      () => service.executeNextJob("worker-one", 30_000, { ...TEST_TENANT, ...publicLinkAccess }),
      /does not allow capability 'agent.execute'/
    );
  });

  it("persists agent publish settings and published function summaries", async () => {
    const draft = agentDraft({
      agentId: "agent-publish-function",
      name: "Hospital Collaboration Agent"
    });
    const service = createPlatformAgentStudioService(
      { namespace: "agent-publish-function-test" },
      await memoryAgentPersistence([draft], "agent-publish-function-test"),
      {
        runtimeId: "foundry-platform",
        defaultProjectId: PROJECT_ID,
        defaultModel: "registered-chat-model",
        toolNames: []
      }
    );

    const response = await service.publish(draft.agentId, {
      ...TEST_TENANT,
      projectId: PROJECT_ID,
      resourceId: RESOURCE_ID,
      resourceType: RESOURCE_TYPE,
      projectBinding: {
        projectId: PROJECT_ID,
        resourceId: RESOURCE_ID,
        resourceType: RESOURCE_TYPE
      },
      actor: "publisher",
      publishSettings: {
        function: {
          enabled: true,
          ontologyId: "ontology-main",
          functionName: "Hospital collaboration agent",
          apiName: "hospitalCollaborationAgent",
          description: "Expose the published agent as a governed function."
        }
      }
    });

    const saved = await service.get(draft.agentId, TEST_TENANT);
    const apps = await service.listPublishedApps(25, {
      ...TEST_TENANT,
      projectId: PROJECT_ID,
      resourceId: RESOURCE_ID,
      resourceType: RESOURCE_TYPE
    });

    assert.equal(response.draft.status, "published");
    assert.deepEqual(saved?.publishSettings, response.draft.publishSettings);
    assert.equal(saved?.publishedFunction?.apiName, "hospitalCollaborationAgent");
    assert.equal(saved?.publishedFunction?.version, "1.0.0");
    assert.equal(saved?.publishedFunction?.publishedBy, "publisher");
    assert.equal(apps.apps[0]?.publishedFunction?.functionId, saved?.publishedFunction?.functionId);

    const functions = await service.listPublishedFunctions!(25, {
      ...TEST_TENANT,
      projectId: PROJECT_ID,
      resourceId: RESOURCE_ID,
      resourceType: RESOURCE_TYPE
    });
    assert.equal(functions.functions[0]?.id, saved?.publishedFunction?.functionId);
    assert.equal(functions.functions[0]?.projectBinding?.resourceType, RESOURCE_TYPE);
    assert.equal(functions.functions[0]?.publication?.ontologySpaceId, "ontology-main");
    assert.deepEqual(functions.functions[0]?.publication?.surfaces, [
      "api",
      "agent_tool",
      "workshop",
      MCP_LOGIC_PUBLICATION_SURFACE
    ]);
    assert.equal(functions.functions[0]?.inputs[0]?.id, "userInput");
    assert.equal(functions.functions[0]?.outputs[0]?.id, "markdownResponse");

    const closedMcpFunction = await service.updatePublishedFunctionPublicationSurfaces!(
      saved!.publishedFunction!.functionId,
      ["api", "agent_tool", "workshop"],
      {
        actor: "publisher",
        filters: {
          ...TEST_TENANT,
          projectId: PROJECT_ID,
          resourceId: RESOURCE_ID,
          resourceType: RESOURCE_TYPE
        }
      }
    );
    const savedAfterClose = await service.get(draft.agentId, TEST_TENANT);
    const functionsAfterClose = await service.listPublishedFunctions!(25, {
      ...TEST_TENANT,
      projectId: PROJECT_ID,
      resourceId: RESOURCE_ID,
      resourceType: RESOURCE_TYPE
    });
    assert.deepEqual(closedMcpFunction.publication?.surfaces, ["api", "agent_tool", "workshop"]);
    assert.deepEqual(savedAfterClose?.publishedFunction?.publicationSurfaces, ["api", "agent_tool", "workshop"]);
    assert.deepEqual(functionsAfterClose.functions[0]?.publication?.surfaces, ["api", "agent_tool", "workshop"]);

    const functionDetail = await service.getPublishedFunction!(saved!.publishedFunction!.functionId, {
      ...TEST_TENANT,
      projectId: PROJECT_ID,
      resourceId: RESOURCE_ID,
      resourceType: RESOURCE_TYPE
    });
    assert.equal(functionDetail?.id, saved!.publishedFunction!.functionId);
  });

  it("loads published agent functions by exact id beyond the first draft page", async () => {
    const target = publishedAgentDraft(0, {
      agentId: "agent-target",
      name: "Target Published Agent",
      updatedAt: "2026-05-20T00:00:00.000Z",
      publishedAt: "2026-05-20T00:00:00.000Z"
    });
    const newerPublishedDrafts = Array.from({ length: 620 }, (_, index) =>
      publishedAgentDraft(index + 1, {
        agentId: `agent-newer-${String(index).padStart(3, "0")}`,
        name: `Newer Published Agent ${index}`,
        updatedAt: `2026-05-21T${String(index % 24).padStart(2, "0")}:00:00.000Z`,
        publishedAt: `2026-05-21T${String(index % 24).padStart(2, "0")}:00:00.000Z`
      })
    );
    const service = createPlatformAgentStudioService(
      { namespace: "agent-published-function-exact-lookup-test" },
      await memoryAgentPersistence([target, ...newerPublishedDrafts], "agent-published-function-exact-lookup-test"),
      {
        runtimeId: "foundry-platform",
        defaultProjectId: PROJECT_ID,
        defaultModel: "registered-chat-model",
        toolNames: []
      }
    );

    const functionId = target.publishedFunction!.functionId;
    const definition = await service.getPublishedFunction!(functionId, {
      ...TEST_TENANT,
      projectId: PROJECT_ID,
      resourceId: RESOURCE_ID,
      resourceType: RESOURCE_TYPE
    });
    const updated = await service.updatePublishedFunctionPublicationSurfaces!(functionId, ["api"], {
      actor: "publisher",
      filters: {
        ...TEST_TENANT,
        projectId: PROJECT_ID,
        resourceId: RESOURCE_ID,
        resourceType: RESOURCE_TYPE
      }
    });
    const run = await service.runPublishedFunction!(functionId, {
      ...TEST_TENANT,
      functionId,
      input: { userInput: "run target" },
      actor: "runner",
      dryRun: true
    });

    assert.equal(definition?.id, functionId);
    assert.deepEqual(definition?.title, { default: "Target Published Agent Function" });
    assert.deepEqual(updated.publication?.surfaces, ["api"]);
    assert.equal(run.run.functionId, functionId);
    assert.equal(run.run.projectId, PROJECT_ID);
    assert.equal(run.run.resourceId, RESOURCE_ID);
    assert.equal(run.run.input.userInput, "run target");
    assert.equal(run.run.outputs.markdownResponse, run.run.outputs.answer);
    assert.match(String(run.run.outputs.sessionRid), /^ri\.aip-agents\.\.session\.[0-9a-f-]{36}$/);
    const continued = await service.runPublishedFunction!(functionId, {
      ...TEST_TENANT,
      functionId,
      input: { userInput: "continue target", sessionRid: run.run.outputs.sessionRid },
      actor: "runner",
      dryRun: true
    });
    assert.equal(continued.run.outputs.sessionRid, run.run.outputs.sessionRid);
    assert.equal(continued.run.input.sessionRid, run.run.outputs.sessionRid);
  });

  it("lists published agent functions beyond the first published draft page", async () => {
    const target = publishedAgentDraft(0, {
      agentId: "agent-old-published-target",
      name: "Old Published Target",
      updatedAt: "2026-05-20T00:00:00.000Z",
      publishedAt: "2026-05-20T00:00:00.000Z"
    });
    const newerPublishedWithoutFunctions = Array.from({ length: 510 }, (_, index) => {
      const draft = publishedAgentDraft(index + 1, {
        agentId: `agent-newer-published-no-function-${String(index).padStart(3, "0")}`,
        name: `Newer Published Agent Without Function ${index}`,
        updatedAt: `2026-05-21T${String(Math.floor(index / 24)).padStart(2, "0")}:${String(index % 24).padStart(2, "0")}:00.000Z`,
        publishedAt: `2026-05-21T${String(Math.floor(index / 24)).padStart(2, "0")}:${String(index % 24).padStart(2, "0")}:00.000Z`
      });
      return {
        ...draft,
        publishedFunction: undefined
      };
    });
    const service = createPlatformAgentStudioService(
      { namespace: "agent-published-function-registry-page-test" },
      await memoryAgentPersistence([target, ...newerPublishedWithoutFunctions], "agent-published-function-registry-page-test"),
      {
        runtimeId: "foundry-platform",
        defaultProjectId: PROJECT_ID,
        defaultModel: "registered-chat-model",
        toolNames: []
      }
    );

    const functions = await service.listPublishedFunctions!(25, {
      ...TEST_TENANT,
      projectId: PROJECT_ID,
      resourceId: RESOURCE_ID,
      resourceType: RESOURCE_TYPE
    });

    assert.deepEqual(functions.functions.map((definition) => definition.id), [
      target.publishedFunction!.functionId
    ]);
  });

  it("fails closed when the published function cursor does not advance", async () => {
    const namespace = "agent-published-function-stalled-cursor-test";
    const persistence = fakeAgentPersistence([], namespace);
    const agents = persistence.agents;
    assert.ok(agents);
    const repeatedCursor = {
      updatedAt: "2026-07-22T00:00:00.000Z",
      agentId: "agent-stalled"
    };
    agents.listAgentDraftsPage = async () => ({
      drafts: [],
      nextCursor: repeatedCursor
    });
    const store = createPlatformAgentDraftStore({
      area: "agents",
      namespace,
      persistence
    });

    await assert.rejects(
      store.listPublishedFunctionDrafts(25, TEST_TENANT),
      /published function pagination cursor did not advance/
    );
  });

  it("pages project Agent drafts without collapsing the library to one resource", async () => {
    const store = createPlatformAgentDraftStore({
      area: "agents",
      namespace: "agent-project-library-page-test"
    });
    for (let index = 0; index < 30; index += 1) {
      const suffix = String(index).padStart(2, "0");
      await store.save(agentDraft({
        agentId: `agent-${suffix}`,
        resourceId: `resource-${suffix}`,
        projectBinding: {
          projectId: PROJECT_ID,
          resourceId: `resource-${suffix}`,
          resourceType: RESOURCE_TYPE
        },
        updatedAt: `2026-08-${String(index + 1).padStart(2, "0")}T00:00:00.000Z`
      }), "agents.agent.created", { tenant: TEST_TENANT });
    }

    const first = await store.listDraftRecordsPage(25, {
      ...TEST_TENANT,
      projectId: PROJECT_ID,
      resourceType: RESOURCE_TYPE
    });
    assert.equal(first.drafts.length, 25);
    assert.ok(first.nextCursor);
    assert.equal(new Set(first.drafts.map((draft) => draft.resourceId)).size, 25);

    const second = await store.listDraftRecordsPage(25, {
      ...TEST_TENANT,
      projectId: PROJECT_ID,
      resourceType: RESOURCE_TYPE,
      cursor: first.nextCursor
    });
    assert.equal(second.drafts.length, 5);
    assert.equal(second.nextCursor, undefined);
    assert.equal(first.drafts.some((draft) => second.drafts.some((item) => item.agentId === draft.agentId)), false);
  });

  it("isolates fallback drafts and published functions by tenant", async () => {
    const store = createPlatformAgentDraftStore({
      area: "agents",
      namespace: "agent-draft-tenant-test"
    });
    const tenantA = { organizationId: "org-a", spaceId: "space-a" };
    const tenantB = { organizationId: "org-b", spaceId: "space-b" };
    await store.save(
      publishedAgentDraft(1, { name: "Tenant A Agent" }),
      "agents.agent.created",
      { tenant: tenantA }
    );
    await store.save(
      publishedAgentDraft(1, { name: "Tenant B Agent" }),
      "agents.agent.created",
      { tenant: tenantB }
    );

    assert.equal((await store.load("agent-published-1", tenantA))?.name, "Tenant A Agent");
    assert.equal((await store.load("agent-published-1", tenantB))?.name, "Tenant B Agent");
    assert.equal(await store.load("agent-published-1", {
      organizationId: "org-c",
      spaceId: "space-c"
    }), null);
    assert.equal((await store.listPublishedFunctionDrafts(10, tenantA))[0]?.name, "Tenant A Agent");
    assert.equal((await store.listPublishedFunctionDrafts(10, tenantB))[0]?.name, "Tenant B Agent");
  });

  it("fails closed instead of replacing Agent users with a draft-store service identity", async () => {
    const namespace = "agent-project-authority-test";
    const draft = agentDraft();
    const persistence = await memoryAgentPersistence([draft], namespace);
    const observedReads: PlatformProjectAccessOptions[] = [];
    const observedWrites: PlatformProjectAccessOptions[] = [];
    const projects = {
      getResource: async (_projectId: string, _resourceId: string, access: PlatformProjectAccessOptions = {}) => {
        observedReads.push(access);
        return {
          resource: {
            projectId: PROJECT_ID,
            resourceId: RESOURCE_ID,
            resourceType: RESOURCE_TYPE,
            status: "draft"
          }
        };
      },
      getResourceUpdateOperations: async (
        _projectId: string,
        _resourceId: string,
        access: PlatformProjectAccessOptions = {}
      ) => {
        observedWrites.push(access);
        return { operations: [] };
      }
    } as unknown as PlatformProjectService;
    const store = createPlatformAgentDraftStore({
      area: "agents",
      namespace,
      persistence,
      projects
    });
    const scope = {
      ...TEST_TENANT,
      projectId: PROJECT_ID,
      resourceId: RESOURCE_ID,
      resourceType: RESOURCE_TYPE
    };

    await assert.rejects(
      () => store.loadInScope(draft.agentId, scope),
      /requires verified project authority/
    );
    assert.equal((await store.loadInScope(draft.agentId, {
      ...scope,
      actor: "tester",
      actorGroups: ["agent-editors"]
    }))?.agentId, draft.agentId);
    assert.equal(observedReads[0]?.actor, "tester");
    assert.deepEqual(observedReads[0]?.actorGroups, ["agent-editors"]);

    const updated = { ...draft, name: "Updated agent", updatedBy: "tester", version: 2 };
    await assert.rejects(
      () => store.save(updated, "agents.agent.updated", { tenant: TEST_TENANT }),
      /requires verified project authority/
    );
    await assert.rejects(
      () => store.save(updated, "agents.agent.updated", {
        tenant: TEST_TENANT,
        projectAccess: { ...TEST_TENANT, actor: "different-user" }
      }),
      /actor does not match verified project access/
    );
    await store.save(updated, "agents.agent.updated", {
      tenant: TEST_TENANT,
      projectAccess: { ...TEST_TENANT, actor: "tester", actorGroups: ["agent-editors"] }
    });
    assert.equal(observedWrites.at(-1)?.actor, "tester");
    assert.deepEqual(observedWrites.at(-1)?.actorGroups, ["agent-editors"]);
  });
});

function agentDraft(overrides: Partial<PlatformAgentDraftRecord> = {}): PlatformAgentDraftRecord {
  const timestamp = "2026-05-24T00:00:00.000Z";
  const base: PlatformAgentDraftRecord = {
    agentId: "agent-1",
    name: "Agent 1",
    description: "Test agent",
    agentType: "standard",
    status: "draft",
    projectId: PROJECT_ID,
    resourceId: RESOURCE_ID,
    resourceType: RESOURCE_TYPE,
    projectBinding: {
      projectId: PROJECT_ID,
      resourceId: RESOURCE_ID,
      resourceType: RESOURCE_TYPE
    },
    locationPath: "/Foundry Platform/Agents",
    createdAt: timestamp,
    updatedAt: timestamp,
    createdBy: "tester",
    updatedBy: "tester",
    version: 1,
    model: "registered-chat-model",
    temperature: 0,
    instructions: "Use configured runtime context only.",
    variables: [],
    toolNames: [],
    objectSetIds: [],
    governance: {
      citationsRequired: true,
      approvalRequiredForWrites: true,
      feedbackEnabled: true
    }
  };
  const draft = { ...base, ...overrides };
  return {
    ...draft,
    resourceId: draft.resourceId ?? RESOURCE_ID,
    resourceType: draft.resourceType ?? RESOURCE_TYPE,
    projectBinding: draft.projectBinding ?? {
      projectId: draft.projectId,
      resourceId: draft.resourceId ?? RESOURCE_ID,
      resourceType: draft.resourceType ?? RESOURCE_TYPE
    }
  } as PlatformAgentDraftRecord;
}

function publishedAgentDraft(index: number, overrides: Partial<PlatformAgentDraftRecord> = {}): PlatformAgentDraftRecord {
  const agentId = overrides.agentId ?? `agent-published-${index}`;
  const name = overrides.name ?? `Published Agent ${index}`;
  const publishedAt = overrides.publishedAt ?? overrides.updatedAt ?? "2026-05-24T00:00:00.000Z";
  return agentDraft({
    agentId,
    name,
    status: "published",
    publishedAt,
    publishedBy: "publisher",
    ...overrides,
    publishedFunction: {
      functionId: `agent-function:${agentId}:publishedAgent${index}`,
      agentId,
      ontologyId: "ontology-main",
      functionName: `${name} Function`,
      apiName: `publishedAgent${index}`,
      description: `Expose ${name} as a governed function.`,
      version: "1.0.0",
      projectId: overrides.projectId ?? PROJECT_ID,
      resourceId: overrides.resourceId ?? RESOURCE_ID,
      resourceType: overrides.resourceType ?? RESOURCE_TYPE,
      projectBinding: overrides.projectBinding ?? {
        projectId: overrides.projectId ?? PROJECT_ID,
        resourceId: overrides.resourceId ?? RESOURCE_ID,
        resourceType: overrides.resourceType ?? RESOURCE_TYPE
      },
      publicationSurfaces: ["api", "agent_tool", "workshop", MCP_LOGIC_PUBLICATION_SURFACE],
      publishedAt,
      publishedBy: "publisher",
      ...overrides.publishedFunction
    }
  });
}

async function memoryAgentPersistence(
  records: PlatformAgentDraftRecord[],
  namespace: string
): Promise<PlatformPersistenceService> {
  const persistence = createMemoryPlatformPersistence();
  await persistence.writeBatch(records.map((draft) => ({
    ...TEST_TENANT,
    kind: "agent-draft.upsert",
    namespace,
    draft
  })));
  return persistence;
}

function fakeAgentPersistence(
  records: PlatformAgentDraftRecord[],
  namespace = "agent-seed-persistence-test",
  options: { failGetRecord?: boolean } = {}
): PlatformPersistenceService {
  const stored = new Map<string, PlatformAgentDraftRecord>();
  const runs = new Map<string, PlatformAgentRunRecord>();
  const harnessRuns = new Map<string, PlatformAgentHarnessRunRecord>();
  const harnessSuites = new Map<string, PlatformAgentHarnessSuiteRecord>();
  const jobs = new Map<string, PlatformAgentJobRecord>();
  const basePersistence = createMemoryPlatformPersistence();
  for (const record of records) {
    stored.set(record.agentId, record);
  }
  return {
    ...basePersistence,
    status(): PlatformPersistenceStatus {
      return { enabled: true, backend: "postgres", state: "ready" };
    },
    ready: async () => undefined,
    agents: {
      getAgentDraft: async (queryNamespace: string, agentId: string, filters = {}) => {
        if (options.failGetRecord && !filters.projectId && !filters.resourceId && !filters.resourceType) {
          throw new Error("raw getRecord should not be used");
        }
        const record = stored.get(agentId);
        if (!record || queryNamespace !== namespace) return null;
        if (filters.projectId && record.projectId !== filters.projectId) return null;
        if (filters.resourceId && record.resourceId !== filters.resourceId) return null;
        if (filters.resourceType && record.resourceType !== filters.resourceType) return null;
        return record;
      },
      getAgentDraftByPublishedFunctionId: async (queryNamespace: string, functionId: string, filters = {}) => {
        const record = Array.from(stored.values())
          .filter((candidate) => queryNamespace === namespace)
          .filter((candidate) => candidate.status === "published")
          .filter((candidate) => candidate.publishedFunction?.functionId === functionId)
          .filter((candidate) => !filters.projectId || candidate.projectId === filters.projectId)
          .filter((candidate) => !filters.resourceId || candidate.resourceId === filters.resourceId)
          .filter((candidate) => !filters.resourceType || candidate.resourceType === filters.resourceType)
          .sort((left, right) => right.updatedAt.localeCompare(left.updatedAt) || right.agentId.localeCompare(left.agentId))[0];
        return record ?? null;
      },
      listAgentDrafts: async (queryNamespace: string, limit = 100, filters = {}) => Array.from(stored.values())
        .filter((record) => queryNamespace === namespace)
        .filter((record) => !filters.projectId || record.projectId === filters.projectId)
        .filter((record) => !filters.resourceId || record.resourceId === filters.resourceId)
        .filter((record) => !filters.resourceType || record.resourceType === filters.resourceType)
        .sort((left, right) => right.updatedAt.localeCompare(left.updatedAt) || right.agentId.localeCompare(left.agentId))
        .slice(0, limit),
      listAgentDraftsPage: async (queryNamespace: string, pageOptions = {}) => {
        const limit = Math.max(1, Math.min(Math.floor(pageOptions.limit ?? 100), 500));
        const matches = Array.from(stored.values())
          .filter((record) => queryNamespace === namespace)
          .filter((record) => !pageOptions.projectId || record.projectId === pageOptions.projectId)
          .filter((record) => !pageOptions.resourceId || record.resourceId === pageOptions.resourceId)
          .filter((record) => !pageOptions.resourceType || record.resourceType === pageOptions.resourceType)
          .filter((record) => !pageOptions.status || record.status === pageOptions.status)
          .sort((left, right) => right.updatedAt.localeCompare(left.updatedAt) || right.agentId.localeCompare(left.agentId))
          .filter((record) => !pageOptions.cursor ||
            record.updatedAt < pageOptions.cursor.updatedAt ||
            (record.updatedAt === pageOptions.cursor.updatedAt && record.agentId < pageOptions.cursor.agentId)
          );
        const drafts = matches.slice(0, limit);
        const last = matches.length > limit ? drafts.at(-1) : undefined;
        return {
          drafts,
          ...(last ? { nextCursor: { updatedAt: last.updatedAt, agentId: last.agentId } } : {})
        };
      },
      getAgentRun: async (_queryNamespace: string, runId: string) => runs.get(runId) ?? null,
      listAgentRuns: async (queryNamespace: string, agentId: string, limit = 100, filters = {}) => Array.from(runs.values())
        .filter((run) => queryNamespace === namespace && run.agentId === agentId)
        .filter((run) => !filters.projectId || run.projectId === filters.projectId)
        .filter((run) => !filters.resourceId || run.resourceId === filters.resourceId)
        .filter((run) => !filters.resourceType || run.resourceType === filters.resourceType)
        .sort((left, right) => right.generatedAt.localeCompare(left.generatedAt) || right.runId.localeCompare(left.runId))
        .slice(0, limit),
      getAgentHarnessRun: async (_queryNamespace: string, harnessRunId: string) => harnessRuns.get(harnessRunId) ?? null,
      listAgentHarnessRuns: async (queryNamespace: string, agentId: string, limit = 100, filters = {}) => Array.from(harnessRuns.values())
        .filter((run) => queryNamespace === namespace && run.agentId === agentId)
        .filter((run) => !filters.projectId || run.projectId === filters.projectId)
        .filter((run) => !filters.resourceId || run.resourceId === filters.resourceId)
        .filter((run) => !filters.resourceType || run.resourceType === filters.resourceType)
        .sort((left, right) => right.generatedAt.localeCompare(left.generatedAt) || right.harnessRunId.localeCompare(left.harnessRunId))
        .slice(0, limit),
      getAgentHarnessSuite: async (_queryNamespace: string, suiteId: string) => harnessSuites.get(suiteId) ?? null,
      listAgentHarnessSuites: async (queryNamespace: string, agentId: string, limit = 100, filters = {}) => Array.from(harnessSuites.values())
        .filter((suite) => queryNamespace === namespace && suite.agentId === agentId)
        .filter((suite) => !filters.projectId || suite.projectId === filters.projectId)
        .filter((suite) => !filters.resourceId || suite.resourceId === filters.resourceId)
        .filter((suite) => !filters.resourceType || suite.resourceType === filters.resourceType)
        .sort((left, right) => right.updatedAt.localeCompare(left.updatedAt) || right.suiteId.localeCompare(left.suiteId))
        .slice(0, limit),
      claimDueAgentHarnessSuites: async (queryNamespace: string, options) => {
        const now = options.now;
        const leaseUntil = "2026-05-31T00:05:00.000Z";
        const matches = Array.from(harnessSuites.values())
          .filter((suite) => queryNamespace === namespace)
          .filter((suite) => !options.projectId || suite.projectId === options.projectId)
          .filter((suite) => !options.resourceId || suite.resourceId === options.resourceId)
          .filter((suite) => !options.resourceType || suite.resourceType === options.resourceType)
          .filter((suite) =>
            suite.status !== "archived" &&
            suite.schedule?.enabled === true &&
            suite.schedule.nextRunAt <= now &&
            (!suite.schedule.leaseUntil || suite.schedule.leaseUntil <= now)
          )
          .sort((left, right) =>
            (left.schedule?.nextRunAt ?? "").localeCompare(right.schedule?.nextRunAt ?? "") ||
            left.suiteId.localeCompare(right.suiteId)
          )
          .slice(0, options.limit ?? 100);
        return matches.map((suite) => {
          const updated = {
            ...suite,
            schedule: {
              ...suite.schedule!,
              leaseUntil,
              leaseToken: "lease-token",
              leaseWorkerId: options.workerId,
              updatedAt: now,
              updatedBy: options.workerId
            }
          };
          harnessSuites.set(updated.suiteId, updated);
          return updated;
        });
      },
      getAgentJob: async (_queryNamespace: string, jobId: string) => jobs.get(jobId) ?? null,
      listAgentJobs: async (queryNamespace: string, agentId: string, limit = 100, filters = {}) => Array.from(jobs.values())
        .filter((job) => queryNamespace === namespace && job.agentId === agentId)
        .filter((job) => !filters.projectId || job.projectId === filters.projectId)
        .filter((job) => !filters.resourceId || job.resourceId === filters.resourceId)
        .filter((job) => !filters.resourceType || job.resourceType === filters.resourceType)
        .filter((job) => !filters.status || job.status === filters.status)
        .sort((left, right) => right.updatedAt.localeCompare(left.updatedAt) || right.jobId.localeCompare(left.jobId))
        .slice(0, limit),
      claimNextAgentJob: async (queryNamespace, options) => {
        const excludeProjectIds = normalizedExcludeProjectIds(options.excludeProjectIds);
        const candidate = Array.from(jobs.values())
          .filter((job) => queryNamespace === namespace)
          .filter((job) => !options.projectId || job.projectId === options.projectId)
          .filter((job) => !options.resourceId || job.resourceId === options.resourceId)
          .filter((job) => !options.resourceType || job.resourceType === options.resourceType)
          .filter((job) => !excludeProjectIds.includes(job.projectId))
          .filter((job) => job.status === "queued")
          .sort((left, right) => right.priority - left.priority || left.queuedAt.localeCompare(right.queuedAt))[0] ?? null;
        if (!candidate) return null;
        const claimed: PlatformAgentJobRecord = {
          ...candidate,
          status: "running",
          attempts: candidate.attempts + 1,
          updatedAt: "2026-05-31T00:00:00.000Z",
          updatedBy: options.workerId,
          workerId: options.workerId,
          leaseToken: "lease-token",
          leaseUntil: "2026-05-31T00:05:00.000Z"
        };
        jobs.set(claimed.jobId, claimed);
        return claimed;
      },
      getAgentRuntimeBudgetPolicy: async () => null,
      listAgentProviderUsageAlerts: async () => []
    },
    writeBatch: async (operations: PlatformPersistenceWriteOperation[]) => {
      for (const operation of operations) {
        if (operation.kind === "agent-draft.upsert") {
          stored.set(operation.draft.agentId, operation.draft);
        } else if (operation.kind === "agent-run.upsert") {
          runs.set(operation.run.runId, operation.run);
        } else if (operation.kind === "agent-harness-run.upsert") {
          harnessRuns.set(operation.run.harnessRunId, operation.run);
        } else if (operation.kind === "agent-harness-suite.upsert") {
          harnessSuites.set(operation.suite.suiteId, operation.suite);
        } else if (operation.kind === "agent-job.upsert") {
          jobs.set(operation.job.jobId, operation.job);
        }
      }
      await basePersistence.writeBatch(operations);
    }
  };
}

function normalizedExcludeProjectIds(values: string[] | undefined): string[] {
  return Array.from(new Set((values ?? []).map((value) => value.trim()).filter(Boolean)));
}
