import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type {
  ActionTypeDefinition,
  ActionTypeId,
  ActionTypeRegistryResponse,
  ActionTypeValidationAuditRecord,
  ActionTypeValidationRequest,
  ActionTypeValidationResponse,
  WriteProposalRequest
} from "#shared/actions";
import type { OntologyRegistryResponse } from "#shared/ontology";
import type { PlatformActionRegistryValidationResult } from "../validation/platform_action_registry_validation.js";
import type {
  PlatformActionService,
  PlatformObjectRecord,
  PlatformObjectService,
  PlatformObjectSetAccessRequest,
  PlatformSimulationService,
  PlatformSavedObjectSetResponse
} from "../../core/runtime/platform_runtime_services.js";
import type { SavedObjectSetTargetPolicy } from "../../core/runtime/runtime_env.js";
import { createScopedActionService } from "../registry/service.js";
import { prepareGovernedWriteProposalRequest } from "./write_proposal_request_service.js";

describe("governed write proposal request service", () => {
  it("keeps free-text proposal requests unchanged when saved ObjectSet targets are not required", async () => {
    const request: WriteProposalRequest = {
      question: "Update document title",
      operation: "update_document",
      target: "DOC-123"
    };

    const result = await prepareGovernedWriteProposalRequest(request, {
      targetPolicy: targetPolicy(false)
    });

    assert.equal(result.ok, true);
    assert.deepEqual(result.ok ? result.request : undefined, request);
  });

  it("blocks proposal creation when Action submission criteria fail", async () => {
    const definition: ActionTypeDefinition = {
      ...actionType("update_document"),
      submissionCriteria: {
        logic: "all",
        conditions: [{
          id: "document-open",
          left: { source: "parameter", parameterId: "document", propertyId: "status" },
          operator: "is",
          right: { source: "static", value: "Open" }
        }],
        failureMessage: "Document must be open."
      }
    };
    const result = await prepareGovernedWriteProposalRequest({
      question: "Update document title",
      operation: "update_document",
      parameters: { document: { properties: { status: "Closed" } } }
    }, {
      actions: actionService(definition),
      actionType: definition,
      objects: objectService(),
      principal: { id: "user-1", groups: [] },
      targetPolicy: targetPolicy(false)
    });

    assert.equal(result.ok, false);
    assert.equal(result.ok ? undefined : result.status, 422);
    assert.equal(result.ok ? undefined : result.body.error, "Document must be open.");
  });

  it("rejects missing required and out-of-range multiple-choice parameters before proposal creation", async () => {
    const definition: ActionTypeDefinition = {
      ...actionType("update_document"),
      parameters: [{
        id: "priority",
        label: "Priority",
        type: "enum",
        required: true,
        inputMode: "multiple_choice",
        enumValues: ["P0", "P1", "P2"]
      }]
    };
    const missing = await prepareGovernedWriteProposalRequest({
      question: "Update document priority",
      operation: "update_document"
    }, {
      actionType: definition,
      targetPolicy: targetPolicy(false)
    });
    const invalid = await prepareGovernedWriteProposalRequest({
      question: "Update document priority",
      operation: "update_document",
      parameters: { priority: "P3" }
    }, {
      actionType: definition,
      targetPolicy: targetPolicy(false)
    });

    assert.equal(missing.ok, false);
    assert.equal(missing.ok ? undefined : missing.status, 422);
    assert.equal(missing.ok ? undefined : missing.body.error, "Action parameter 'priority' is required.");
    assert.equal(invalid.ok, false);
    assert.equal(invalid.ok ? undefined : invalid.status, 422);
    assert.equal(invalid.ok ? undefined : invalid.body.error, "Action parameter 'priority' must be one of: P0, P1, P2.");
  });

  it("enforces official primitive, object-reference, and submission-criteria list limits", async () => {
    const primitiveDefinition: ActionTypeDefinition = {
      ...actionType("update_document"),
      parameters: [{
        id: "tags",
        label: "Tags",
        type: "array",
        required: true
      }]
    };
    const primitive = await prepareGovernedWriteProposalRequest({
      question: "Update document tags",
      operation: "update_document",
      parameters: { tags: Array.from({ length: 10_001 }, (_, index) => `tag-${index}`) }
    }, {
      actionType: primitiveDefinition,
      targetPolicy: targetPolicy(false)
    });

    const referencesDefinition: ActionTypeDefinition = {
      ...actionType("update_document"),
      parameters: [{
        id: "documents",
        label: "Documents",
        type: "object_ref",
        objectType: "Document",
        required: true
      }]
    };
    const references = await prepareGovernedWriteProposalRequest({
      question: "Update selected documents",
      operation: "update_document",
      parameters: {
        documents: Array.from({ length: 1_001 }, (_, index) => ({
          objectTypeId: "Document",
          objectId: `DOC-${index}`
        }))
      }
    }, {
      actionType: referencesDefinition,
      targetPolicy: targetPolicy(false)
    });

    const criteriaDefinition: ActionTypeDefinition = {
      ...primitiveDefinition,
      submissionCriteria: {
        logic: "all",
        conditions: [{
          id: "approved-tag",
          left: { source: "parameter", parameterId: "tags" },
          operator: "includes",
          right: { source: "static", value: "approved" }
        }],
        failureMessage: "An approved tag is required."
      }
    };
    const criteria = await prepareGovernedWriteProposalRequest({
      question: "Update document tags",
      operation: "update_document",
      parameters: {
        tags: ["approved", ...Array.from({ length: 1_000 }, (_, index) => `tag-${index}`)]
      }
    }, {
      actionType: criteriaDefinition,
      targetPolicy: targetPolicy(false)
    });

    assert.equal(primitive.ok ? undefined : primitive.body.error, "Action parameter 'tags' exceeds the 10,000 value limit.");
    assert.equal(references.ok ? undefined : references.body.error, "Action parameter 'documents' exceeds the 1,000 value limit.");
    assert.equal(criteria.ok ? undefined : criteria.body.error, "Action parameter 'tags' exceeds the 1,000 value limit for submission criteria.");
  });

  it("rejects saved ObjectSet targets above the official object edit limit", async () => {
    const definition = actionType("update_document");
    const result = await prepareGovernedWriteProposalRequest({
      question: "Update selected documents",
      operation: "update_document",
      savedObjectSetId: "set-1"
    }, {
      actions: actionService(definition),
      actionType: definition,
      objects: objectService(undefined, objectRecord(), 10_001),
      targetPolicy: targetPolicy(true)
    });

    assert.equal(result.ok, false);
    assert.equal(result.ok ? undefined : result.status, 422);
    assert.equal(
      result.ok ? undefined : result.body.error,
      "Action target exceeds the 10,000 object submission limit."
    );
  });

  it("evaluates object-property criteria from the authorized Object Index instead of client properties", async () => {
    const definition: ActionTypeDefinition = {
      ...actionType("update_document"),
      parameters: [{
        id: "document",
        label: "Document",
        type: "object_ref",
        objectType: "Document",
        required: true
      }],
      submissionCriteria: {
        logic: "all",
        conditions: [{
          id: "document-open",
          left: { source: "parameter", parameterId: "document", propertyId: "status" },
          operator: "is",
          right: { source: "static", value: "Open" }
        }],
        failureMessage: "Document must be open."
      }
    };
    const authoritativeRecord = {
      ...objectRecord(),
      properties: { ...objectRecord().properties, status: "Closed" }
    };
    const result = await prepareGovernedWriteProposalRequest({
      question: "Update document title",
      operation: "update_document",
      parameters: {
        document: {
          objectTypeId: "Document",
          objectId: "DOC-123",
          properties: { status: "Open" }
        }
      }
    }, {
      actions: actionService(definition),
      actionType: definition,
      objects: objectService(undefined, authoritativeRecord),
      access: { projectId: "project-one", organizationId: "org-one", spaceId: "space-one" },
      principal: { id: "user-1", groups: [] },
      targetPolicy: targetPolicy(false)
    });

    assert.equal(result.ok, false);
    assert.equal(result.ok ? undefined : result.status, 422);
    assert.equal(result.ok ? undefined : result.body.error, "Document must be open.");
  });

  it("blocks Action updates to properties redacted by object security", async () => {
    const definition: ActionTypeDefinition = {
      ...actionType("update_document"),
      parameters: [
        { id: "document", label: "Document", type: "object_ref", objectType: "Document", required: true },
        { id: "title", label: "Title", type: "string", required: true }
      ],
      effects: [{
        id: "update-document",
        kind: "update",
        target: "Document",
        targetObjectTypeId: "Document",
        objectParameterId: "document",
        description: "Update document title",
        propertyMappings: [{
          propertyId: "title",
          value: { source: "parameter", parameterId: "title" }
        }]
      }]
    };
    const securedRecord: PlatformObjectRecord = {
      ...objectRecord(),
      properties: { ...objectRecord().properties, title: null },
      security: {
        decision: "allowed",
        mode: "object_policy",
        objectPolicyIds: ["document-read"],
        propertyPolicyIds: ["document-sensitive"],
        redactedPropertyIds: ["title"],
        evaluatedAt: "2026-08-11T00:00:00.000Z"
      }
    };
    const result = await prepareGovernedWriteProposalRequest({
      question: "Update document title",
      operation: "update_document",
      parameters: {
        document: { objectTypeId: "Document", objectId: "DOC-123" },
        title: "New title"
      }
    }, {
      actionType: definition,
      objects: objectService(undefined, securedRecord),
      targetPolicy: targetPolicy(false)
    });

    assert.equal(result.ok, false);
    assert.equal(result.ok ? undefined : result.status, 422);
    assert.match(result.ok ? "" : result.body.error, /cannot write protected property 'title'/i);
  });

  it("blocks proposal inputs whose effective security exceeds the Action read boundary", async () => {
    const definition: ActionTypeDefinition = {
      ...actionType("update_document"),
      parameters: [{ id: "document", label: "Document", type: "object_ref", objectType: "Document", required: true }],
      authorization: {
        accessConstraints: {
          enabled: true,
          version: "read-write-v1",
          read: {
            classification: { mode: "all", markingIds: [] },
            mandatoryMarkingIds: ["INTERNAL"],
            organizationIds: []
          },
          write: {
            classification: { mode: "all", markingIds: [] },
            mandatoryMarkingIds: [],
            organizationIds: []
          }
        }
      }
    };
    const securedRecord: PlatformObjectRecord = {
      ...objectRecord(),
      security: {
        decision: "allowed",
        mode: "object_policy",
        objectPolicyIds: ["document-secret"],
        propertyPolicyIds: [],
        redactedPropertyIds: [],
        evaluatedAt: "2026-08-11T00:00:00.000Z"
      }
    };
    const result = await prepareGovernedWriteProposalRequest({
      question: "Update secret document",
      operation: "update_document",
      parameters: { document: { objectTypeId: "Document", objectId: "DOC-123" } }
    }, {
      actionType: definition,
      objects: objectService(undefined, securedRecord),
      ontology: {
        registry: () => ({
          objectTypes: [{
            id: "Document",
            security: {
              inheritance: "override",
              objectPolicies: [{
                id: "document-secret",
                label: "Secret documents",
                status: "ready",
                markingIds: ["SECRET"]
              }],
              propertyPolicies: []
            }
          }]
        } as unknown as OntologyRegistryResponse)
      },
      targetPolicy: targetPolicy(false)
    });

    assert.equal(result.ok, false);
    assert.match(result.ok ? "" : result.body.error, /read mandatory-marking boundary: SECRET/);
  });

  it("blocks Actions whose referenced object is hidden from the principal", async () => {
    const definition: ActionTypeDefinition = {
      ...actionType("update_document"),
      parameters: [{ id: "document", label: "Document", type: "object_ref", objectType: "Document", required: true }]
    };
    const hiddenObjects = {
      async get() { return null; }
    } as unknown as PlatformObjectService;
    const result = await prepareGovernedWriteProposalRequest({
      question: "Update hidden document",
      operation: "update_document",
      parameters: { document: { objectTypeId: "Document", objectId: "DOC-123" } }
    }, {
      actionType: definition,
      objects: hiddenObjects,
      targetPolicy: targetPolicy(false)
    });

    assert.equal(result.ok, false);
    assert.match(result.ok ? "" : result.body.error, /not visible to the current principal/i);
  });

  it("revalidates filtered object dropdown selections against the authorized Object Index", async () => {
    const definition: ActionTypeDefinition = {
      ...actionType("update_document"),
      parameters: [{
        id: "document",
        label: "Document",
        type: "object_ref",
        objectType: "Document",
        required: true,
        dropdown: {
          source: "object_set",
          objectTypeId: "Document",
          filters: [{
            id: "open-documents",
            propertyId: "status",
            values: [{ source: "static", value: "Open" }]
          }]
        }
      }]
    };
    const result = await prepareGovernedWriteProposalRequest({
      question: "Update document title",
      operation: "update_document",
      parameters: { document: "DOC-123" }
    }, {
      actionType: definition,
      objects: objectService(undefined, {
        ...objectRecord(),
        properties: { ...objectRecord().properties, status: "Closed" }
      }),
      access: { projectId: "project-one", organizationId: "org-one", spaceId: "space-one" },
      principal: { id: "user-1", groups: [] },
      targetPolicy: targetPolicy(false)
    });

    assert.equal(result.ok, false);
    assert.equal(result.ok ? undefined : result.status, 422);
    assert.equal(
      result.ok ? undefined : result.body.error,
      "Action parameter 'document' must be selected from its authorized filtered dropdown."
    );
  });

  it("resolves hidden current-object defaults from the governed target and ignores client overrides", async () => {
    const definition: ActionTypeDefinition = {
      ...actionType("update_document"),
      parameters: [{
        id: "document",
        label: "Document",
        type: "object_ref",
        objectType: "Document",
        required: true,
        inputMode: "read_only",
        visibility: "hidden",
        defaultValue: { kind: "current_object" }
      }]
    };
    const result = await prepareGovernedWriteProposalRequest({
      question: "Update document title",
      operation: "update_document",
      target: "DOC-123",
      parameters: {
        document: { objectTypeId: "Document", objectId: "ATTACKER-CONTROLLED" }
      }
    }, {
      actions: actionService(definition),
      actionType: definition,
      objects: objectService(),
      principal: { id: "user-1", groups: [] },
      targetPolicy: targetPolicy(false)
    });

    assert.equal(result.ok, true);
    assert.deepEqual(result.ok ? result.request.parameters?.document : undefined, {
      objectTypeId: "Document",
      objectId: "DOC-123"
    });
  });

  it("resolves object-property defaults from the authorized Object Index", async () => {
    const definition: ActionTypeDefinition = {
      ...actionType("update_document"),
      parameters: [{
        id: "document",
        label: "Document",
        type: "object_ref",
        objectType: "Document",
        required: true
      }, {
        id: "title",
        label: "Title",
        type: "string",
        required: true,
        inputMode: "read_only",
        defaultValue: {
          kind: "object_property",
          objectParameterId: "document",
          propertyId: "title"
        }
      }]
    };
    const result = await prepareGovernedWriteProposalRequest({
      question: "Use the current document title",
      operation: "update_document",
      parameters: {
        document: {
          objectTypeId: "Document",
          objectId: "DOC-123",
          properties: { title: "Attacker supplied title" }
        },
        title: "Attacker override"
      }
    }, {
      actionType: definition,
      objects: objectService(),
      access: { projectId: "project-one", organizationId: "org-one", spaceId: "space-one" },
      principal: { id: "user-1", groups: [] },
      targetPolicy: targetPolicy(false)
    });

    assert.equal(result.ok, true);
    assert.equal(result.ok ? result.request.parameters?.title : undefined, "Pump manual");
  });

  it("fails closed when an object-property default cannot use an authoritative object lookup", async () => {
    const definition: ActionTypeDefinition = {
      ...actionType("update_document"),
      parameters: [{
        id: "document",
        label: "Document",
        type: "object_ref",
        objectType: "Document",
        required: true
      }, {
        id: "title",
        label: "Title",
        type: "string",
        required: true,
        inputMode: "read_only",
        defaultValue: {
          kind: "object_property",
          objectParameterId: "document",
          propertyId: "title"
        }
      }]
    };
    const result = await prepareGovernedWriteProposalRequest({
      question: "Use the current document title",
      operation: "update_document",
      parameters: { document: { objectTypeId: "Document", objectId: "DOC-123" } }
    }, {
      actionType: definition,
      principal: { id: "user-1", groups: [] },
      targetPolicy: targetPolicy(false)
    });

    assert.equal(result.ok, false);
    assert.equal(result.ok ? undefined : result.status, 501);
    assert.equal(
      result.ok ? undefined : result.body.error,
      "authoritative object lookup is unavailable for Action parameter defaults"
    );
  });

  it("applies only the first matching parameter override and validates its effective requiredness", async () => {
    const definition: ActionTypeDefinition = {
      ...actionType("update_document"),
      parameters: [{
        id: "justification",
        label: "Justification",
        type: "string",
        required: false,
        visibility: "hidden",
        overrides: [{
          id: "manager-requires-justification",
          version: "expression-v1",
          condition: {
            id: "manager",
            left: { source: "current_user", userAttribute: "group_ids" },
            operator: "includes",
            right: { source: "static", value: "manager" }
          },
          when: {
            id: "manager-requires-justification-when",
            kind: "group",
            operator: "all",
            failureMessage: "",
            children: [{
              kind: "condition",
              condition: {
                id: "manager",
                left: { source: "current_user", userAttribute: "group_ids" },
                operator: "includes",
                right: { source: "static", value: "manager" }
              },
              failureMessage: ""
            }, {
              kind: "condition",
              condition: {
                id: "manager-identity",
                left: { source: "current_user", userAttribute: "id" },
                operator: "is",
                right: { source: "static", value: "manager-1" }
              },
              failureMessage: ""
            }]
          },
          required: true,
          visibility: "visible",
          inputMode: "user_input",
          constraints: { minLength: 20, pattern: "review" }
        }, {
          id: "later-manager-default",
          version: "expression-v1",
          condition: {
            id: "manager-again",
            left: { source: "current_user", userAttribute: "group_ids" },
            operator: "includes",
            right: { source: "static", value: "manager" }
          },
          when: {
            id: "later-manager-default-when",
            kind: "group",
            operator: "all",
            failureMessage: "",
            children: [{
              kind: "condition",
              condition: {
                id: "manager-again",
                left: { source: "current_user", userAttribute: "group_ids" },
                operator: "includes",
                right: { source: "static", value: "manager" }
              },
              failureMessage: ""
            }]
          },
          required: false,
          inputMode: "read_only",
          defaultValue: { kind: "static", value: "later override" }
        }]
      }]
    };
    const missing = await prepareGovernedWriteProposalRequest({
      question: "Update document",
      operation: "update_document"
    }, {
      actionType: definition,
      principal: { id: "manager-1", groups: ["manager"] },
      targetPolicy: targetPolicy(false)
    });
    const supplied = await prepareGovernedWriteProposalRequest({
      question: "Update document",
      operation: "update_document",
      parameters: { justification: "Manager reviewed the change" }
    }, {
      actionType: definition,
      principal: { id: "manager-1", groups: ["manager"] },
      targetPolicy: targetPolicy(false)
    });
    const tooShort = await prepareGovernedWriteProposalRequest({
      question: "Update document",
      operation: "update_document",
      parameters: { justification: "review" }
    }, {
      actionType: definition,
      principal: { id: "manager-1", groups: ["manager"] },
      targetPolicy: targetPolicy(false)
    });

    assert.equal(missing.ok, false);
    assert.equal(missing.ok ? undefined : missing.body.error, "Action parameter 'justification' is required.");
    assert.equal(supplied.ok, true);
    assert.equal(tooShort.ok, false);
    assert.equal(
      tooShort.ok ? undefined : tooShort.body.error,
      "Action parameter 'justification' must contain at least 20 characters."
    );
    assert.equal(
      supplied.ok ? supplied.request.parameters?.justification : undefined,
      "Manager reviewed the change"
    );
  });

  it("evaluates parameter override object properties from the authorized Object Index", async () => {
    const definition: ActionTypeDefinition = {
      ...actionType("update_document"),
      parameters: [{
        id: "document",
        label: "Document",
        type: "object_ref",
        objectType: "Document",
        required: true
      }, {
        id: "approval_note",
        label: "Approval note",
        type: "string",
        required: false,
        visibility: "hidden",
        overrides: [{
          id: "restricted-document",
          condition: {
            id: "classification",
            left: { source: "parameter", parameterId: "document", propertyId: "classification" },
            operator: "is",
            right: { source: "static", value: "Restricted" }
          },
          required: true,
          visibility: "visible"
        }]
      }]
    };
    const record = {
      ...objectRecord(),
      properties: { ...objectRecord().properties, classification: "Restricted" }
    };
    const result = await prepareGovernedWriteProposalRequest({
      question: "Update document",
      operation: "update_document",
      parameters: {
        document: {
          objectTypeId: "Document",
          objectId: "DOC-123",
          properties: { classification: "Public" }
        }
      }
    }, {
      actionType: definition,
      objects: objectService(undefined, record),
      access: { projectId: "project-one", organizationId: "org-one", spaceId: "space-one" },
      principal: { id: "user-1", groups: [] },
      targetPolicy: targetPolicy(false)
    });

    assert.equal(result.ok, false);
    assert.equal(result.ok ? undefined : result.body.error, "Action parameter 'approval_note' is required.");
  });

  it("requires action target validation support when saved ObjectSet targets are required", async () => {
    const result = await prepareGovernedWriteProposalRequest({
      question: "Update document title",
      operation: "update_document",
      target: "DOC-123"
    }, {
      targetPolicy: targetPolicy(true)
    });

    assert.equal(result.ok, false);
    assert.equal(result.ok ? undefined : result.status, 501);
    assert.equal(result.ok ? undefined : result.body.error, "action target validation is not supported by this runtime");
  });

  it("requires an operation before validating saved ObjectSet targets", async () => {
    const result = await prepareGovernedWriteProposalRequest({
      question: "Update document title",
      savedObjectSetId: "set-1"
    }, {
      actions: actionService(),
      targetPolicy: targetPolicy(false)
    });

    assert.equal(result.ok, false);
    assert.equal(result.ok ? undefined : result.status, 400);
    assert.equal(result.ok ? undefined : result.body.error, "operation is required when savedObjectSetId is provided");
  });

  it("enriches saved ObjectSet proposal requests with validated execution targets", async () => {
    const result = await prepareGovernedWriteProposalRequest({
      question: "Update document title",
      operation: "update_document",
      savedObjectSetId: "set-1"
    }, {
      actions: actionService(),
      objects: objectService(),
      targetPolicy: targetPolicy(false)
    });

    assert.equal(result.ok, true);
    if (!result.ok) return;
    assert.equal(result.request.target, "Selected documents");
    assert.equal(result.request.executionTarget?.kind, "saved_object_set");
    assert.equal(result.request.targetValidation?.ok, true);
    assert.equal(result.request.targetValidation?.summary.savedObjectSetBound, true);
  });

  it("passes project-scoped ObjectSet access into proposal target validation", async () => {
    let capturedAccess: PlatformObjectSetAccessRequest | undefined;
    const result = await prepareGovernedWriteProposalRequest({
      question: "Update Windchill document",
      operation: "update_document",
      savedObjectSetId: "set-1"
    }, {
      actions: actionService(),
      objects: objectService((access) => {
        capturedAccess = access;
        return access?.projectId === "demo-manufacturing-ops" ? undefined : "project scope missing";
      }),
      access: {
        mode: "use",
        projectId: "demo-manufacturing-ops",
        principal: { id: "admin", roles: ["admin"], groups: [], permissions: [] }
      },
      targetPolicy: targetPolicy(false)
    });

    assert.equal(result.ok, true);
    assert.equal(capturedAccess?.mode, "use");
    assert.equal(capturedAccess?.projectId, "demo-manufacturing-ops");
  });

  it("fails closed when a proposal cites Simulation evidence without a ledger validator", async () => {
    const result = await prepareGovernedWriteProposalRequest(simulationProposalRequest(), {
      targetPolicy: targetPolicy(false)
    });

    assert.equal(result.ok, false);
    assert.equal(result.ok ? undefined : result.status, 501);
    assert.deepEqual(
      result.ok ? undefined : result.body.simulationEvidenceValidation?.blockers,
      ["simulation_runtime_unavailable"]
    );
  });

  it("accepts only committed, profile-bound Simulation recommendations in project scope", async () => {
    const scopes: unknown[] = [];
    const result = await prepareGovernedWriteProposalRequest(simulationProposalRequest(), {
      simulation: simulationService(scopes),
      simulationScope: { projectId: "project-singapore" },
      targetPolicy: targetPolicy(false)
    });

    assert.equal(result.ok, true);
    assert.equal(scopes.length, 2);
    assert.deepEqual(scopes, [
      { projectId: "project-singapore" },
      { projectId: "project-singapore" }
    ]);
  });

  it("rejects a client-supplied event that is not committed to the candidate run", async () => {
    const request = simulationProposalRequest();
    request.simulationEvidence = {
      ...request.simulationEvidence!,
      eventIds: ["event-forged"]
    };
    const result = await prepareGovernedWriteProposalRequest(request, {
      simulation: simulationService([]),
      simulationScope: { projectId: "project-singapore" },
      targetPolicy: targetPolicy(false)
    });

    assert.equal(result.ok, false);
    assert.equal(result.ok ? undefined : result.status, 422);
    assert.ok(result.ok ? false : result.body.simulationEvidenceValidation?.blockers.includes("event_not_committed_to_candidate_run"));
    assert.ok(result.ok ? false : result.body.simulationEvidenceValidation?.blockers.includes("action_not_recommended_by_committed_simulation_event"));
  });

  it("validates Struct submissions field-by-field and rejects unknown fields", async () => {
    const definition: ActionTypeDefinition = {
      ...actionType("update_document_location"),
      operation: "unknown",
      parameters: [{
        id: "location",
        label: "Location",
        type: "struct",
        required: true,
        structTypeId: "struct:location",
        structFields: [
          { id: "name", label: "Name", type: "string", required: true, minLength: 2 },
          { id: "latitude", label: "Latitude", type: "double", required: true, min: -90, max: 90 },
          { id: "capturedAt", label: "Captured at", type: "timestamp", required: false }
        ]
      }]
    };
    const accepted = await prepareGovernedWriteProposalRequest({
      actionTypeId: definition.id,
      question: "Update location",
      operation: "unknown",
      parameters: {
        location: {
          name: "Dock",
          latitude: 1.25,
          capturedAt: "2026-07-28T08:00:00.000Z"
        }
      }
    }, {
      actions: actionService(definition),
      actionType: definition,
      targetPolicy: targetPolicy(false)
    });
    assert.equal(accepted.ok, true);

    const rejected = await prepareGovernedWriteProposalRequest({
      actionTypeId: definition.id,
      question: "Update location",
      operation: "unknown",
      parameters: {
        location: {
          name: "Dock",
          latitude: 1.25,
          forged: "not in schema"
        }
      }
    }, {
      actions: actionService(definition),
      actionType: definition,
      targetPolicy: targetPolicy(false)
    });
    assert.equal(rejected.ok, false);
    assert.equal(rejected.ok ? undefined : rejected.status, 422);
    assert.match(rejected.ok ? "" : rejected.body.error, /unknown struct field 'forged'/);
  });
});

function simulationProposalRequest(): WriteProposalRequest {
  return {
    question: "Submit the selected port-call resolution for approval",
    actionTypeId: "sg.maritime.propose_readiness_resolution",
    parameters: {
      portCall: "port-call-one",
      simulationRunId: "run-candidate",
      decisionOptionId: "decision-option:run-candidate:B",
      strategy: "switch_compatible_berth",
      rationale: "Non-dominated governed option"
    },
    simulationEvidence: {
      candidateRunId: "run-candidate",
      eventIds: ["event-recommendation"],
      metricIds: ["metric-wait"],
      profileBinding: {
        profileId: "maritime.port_call_decision/v1",
        profileVersion: "1",
        inputSchemaVersion: "1",
        executionMode: "inline",
        rulePack: { id: "maritime.port_call_constraints", version: "1" },
        predictionModel: { id: "maritime.port_call_baseline", version: "1" },
        solver: { id: "maritime.port_call_pareto", version: "1" },
        parametersHash: "sha256:parameters"
      }
    }
  };
}

function simulationService(scopes: unknown[]): Pick<PlatformSimulationService, "getRun" | "proposalEvidence"> {
  const profileBinding = simulationProposalRequest().simulationEvidence!.profileBinding;
  return {
    async getRun(runId, scope) {
      scopes.push(scope);
      if (runId !== "run-candidate") return null;
      return {
        ok: true,
        kind: "simulation_run",
        generatedAt: "2026-07-22T00:00:00.000Z",
        run: {
          runId,
          scenarioId: "scenario-one",
          profile: profileBinding.profileId,
          profileBinding,
          status: "running",
          clockMode: "manual",
          currentTick: 1,
          snapshot: {},
          parameters: {},
          ledger: {
            authority: "backend_ledger",
            committedTicks: 1,
            lastCommittedTick: 1,
            updatedAt: "2026-07-22T00:00:00.000Z"
          },
          createdAt: "2026-07-22T00:00:00.000Z",
          updatedAt: "2026-07-22T00:00:00.000Z"
        }
      };
    },
    async proposalEvidence(request, scope) {
      scopes.push(scope);
      return {
        kind: "simulation_proposal_evidence",
        limit: request.limit ?? 1000,
        runId: request.runId,
        evidence: {
          eventIds: ["event-recommendation"],
          generatedAt: "2026-07-22T00:00:00.000Z",
          metricIds: ["metric-wait"],
          objectStateRefs: [],
          profileBinding,
          proposalActions: [{
            actionTypeId: "sg.maritime.propose_readiness_resolution",
            eventId: "event-recommendation",
            parameters: simulationProposalRequest().parameters!,
            targetObjectIds: ["port-call-one"]
          }],
          runId: request.runId,
          scenarioId: "scenario-one"
        }
      };
    }
  };
}

function actionService(definition?: ActionTypeDefinition): PlatformActionService {
  return createScopedActionService({
    registry(): ActionTypeRegistryResponse {
      throw new Error("not used");
    },
    validateRegistry(): PlatformActionRegistryValidationResult {
      throw new Error("not used");
    },
    get(actionTypeId: ActionTypeId): ActionTypeDefinition {
      return definition ?? actionType(actionTypeId);
    },
    async listValidations(_limit: number): Promise<ActionTypeValidationAuditRecord[]> {
      return [];
    },
    async getValidation(_validationId: string): Promise<ActionTypeValidationAuditRecord> {
      throw new Error("not used");
    },
    async validate(actionTypeId: ActionTypeId, request: ActionTypeValidationRequest): Promise<ActionTypeValidationResponse> {
      return {
        ok: true,
        kind: "action_type_validation",
        generatedAt: "2026-05-24T00:00:00.000Z",
        actionType: definition ?? actionType(actionTypeId),
        phase: request.phase ?? "proposal",
        target: request.target,
        executionTarget: request.executionTarget,
        targetValidation: request.targetValidation,
        evidencePackages: [],
        checks: [],
        missingParameters: [],
        missingEvidence: [],
        blockedReasons: [],
        warnings: [],
        nextActions: []
      };
    }
  });
}

function objectService(
  denyReason?: (access?: PlatformObjectSetAccessRequest) => string | undefined,
  record: PlatformObjectRecord = objectRecord(),
  objectSetTotal = 1
): PlatformObjectService {
  return {
    async get(objectTypeId: string, objectId: string): Promise<PlatformObjectRecord | null> {
      return record.objectTypeId === objectTypeId && record.objectId === objectId ? record : null;
    },
    async getSavedObjectSet(_objectSetId: string, access?: PlatformObjectSetAccessRequest): Promise<PlatformSavedObjectSetResponse> {
      const reason = denyReason?.(access);
      if (reason) {
        return {
          ok: true,
          kind: "saved_object_set",
          generatedAt: "2026-05-24T00:00:00.000Z",
          objectSet: savedObjectSet(objectSetTotal),
          records: [],
          access: {
            ok: false,
            mode: "use",
            checkedAt: "2026-05-24T00:00:00.000Z",
            reason,
            policyId: "project"
          }
        };
      }
      return {
        ok: true,
        kind: "saved_object_set",
        generatedAt: "2026-05-24T00:00:00.000Z",
        objectSet: savedObjectSet(objectSetTotal),
        records: [record]
      };
    }
  } as unknown as PlatformObjectService;
}

function savedObjectSet(total = 1): PlatformSavedObjectSetResponse["objectSet"] {
  return {
    objectSetId: "set-1",
    sourceObjectSetId: "source-set-1",
    name: "Selected documents",
    query: { objectTypeId: "Document" },
    objectTypeId: "Document",
    total,
    objectIds: ["DOC-123"],
    membershipVersion: "membership-v1",
    savedAt: "2026-05-24T00:00:00.000Z",
    updatedAt: "2026-05-24T00:00:00.000Z"
  };
}

function objectRecord(): PlatformObjectRecord {
  return {
    objectTypeId: "Document",
    objectId: "DOC-123",
    displayName: "Document 123",
    properties: {
      number: "DOC-123",
      title: "Pump manual"
    }
  };
}

function actionType(id: ActionTypeId): ActionTypeDefinition {
  return {
    id,
    version: "1.0.0",
    title: "Update document",
    description: "Update document metadata",
    operation: id,
    objectTypes: ["Document"],
    ontology: {
      primaryObjectType: "Document",
      affectedObjectTypes: [],
      effectObjectTypes: []
    },
    riskLevel: "medium",
    executionMode: "proposal_only",
    approvalRequired: true,
    realWriteEnvironmentFlag: "PLATFORM_ENABLE_REAL_WRITES",
    parameters: [],
    validationRules: [],
    effects: [],
    requiredToolboxes: [],
    guardrails: []
  };
}

function targetPolicy(requireSavedObjectSet: boolean): SavedObjectSetTargetPolicy {
  return {
    requireSavedObjectSet,
    source: "explicit_env",
    realWritesEnabled: false,
    configuredValue: requireSavedObjectSet,
    envFlag: "PLATFORM_REQUIRE_SAVED_OBJECT_SET_TARGETS"
  };
}
