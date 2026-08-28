import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type {
  ActionTypeDefinition,
  WriteExecutionOutboxRecord,
  WriteProposalRecord
} from "#shared/actions";
import type { OntologyRegistryResponse } from "#shared/ontology";
import type { PlatformProjectService } from "../../core/runtime/platform_runtime_services.js";
import { createPlatformActionObjectWriteAuthorizer } from "./platform_action_object_write_authorizer.js";

describe("platform Action object-write authorizer", () => {
  it("rechecks an existing object and blocks a currently protected property", async () => {
    let observedGroups: string[] | undefined;
    const authorize = createPlatformActionObjectWriteAuthorizer({
      actionTypes: () => [actionType("update")],
      ontology: { registry: () => ontologyRegistry() },
      projects: projectService(),
      objects: {
        get: async (_objectTypeId, _objectId, access) => {
          observedGroups = access?.principal?.groups;
          return {
            objectTypeId: "Passenger",
            objectId: "P-1",
            properties: { id: "P-1", phone: null },
            security: {
              decision: "allowed",
              mode: "object_policy",
              objectPolicyIds: ["passenger-access"],
              propertyPolicyIds: ["passenger-pii"],
              redactedPropertyIds: ["phone"],
              evaluatedAt: new Date(0).toISOString()
            }
          };
        }
      }
    });

    const result = await authorize(
      proposal("update", { phone: "+852-5555" }),
      outbox(),
      { id: "operator", groups: ["dispatchers"], source: "verified_session" }
    );

    assert.deepEqual(observedGroups, ["dispatchers"]);
    assert.match(result.blockers.join(" "), /cannot write protected property 'phone'/);
  });

  it("fails closed when the current principal can no longer see the target object", async () => {
    const authorize = createPlatformActionObjectWriteAuthorizer({
      actionTypes: () => [actionType("delete")],
      ontology: { registry: () => ontologyRegistry() },
      projects: projectService(),
      objects: { get: async () => null }
    });

    const result = await authorize(
      proposal("delete", {}),
      outbox(),
      { id: "operator", source: "verified_session" }
    );

    assert.match(result.blockers.join(" "), /not visible to the current principal/);
  });

  it("blocks a queued write when ActionType visibility was revoked after approval", async () => {
    let objectReads = 0;
    const authorize = createPlatformActionObjectWriteAuthorizer({
      actionTypes: () => [actionType("update")],
      ontology: { registry: () => ontologyRegistry() },
      projects: projectService(false),
      objects: { get: async () => { objectReads += 1; return null; } }
    });

    const result = await authorize(
      proposal("update", { phone: "+852-5555" }),
      outbox(),
      { id: "operator", source: "verified_session" }
    );

    assert.match(result.blockers.join(" "), /cannot view every ontology resource required by the Action/);
    assert.equal(objectReads, 0);
  });

  it("evaluates create candidates and does not let policy-management permission read through policy", async () => {
    const authorize = createPlatformActionObjectWriteAuthorizer({
      actionTypes: () => [actionType("create")],
      ontology: { registry: () => ontologyRegistry() },
      projects: projectService(),
      objects: { get: async () => { throw new Error("create must not read an existing object"); } }
    });

    const result = await authorize(
      proposal("create", { id: "P-2", phone: "+852-5555" }),
      outbox(),
      {
        id: "policy-manager",
        permissions: ["ontology.object-security.manage"],
        source: "verified_session"
      }
    );

    assert.match(result.blockers.join(" "), /denied by current object-security policy/);
  });

  it("blocks a current input object whose effective security exceeds the Action read boundary", async () => {
    const action = actionType("update");
    action.authorization = {
      accessConstraints: {
        enabled: true,
        version: "read-write-v1",
        read: securityBoundary({ markings: ["PASSENGER"] }),
        write: securityBoundary({})
      }
    };
    const authorize = createPlatformActionObjectWriteAuthorizer({
      actionTypes: () => [action],
      ontology: { registry: () => ontologyRegistry() },
      projects: projectService(),
      objects: { get: async () => passengerRecord() }
    });

    const result = await authorize(
      proposal("update", { phone: "+852-5555" }),
      outbox(),
      { id: "operator", markingIds: ["PASSENGER", "PII"], source: "verified_session" }
    );

    assert.match(result.blockers.join(" "), /read mandatory-marking boundary: PII/);
  });

  it("recomputes result security and blocks writes below the minimum boundary", async () => {
    const action = actionType("update");
    action.authorization = {
      accessConstraints: {
        enabled: true,
        version: "read-write-v1",
        read: securityBoundary({}),
        write: securityBoundary({ markings: ["PASSENGER", "EXPORT_CONTROLLED"] })
      }
    };
    const authorize = createPlatformActionObjectWriteAuthorizer({
      actionTypes: () => [action],
      ontology: { registry: () => ontologyRegistry() },
      projects: projectService(),
      objects: { get: async () => passengerRecord() }
    });

    const result = await authorize(
      proposal("update", { phone: "+852-5555" }),
      outbox(),
      { id: "operator", markingIds: ["PASSENGER", "PII"], source: "verified_session" }
    );

    assert.match(result.blockers.join(" "), /write mandatory-marking boundary: EXPORT_CONTROLLED/);
  });
});

function securityBoundary(input: { markings?: string[] }) {
  return {
    classification: { mode: "all" as const, markingIds: [] },
    mandatoryMarkingIds: input.markings ?? [],
    organizationIds: []
  };
}

function passengerRecord() {
  return {
    objectTypeId: "Passenger",
    objectId: "P-1",
    properties: { id: "P-1", phone: null },
    security: {
      decision: "allowed" as const,
      mode: "object_policy" as const,
      objectPolicyIds: ["passenger-access"],
      propertyPolicyIds: ["passenger-pii"],
      redactedPropertyIds: [],
      evaluatedAt: new Date(0).toISOString()
    }
  };
}

function actionType(kind: "create" | "update" | "delete"): ActionTypeDefinition {
  return {
    id: "Passenger.manage",
    version: "1.0.0",
    title: "Manage passenger",
    description: "Manage one passenger",
    operation: kind,
    objectTypes: ["Passenger"],
    ontology: {
      primaryObjectType: "Passenger",
      affectedObjectTypes: ["Passenger"],
      effectObjectTypes: ["Passenger"]
    },
    parameters: [],
    effects: [{
      id: `passenger-${kind}`,
      kind,
      target: "Passenger",
      targetObjectTypeId: "Passenger",
      description: kind,
      ...(kind === "update" || kind === "delete" ? { objectParameterId: "passenger" } : {})
    }],
    executionMode: "executor_v0",
    approvalRequired: true,
    riskLevel: "medium",
    executor: { name: "test", supported: true, notes: [] },
    validation: { submissionCriteria: [], preflightEvidence: [], warnings: [] },
    monitoring: { rules: [] },
    status: "ready"
  } as unknown as ActionTypeDefinition;
}

function proposal(kind: "create" | "update" | "delete", payload: Record<string, unknown>): WriteProposalRecord {
  return {
    proposalId: "proposal-1",
    projectId: "project-1",
    resourceId: "action-resource",
    resourceType: "action-type",
    organizationId: "org-1",
    spaceId: "space-1",
    requestedBy: "operator",
    createdAt: new Date(0).toISOString(),
    status: "approved",
    mode: "write_proposed",
    riskLevel: "medium",
    title: "Manage passenger",
    question: "Proceed?",
    operation: "unknown",
    actionTypeId: "Passenger.manage",
    actionTypeVersion: "1.0.0",
    target: "Passenger/P-1",
    rationale: "test",
    parameters: { passenger: { objectTypeId: "Passenger", objectId: "P-1" } },
    evidencePreview: [],
    actions: [{
      id: `passenger-${kind}`,
      label: kind,
      permission: "write",
      target: "Passenger/P-1",
      payloadPreview: payload,
      riskLevel: "medium"
    }],
    approvalRequired: true,
    separationOfDuties: true,
    blockedReason: ""
  };
}

function outbox(): WriteExecutionOutboxRecord {
  return {
    outboxId: "outbox-1",
    proposalId: "proposal-1",
    requestedBy: "operator",
    projectId: "project-1",
    organizationId: "org-1",
    spaceId: "space-1",
    operation: "unknown",
    status: "waiting_executor",
    attempt: 0,
    maxAttempts: 3,
    createdAt: new Date(0).toISOString(),
    updatedAt: new Date(0).toISOString(),
    readinessBlockers: [],
    readinessWarnings: [],
    realWriteEnabled: true,
    executorAttached: true
  };
}

function ontologyRegistry(): OntologyRegistryResponse {
  return {
    ok: true,
    kind: "ontology_registry",
    generatedAt: new Date(0).toISOString(),
    version: "1",
    objectTypes: [{
      id: "Passenger",
      label: "Passenger",
      description: "Passenger",
      category: "entity",
      primaryKey: "id",
      displayField: "id",
      dataSources: ["passengers"],
      properties: [
        { id: "id", label: "ID", type: "string", required: true },
        { id: "phone", label: "Phone", type: "string" }
      ],
      tools: [],
      security: {
        inheritance: "override",
        objectPolicies: [{
          id: "passenger-access",
          label: "Passenger access",
          status: "ready",
          markingIds: ["PASSENGER"]
        }],
        propertyPolicies: [{
          id: "passenger-pii",
          label: "Passenger PII",
          status: "ready",
          propertyIds: ["phone"],
          markingIds: ["PII"]
        }]
      }
    }],
    links: [],
    interfaces: [],
    sharedProperties: [],
    sourceMappings: [],
    actionTypes: [],
    summary: {} as OntologyRegistryResponse["summary"],
    governance: {} as OntologyRegistryResponse["governance"],
    configuration: {} as OntologyRegistryResponse["configuration"],
    gaps: [],
    nextActions: []
  } as unknown as OntologyRegistryResponse;
}

function projectService(resourceVisible = true): PlatformProjectService {
  const project = {
    projectId: "project-1",
    name: "Project One",
    portfolio: "Tests",
    role: "owner",
    status: "active",
    icon: "folder-close",
    createdAt: new Date(0).toISOString(),
    createdBy: "operator",
    updatedAt: new Date(0).toISOString(),
    updatedBy: "operator",
    tags: [],
    members: ["operator", "policy-manager"].map((principalId) => ({
      principalId,
      role: "owner" as const,
      addedAt: new Date(0).toISOString(),
      addedBy: "operator"
    })),
    ...(!resourceVisible ? {
      ontologyResourceAccess: [{
        resourceKind: "action_type" as const,
        resourceId: "Passenger.manage",
        inheritance: "restricted" as const,
        grants: [{ principalId: "different-user", capabilities: ["view" as const] }]
      }]
    } : {})
  } as const;
  return {
    getProject: async () => ({
      ok: true,
      kind: "platform_project",
      generatedAt: new Date(0).toISOString(),
      project
    }),
    hydrateOntologyResourceAccess: async () => project
  } as unknown as PlatformProjectService;
}
