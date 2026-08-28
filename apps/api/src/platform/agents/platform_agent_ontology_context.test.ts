import assert from "node:assert/strict";
import test from "node:test";
import type {
  PlatformAgentDraftRecord,
  PlatformAgentRetrievalContextBinding,
  PlatformAgentRunRequest
} from "#shared/agents";
import type {
  PlatformObjectService,
  PlatformObjectSetAccessRequest
} from "../../core/runtime/platform_runtime_services.js";
import { loadOntologyRetrievalContext } from "./platform_agent_ontology_context.js";

function draft(
  variables: PlatformAgentDraftRecord["variables"] = []
): PlatformAgentDraftRecord {
  return {
    agentId: "agent-1",
    projectId: "project-1",
    name: "Agent",
    description: "Ontology retrieval test agent",
    agentType: "standard",
    status: "draft",
    resourceId: "resource-agent-1",
    resourceType: "runtime-agent",
    projectBinding: {
      projectId: "project-1",
      resourceId: "resource-agent-1",
      resourceType: "runtime-agent"
    },
    locationPath: "/Foundry Platform/Agents",
    createdAt: "2026-07-30T00:00:00.000Z",
    updatedAt: "2026-07-30T00:00:00.000Z",
    createdBy: "user-1",
    updatedBy: "user-1",
    version: 1,
    model: "test",
    temperature: 0,
    instructions: "",
    variables,
    toolNames: [],
    objectSetIds: [],
    governance: {
      citationsRequired: true,
      approvalRequiredForWrites: true,
      feedbackEnabled: true
    }
  } as PlatformAgentDraftRecord;
}

function objectServiceMock(
  implementation: Partial<PlatformObjectService>
): PlatformObjectService {
  return implementation as PlatformObjectService;
}

const request = {
  projectId: "project-1",
  projectBinding: { projectId: "project-1" },
  actor: "user-1",
  credentialActor: {
    organizationId: "org-1",
    spaceId: "space-1",
    displayName: "Test User"
  }
} as PlatformAgentRunRequest;

function verifiedObjectAccess(projectId: string | undefined): PlatformObjectSetAccessRequest {
  return {
    organizationId: "org-1",
    spaceId: "space-1",
    ...(projectId ? { projectId } : {}),
    mode: "read",
    principal: {
      id: "user-1",
      roles: ["operations"],
      groups: ["group-port-readers"],
      permissions: ["ontology:objects:read"],
      source: "verified_session"
    }
  };
}

function ontologyContext(
  patch: Partial<PlatformAgentRetrievalContextBinding> = {}
): PlatformAgentRetrievalContextBinding {
  return {
    contextId: "ontology-1",
    sourceType: "ontology",
    title: "Ports",
    ontologyInputMode: "static",
    ontologyRetrievalMode: "fixed",
    objectTypeId: "Port",
    propertyIds: ["status"],
    limit: 2,
    ...patch
  };
}

test("static Ontology context queries within the verified project scope and prints selected properties", async () => {
  let observed: Parameters<PlatformObjectService["query"]> | undefined;
  const objects = objectServiceMock({
    query: async (...args: Parameters<PlatformObjectService["query"]>) => {
      observed = args;
      return {
        ok: true as const,
        kind: "object_query" as const,
        generatedAt: "2026-07-30T00:00:00.000Z",
        total: 1,
        items: [{
          objectTypeId: "Port",
          objectId: "port-1",
          displayName: "Singapore",
          properties: { status: "ready", secret: "not-printed" }
        }],
        page: { limit: 2, nextCursor: null }
      };
    }
  });

  const result = await loadOntologyRetrievalContext({
    context: ontologyContext(),
    draft: draft(),
    userInput: "ready ports",
    request,
    objects,
    objectAccess: verifiedObjectAccess("project-1")
  });

  assert.equal(result.resultCount, 1);
  assert.equal(result.trace.status, "completed");
  assert.equal(observed?.[0].projectId, "project-1");
  assert.equal(observed?.[1]?.organizationId, "org-1");
  assert.equal(observed?.[1]?.principal?.id, "user-1");
  assert.match(result.text ?? "", /"status":"ready"/);
  assert.doesNotMatch(result.text ?? "", /not-printed/);
});

test("variable semantic Ontology context constrains search to Saved ObjectSet membership", async () => {
  let observedQuery: Parameters<PlatformObjectService["query"]>[0] | undefined;
  let observedObjectSetId: string | undefined;
  const objects = objectServiceMock({
    getSavedObjectSet: async (objectSetId) => {
      observedObjectSetId = objectSetId;
      return ({
      ok: true as const,
      kind: "saved_object_set" as const,
      generatedAt: "2026-07-30T00:00:00.000Z",
      objectSet: {
        objectSetId: "ports-ready",
        sourceObjectSetId: "ports-ready",
        name: "Ready ports",
        projectId: "project-1",
        query: { objectTypeId: "Port" },
        objectTypeId: "Port",
        total: 2,
        objectIds: ["port-1", "port-2"],
        membershipVersion: "v1",
        savedAt: "2026-07-30T00:00:00.000Z",
        updatedAt: "2026-07-30T00:00:00.000Z"
      },
      records: []
    });
    },
    query: async (query: Parameters<PlatformObjectService["query"]>[0]) => {
      observedQuery = query;
      return {
        ok: true as const,
        kind: "object_query" as const,
        generatedAt: "2026-07-30T00:00:00.000Z",
        total: 1,
        items: [{
          objectTypeId: "Port",
          objectId: "port-2",
          properties: { status: "ready" }
        }],
        page: { limit: 2, nextCursor: null }
      };
    }
  });

  const result = await loadOntologyRetrievalContext({
    context: ontologyContext({
      ontologyInputMode: "variable",
      ontologyRetrievalMode: "semantic",
      inputVariableId: "selected-ports"
    }),
    draft: draft([{
      variableId: "selected-ports",
      kind: "objectSet",
      name: "Selected ports",
      savedObjectSetId: "ports-ready",
      objectTypeId: "Port"
    }]),
    userInput: "which port is ready",
    variables: {
      "selected-ports": {
        type: "objectSet",
        ontology: "maritime",
        objectSet: {
          type: "reference",
          reference: "ri.object-set.main.temporary-object-set.ports-ready"
        }
      }
    },
    request,
    objects,
    objectAccess: verifiedObjectAccess("project-1")
  });

  assert.equal(result.resultCount, 1);
  assert.equal(observedQuery?.query, "which port is ready");
  assert.deepEqual(observedQuery?.filterExpression, {
    kind: "object_ids",
    objectIds: ["port-1", "port-2"]
  });
  assert.equal(observedObjectSetId, "ri.object-set.main.temporary-object-set.ports-ready");
  assert.equal(result.trace.objectSetId, "ri.object-set.main.temporary-object-set.ports-ready");
});

test("Ontology context fails closed when project scope is missing", async () => {
  const scopedDraft = draft();
  const result = await loadOntologyRetrievalContext({
    context: ontologyContext({ projectId: undefined }),
    draft: {
      ...scopedDraft,
      projectId: undefined,
      projectBinding: undefined
    } as unknown as PlatformAgentDraftRecord,
    userInput: "ports",
    request: { actor: "user-1" } as PlatformAgentRunRequest,
    objects: objectServiceMock({ query: async () => { throw new Error("must not query"); } }),
    objectAccess: verifiedObjectAccess(undefined)
  });
  assert.equal(result.resultCount, 0);
  assert.equal(result.trace.reason, "missing_project_scope");
});
