import assert from "node:assert/strict";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { describe, it } from "node:test";
import type {
  ActionTypeDefinition,
  WriteExecutionResponse,
  WriteProposalRecord,
  WriteProposalRequest,
  WriteProposalResponse
} from "#shared/actions";
import { SIMULATION_WORKER_FLEET_CAPACITY_CHANGE_ACTION_TYPE_ID } from "#shared/simulation";
import type {
  PlatformActionService,
  PlatformObjectService,
  PlatformObjectSetAccessRequest,
  PlatformWriteDryRunService,
  PlatformWriteExecutionService,
  PlatformWriteProposalService
} from "../core/runtime/platform_runtime_services.js";
import type { PlatformPersistenceService } from "../core/persistence/platform_persistence_service.js";
import { createMemoryPlatformPersistence } from "../core/persistence/platform_persistence_memory.js";
import type {
  PlatformAuthService,
  PlatformAuthUser
} from "../platform/identity/platform_auth.js";
import type {
  PlatformProjectAccessOptions,
  PlatformProjectOntologyResourceAccessPolicy,
  PlatformProjectRecord,
  PlatformProjectService
} from "../platform/projects/platform_project_contract.js";
import { projectManageAccessElevation } from "../platform/projects/platform_project_access_elevation.js";
import {
  DeveloperApplicationError,
  type DeveloperApplicationService
} from "../platform/developer-applications/developer_application_service.js";
import type { SimulationWorkerFleetCapacityHandoffService } from "../platform/simulation/simulation_worker_fleet_capacity_handoff_service.js";
import { routeErrorBody, routeErrorStatus } from "../http/route_helpers.js";
import { governedWriteSimulationEvidenceScope, handleGovernedWriteRoutes } from "./governed_write.js";
import type { PlatformActionBranchService } from "../actions/branching/action_branch_service.js";

type JsonObject = Record<string, unknown>;

interface ApiResponse {
  status: number;
  body: JsonObject;
}

interface ApiRequestOptions {
  method?: string;
  body?: unknown;
  headers?: Record<string, string>;
}

describe("governed write routes", () => {
  it("reads Simulation evidence at project scope while the Proposal remains application-resource scoped", () => {
    assert.deepEqual(governedWriteSimulationEvidenceScope({
      projectId: "project-one",
      resourceId: "application-one",
      resourceType: "runtime-application",
      actor: "operator-one",
      actorGroups: ["operators"],
      organizationId: "org-one",
      spaceId: "space-one"
    } as never), {
      projectId: "project-one",
      actor: "operator-one",
      actorGroups: ["operators"],
      organizationId: "org-one",
      spaceId: "space-one"
    });
  });

  it("propagates only server-issued project elevation into Simulation evidence scope", () => {
    const issued = projectManageAccessElevation("operator-one");
    const scope = governedWriteSimulationEvidenceScope({
      projectId: "project-one",
      actor: "operator-one",
      ...issued
    });
    assert.equal(scope.unrestricted, true);
    assert.equal(scope.elevation, issued.elevation);
    assert.throws(
      () => governedWriteSimulationEvidenceScope({
        projectId: "project-one",
        actor: "operator-one",
        unrestricted: true
      }),
      /authorization evidence/i
    );
  });

  it("uses authenticated session principals for saved ObjectSet proposal validation", async () => {
    let capturedAccess: PlatformObjectSetAccessRequest | undefined;
    let createdRequest: WriteProposalRequest | undefined;

    await withGovernedWriteApi(async ({ request }) => {
      const response = await request("/api/proposals?projectId=project-one", {
        method: "POST",
        headers: { "X-Platform-Principal": "header-actor" },
        body: {
          question: "Create a document from this set",
          operation: "create_document",
          savedObjectSetId: "object-set-one"
        } satisfies WriteProposalRequest
      });

      assert.equal(response.status, 200, JSON.stringify(response.body));
      assert.equal((response.body.proposal as JsonObject).proposalId, "proposal-one");
      assert.equal(capturedAccess?.mode, "use");
      assert.equal(capturedAccess?.principal?.id, "session-operator");
      assert.equal(capturedAccess?.principal?.source, "verified_session");
      assert.equal(createdRequest?.savedObjectSetId, "object-set-one");
      assert.equal((createdRequest as unknown as JsonObject | undefined)?.projectId, "project-one");
      assert.equal((createdRequest as unknown as JsonObject | undefined)?.requestedBy, "session-operator");
      assert.equal(createdRequest?.targetValidation?.ok, true);
      assert.equal(createdRequest?.executionTarget?.kind, "saved_object_set");
    }, {
      auth: authService(authUser("session-operator", ["operator"])),
      projects: projectService("session-operator"),
      actions: actionService(),
      objects: objectService((access) => {
        capturedAccess = access;
      }),
      proposals: proposalService((request) => {
        createdRequest = request;
      })
    });
  });

  it("accepts the native mobile Action proposal collection route", async () => {
    let createdRequest: WriteProposalRequest | undefined;

    await withGovernedWriteApi(async ({ request }) => {
      const response = await request("/api/actions/proposals?projectId=project-one", {
        method: "POST",
        body: {
          question: "Create a document from the mobile Action route",
          operation: "create_document",
          savedObjectSetId: "object-set-one",
          persist: true
        } satisfies WriteProposalRequest
      });

      assert.equal(response.status, 200, JSON.stringify(response.body));
      assert.equal((response.body.proposal as JsonObject).proposalId, "proposal-one");
      assert.equal(createdRequest?.projectId, "project-one");
      assert.equal(createdRequest?.persist, true);
    }, {
      auth: authService(authUser("session-operator", ["operator"])),
      projects: projectService("session-operator"),
      actions: actionService(),
      objects: objectService(() => undefined),
      proposals: proposalService((request) => {
        createdRequest = request;
      })
    });
  });

  it("validates every inline row before creating one governed bulk proposal", async () => {
    const definition = inlineEditActionType();
    let createdRequest: WriteProposalRequest | undefined;
    await withGovernedWriteApi(async ({ request }) => {
      const response = await request("/api/proposals?projectId=project-one", {
        method: "POST",
        body: {
          question: "Update document titles",
          actionTypeId: definition.id,
          inlineEditBatch: {
            mode: "inline_edit",
            rows: [{
              rowId: "row-1",
              objectId: "doc-1",
              parameters: { title: "First update" }
            }, {
              rowId: "row-2",
              objectId: "doc-2",
              parameters: { title: "Second update" }
            }]
          }
        } satisfies WriteProposalRequest
      });

      assert.equal(response.status, 200, JSON.stringify(response.body));
      assert.equal(createdRequest?.inlineEditBatch?.rows.length, 2);
      assert.deepEqual(createdRequest?.inlineEditBatch?.rows.map((row) => row.fields), [
        { title: "First update" },
        { title: "Second update" }
      ]);
      assert.equal(createdRequest?.organizationId, "org-governed-write-test");
      assert.equal(createdRequest?.spaceId, "space-governed-write-test");
    }, {
      auth: authService(authUser("session-operator", ["operator"])),
      projects: projectService("session-operator"),
      actions: actionService(definition),
      objects: objectService(() => undefined),
      proposals: proposalService((request) => {
        createdRequest = request;
      })
    });
  });

  it("prepares every Function call before creating one governed batched proposal", async () => {
    const definition = functionBatchActionType();
    let createdRequest: WriteProposalRequest | undefined;
    await withGovernedWriteApi(async ({ request }) => {
      const response = await request("/api/proposals?projectId=project-one", {
        method: "POST",
        body: {
          question: "Resolve tickets",
          actionTypeId: definition.id,
          functionBatch: {
            mode: "function_batch",
            items: [{
              itemId: "call-1",
              parameters: { ticketId: "T-1", priority: "high" }
            }, {
              itemId: "call-2",
              parameters: { ticketId: "T-2", priority: "low" }
            }]
          }
        } satisfies WriteProposalRequest
      });

      assert.equal(response.status, 200, JSON.stringify(response.body));
      assert.equal(createdRequest?.parameters, undefined);
      assert.deepEqual(createdRequest?.functionBatch?.items, [{
        itemId: "call-1",
        parameters: { ticketId: "T-1", priority: "high", source: "operator" }
      }, {
        itemId: "call-2",
        parameters: { ticketId: "T-2", priority: "low", source: "operator" }
      }]);
    }, {
      auth: authService(authUser("session-operator", ["operator"])),
      projects: projectService("session-operator"),
      actions: actionService(definition),
      proposals: proposalService((request) => {
        createdRequest = request;
      })
    });
  });

  it("resolves a requested branch from the authenticated project catalog before proposal creation", async () => {
    const definition: ActionTypeDefinition = {
      ...actionType(),
      id: "update_document",
      title: "Update document",
      operation: "update_document",
      projectId: "project-one",
      ontology: {
        primaryObjectType: "Document",
        affectedObjectTypes: ["Document"],
        effectObjectTypes: ["Document"]
      },
      effects: [{
        id: "update-document",
        kind: "update",
        target: "Document",
        targetObjectTypeId: "Document",
        description: "Update document"
      }]
    };
    const branchLookups: unknown[] = [];
    const actionBranches: PlatformActionBranchService = {
      providerKind: "global_branching",
      async get(input) {
        branchLookups.push(input);
        return {
          source: "global_branching",
          branchName: input.branchName,
          projectId: input.projectId,
          organizationId: input.organizationId,
          spaceId: input.spaceId,
          branchOwnerId: "session-operator",
          authorizedActorId: input.actor,
          status: "active",
          indexedObjectTypeIds: ["Document"],
          catalogRevision: "branch-catalog-v1"
        };
      }
    };
    let createdRequest: WriteProposalRequest | undefined;

    await withGovernedWriteApi(async ({ request }) => {
      const response = await request("/api/proposals?projectId=project-one", {
        method: "POST",
        body: {
          question: "Test document update on branch",
          actionTypeId: definition.id,
          savedObjectSetId: "object-set-one",
          branchName: "feature/action-test"
        } satisfies WriteProposalRequest
      });

      assert.equal(response.status, 200, JSON.stringify(response.body));
      assert.equal(createdRequest?.branchName, undefined);
      assert.equal(createdRequest?.branchContext?.branchName, "feature/action-test");
      assert.equal(createdRequest?.branchContext?.branchOwnerId, "session-operator");
      assert.deepEqual(branchLookups, [{
        branchName: "feature/action-test",
        projectId: "project-one",
        organizationId: "org-governed-write-test",
        spaceId: "space-governed-write-test",
        actor: "session-operator"
      }]);
    }, {
      auth: authService(authUser("session-operator", ["operator"])),
      projects: projectService("session-operator"),
      actions: actionService(definition),
      actionBranches,
      objects: objectService(() => undefined),
      proposals: proposalService((request) => {
        createdRequest = request;
      })
    });
  });

  it("requires authentication before proposal validation when auth is configured", async () => {
    let validationCalls = 0;
    let createCalls = 0;

    await withGovernedWriteApi(async ({ request }) => {
      const response = await request("/api/proposals", {
        method: "POST",
        headers: { "X-Platform-Principal": "header-actor" },
        body: {
          question: "Create a document from this set",
          operation: "create_document",
          savedObjectSetId: "object-set-one"
        } satisfies WriteProposalRequest
      });

      assert.equal(response.status, 401);
      assert.equal(response.body.error, "authentication required");
      assert.equal(validationCalls, 0);
      assert.equal(createCalls, 0);
    }, {
      auth: authService(undefined),
      projects: projectService("session-operator"),
      actions: actionService(),
      objects: objectService(() => {
        validationCalls += 1;
      }),
      proposals: proposalService(() => {
        createCalls += 1;
      })
    });
  });

  it("applies application manifest restrictions before creating an Action proposal", async () => {
    let createCalls = 0;
    const authorizeToken: DeveloperApplicationService["authorizeToken"] = async (_token, requirement) => {
      assert.equal(requirement.operation, "actions.propose");
      assert.equal(requirement.resources?.[0]?.id, "create_document");
      throw new DeveloperApplicationError("application token resource is not allowed", 403, "APPLICATION_RESOURCE_FORBIDDEN");
    };
    await withGovernedWriteApi(async ({ request }) => {
      const response = await request("/api/proposals?projectId=project-one", {
        method: "POST",
        headers: { "X-Foundry-Application-Token": "fat1.restricted.signature" },
        body: {
          question: "Create a document",
          actionTypeId: "create_document",
          operation: "create_document"
        } satisfies WriteProposalRequest
      });
      assert.equal(response.status, 403);
      assert.equal(response.body.code, "APPLICATION_RESOURCE_FORBIDDEN");
      assert.equal(createCalls, 0);
    }, {
      auth: authService(authUser("session-operator", ["operator"])),
      projects: projectService("session-operator"),
      developerApplications: { authorizeToken } as unknown as DeveloperApplicationService,
      proposals: proposalService(() => { createCalls += 1; })
    });
  });

  it("conceals a restricted ActionType before a governed proposal can be created", async () => {
    let createCalls = 0;
    await withGovernedWriteApi(async ({ request }) => {
      const response = await request("/api/proposals?projectId=project-one", {
        method: "POST",
        body: {
          question: "Create a restricted document",
          actionTypeId: "create_document",
          operation: "create_document"
        } satisfies WriteProposalRequest
      });
      assert.equal(response.status, 404);
      assert.equal(response.body.error, "Action execution resource was not found");
      assert.equal(createCalls, 0);
    }, {
      auth: authService(authUser("session-operator")),
      projects: projectService("session-operator", [{
        resourceKind: "action_type",
        resourceId: "create_document",
        inheritance: "restricted",
        grants: [{ principalId: "different-user", capabilities: ["view"] }]
      }]),
      actions: actionService(),
      proposals: proposalService(() => { createCalls += 1; })
    });
  });

  it("does not require a duplicate ontology executor grant for governed writes", async () => {
    const persistence = createMemoryPlatformPersistence();
    let created = 0;
    let executed = 0;
    const proposals = proposalService(() => {
      created += 1;
    });
    const executions: PlatformWriteExecutionService = {
      ...executionService(),
      execute: async (...args) => {
        executed += 1;
        return executionService().execute(...args);
      }
    };

    await withGovernedWriteApi(async ({ request }) => {
      const allowedCreate = await request("/api/proposals?projectId=project-one", {
        method: "POST",
        body: {
          question: "Create a document",
          operation: "create_document",
          savedObjectSetId: "object-set-one"
        } satisfies WriteProposalRequest
      });
      assert.equal(allowedCreate.status, 200, JSON.stringify(allowedCreate.body));

      const allowedExecute = await request("/api/proposals/proposal-one/execute?projectId=project-one", {
        method: "POST",
        body: { approvalSecret: "test-secret" }
      });
      assert.equal(allowedExecute.status, 200, JSON.stringify(allowedExecute.body));
      assert.equal(created, 1);
      assert.equal(executed, 1);
    }, {
      auth: authService(authUser("operator_user")),
      projects: projectService("operator_user"),
      persistence,
      actions: actionService(),
      objects: objectService(() => undefined),
      proposals,
      executions
    });
  });

  it("requires verified sessions for proposal reads and transitions", async () => {
    await withGovernedWriteApi(async ({ request }) => {
      const list = await request("/api/proposals");
      assert.equal(list.status, 401);
      assert.equal(list.body.error, "authentication required");

      const approve = await request("/api/proposals/proposal-one/approve", {
        method: "POST",
        body: { attestation: "decide_as_current_principal" }
      });
      assert.equal(approve.status, 401);
      assert.equal(approve.body.error, "authentication required");

      const dryRun = await request("/api/proposals/proposal-one/dry-run", { method: "POST" });
      assert.equal(dryRun.status, 401);
      assert.equal(dryRun.body.error, "authentication required");
    }, {
      auth: authService(undefined)
    });

    await withGovernedWriteApi(async ({ request }) => {
      const list = await request("/api/proposals?projectId=project-one");
      assert.equal(list.status, 200);

      const approve = await request("/api/proposals/proposal-one/approve?projectId=project-one", {
        method: "POST",
        body: { attestation: "decide_as_current_principal" }
      });
      assert.equal(approve.status, 200);
    }, {
      auth: authService(authUser("session-operator")),
      projects: projectService("session-operator")
    });
  });

  it("dispatches an approved capacity Proposal idempotently without waiting for the original requester", async () => {
    const draft: WriteProposalRecord = {
      ...proposalRecord({ question: "Scale Fleet", operation: "unknown" }),
      projectId: "project-one",
      resourceId: "project-one",
      resourceType: "simulation_worker_fleet",
      requestedBy: "requester-one",
      actionTypeId: SIMULATION_WORKER_FLEET_CAPACITY_CHANGE_ACTION_TYPE_ID,
      actionTypeVersion: "1"
    };
    const approved = {
      ...draft,
      status: "approved" as const,
      approvedAt: "2026-07-23T03:00:00.000Z",
      approvedBy: "reviewer-one"
    };
    let reconciled = 0;
    const proposals: PlatformWriteProposalService = {
      ...proposalService(),
      get: async () => draft,
      approve: async () => ({ proposal: approved, audit: { written: true } })
    };
    const workerFleetCapacityHandoffs = {
      handoff: async () => {
        throw new Error("manual requester handoff must not be used by approval");
      },
      reconcileApproved: async ({ proposalId, scope }) => {
        reconciled += 1;
        assert.equal(proposalId, draft.proposalId);
        assert.equal(scope.projectId, "project-one");
        return {
          ok: true,
          kind: "simulation_worker_fleet_capacity_handoff",
          schemaVersion: "platform.simulation-worker-fleet-capacity-handoff/v1",
          generatedAt: "2026-07-23T03:00:00.000Z",
          created: true,
          projectId: "project-one",
          proposalId,
          intentId: "intent-one",
          run: {
            runId: "run-one",
            taskId: "platform.simulation-worker-fleet-capacity-change/v1",
            status: "queued",
            attempt: 0,
            maxAttempts: 3,
            createdAt: "2026-07-23T03:00:00.000Z",
            updatedAt: "2026-07-23T03:00:00.000Z"
          },
          boundary: {
            providerMutationPerformed: false,
            providerWorkerRequired: true,
            approvalRevalidated: true,
            immutableIntent: true
          }
        };
      }
    } satisfies SimulationWorkerFleetCapacityHandoffService;
    const capacityAction = {
      ...actionType(),
      id: SIMULATION_WORKER_FLEET_CAPACITY_CHANGE_ACTION_TYPE_ID,
      operation: "unknown" as const
    };

    await withGovernedWriteApi(async ({ request }) => {
      const response = await request("/api/proposals/proposal-one/approve?projectId=project-one", {
        method: "POST",
        body: { attestation: "decide_as_current_principal" }
      });
      assert.equal(response.status, 200, JSON.stringify(response.body));
      assert.equal(reconciled, 1);
    }, {
      auth: authService(authUser("reviewer-one")),
      projects: projectService("reviewer-one"),
      proposals,
      actions: { get: () => capacityAction } as unknown as PlatformActionService,
      workerFleetCapacityHandoffs
    });
  });

  it("allows only the verified requester session to withdraw a draft", async () => {
    const draft = {
      ...proposalRecord({ question: "Replace stale evidence", operation: "create_document" }),
      projectId: "project-one",
      requestedBy: "requester-one"
    };
    let withdrawnBy = "";
    const proposals: PlatformWriteProposalService = {
      ...proposalService(),
      get: async () => draft,
      withdraw: async (_proposalId, request, scope) => {
        withdrawnBy = scope?.actor ?? "";
        return {
          proposal: {
            ...draft,
            status: "withdrawn",
            withdrawnAt: "2026-06-05T00:02:00.000Z",
            withdrawnBy,
            withdrawalReason: request.reason
          },
          audit: { written: true }
        };
      }
    };

    await withGovernedWriteApi(async ({ request }) => {
      const readiness = await request("/api/proposals/proposal-one/withdrawal-readiness?projectId=project-one");
      assert.equal(readiness.status, 200, JSON.stringify(readiness.body));
      assert.equal(readiness.body.kind, "write_proposal_withdrawal_readiness");
      assert.equal(readiness.body.canWithdraw, false);
      assert.equal(
        (readiness.body.checks as JsonObject[]).find((check) => check.id === "requester_identity")?.status,
        "blocked"
      );
      const forbidden = await request("/api/proposals/proposal-one/withdraw?projectId=project-one", {
        method: "POST",
        body: { attestation: "withdraw_as_current_principal", reason: "Evidence changed." }
      });
      assert.equal(forbidden.status, 403);
      assert.equal(withdrawnBy, "");
    }, {
      auth: authService(authUser("reviewer-two")),
      projects: projectService("reviewer-two"),
      proposals
    });

    await withGovernedWriteApi(async ({ request }) => {
      const readiness = await request("/api/proposals/proposal-one/withdrawal-readiness?projectId=project-one");
      assert.equal(readiness.status, 200, JSON.stringify(readiness.body));
      assert.equal(readiness.body.canWithdraw, true);
      assert.equal((readiness.body.principal as JsonObject).verified, true);
      const response = await request("/api/proposals/proposal-one/withdraw?projectId=project-one", {
        method: "POST",
        body: { attestation: "withdraw_as_current_principal", reason: "Evidence changed." }
      });
      assert.equal(response.status, 200, JSON.stringify(response.body));
      assert.equal((response.body.proposal as JsonObject).status, "withdrawn");
      assert.equal(withdrawnBy, "requester-one");
    }, {
      auth: authService(authUser("requester-one")),
      projects: projectService("requester-one"),
      proposals
    });
  });

  it("routes approved proposals through the dedicated shadow execution contract", async () => {
    const approvedProposal: WriteProposalRecord = {
      ...proposalRecord({ question: "Shadow the selected option", operation: "create_document" }),
      projectId: "project-one",
      requestedBy: "operator-one",
      status: "approved",
      approvedAt: "2026-06-05T00:01:00.000Z",
      approvedBy: "reviewer-two"
    };
    let shadowActor = "";
    const proposals: PlatformWriteProposalService = {
      ...proposalService(),
      get: async () => approvedProposal,
      shadowExecute: async (_proposalId, _request, scope) => {
        shadowActor = scope?.actor ?? "";
        const shadowExecution = {
          shadowExecutionId: "shadow-one",
          proposalId: approvedProposal.proposalId,
          mode: "shadow" as const,
          status: "completed" as const,
          recordedAt: "2026-06-05T00:02:00.000Z",
          recordedBy: shadowActor,
          inputDigest: `sha256:${"a".repeat(64)}`,
          eventIds: [],
          expectedChanges: [],
          approval: {
            approvedAt: approvedProposal.approvedAt!,
            approvedBy: approvedProposal.approvedBy!
          },
          externalWriteSubmitted: false as const,
          externalWriteReason: "Shadow only.",
          actualOutcomeStatus: "not_observed" as const
        };
        return {
          proposal: { ...approvedProposal, shadowExecution },
          shadowExecution,
          audit: { written: true }
        };
      }
    };

    await withGovernedWriteApi(async ({ request }) => {
      const response = await request("/api/proposals/proposal-one/shadow-execute?projectId=project-one", {
        method: "POST",
        body: { rationale: "Record expected changes only" }
      });
      assert.equal(response.status, 200, JSON.stringify(response.body));
      assert.equal((response.body.shadowExecution as JsonObject).externalWriteSubmitted, false);
      assert.equal((response.body.shadowExecution as JsonObject).actualOutcomeStatus, "not_observed");
      assert.equal(shadowActor, "operator-one");
    }, {
      auth: authService(authUser("operator-one")),
      projects: projectService("operator-one"),
      proposals
    });
  });

  it("routes signed outcome observations and decision reviews through dedicated contracts", async () => {
    const shadowExecution = {
      shadowExecutionId: "shadow-one",
      proposalId: "proposal-one",
      mode: "shadow" as const,
      status: "completed" as const,
      recordedAt: "2026-06-05T00:02:00.000Z",
      recordedBy: "operator-one",
      inputDigest: `sha256:${"a".repeat(64)}`,
      eventIds: [],
      expectedChanges: [],
      approval: { approvedAt: "2026-06-05T00:01:00.000Z", approvedBy: "reviewer-two" },
      externalWriteSubmitted: false as const,
      externalWriteReason: "Shadow only.",
      actualOutcomeStatus: "not_observed" as const
    };
    const governedProposal: WriteProposalRecord = {
      ...proposalRecord({ question: "Observe the selected option", operation: "create_document" }),
      projectId: "project-one",
      status: "approved",
      shadowExecution,
      approvalGroups: ["decision-reviewers"]
    };
    let currentProposal = governedProposal;
    const actors: string[] = [];
    const proposals: PlatformWriteProposalService = {
      ...proposalService(),
      get: async () => currentProposal,
      observeOutcome: async (_proposalId, request, scope) => {
        actors.push(scope?.actor ?? "");
        const observation = {
          observationId: "outcome-one",
          proposalId: governedProposal.proposalId,
          shadowExecutionId: shadowExecution.shadowExecutionId,
          status: "observed" as const,
          observedAt: request.observedAt,
          recordedAt: "2026-06-06T00:00:00.000Z",
          recordedBy: scope?.actor ?? "",
          measurementBasis: request.measurementBasis,
          source: { ...request.source, verification: "signer_attested" as const },
          metrics: request.metrics,
          inputDigest: `sha256:${"b".repeat(64)}`,
          simulationDerived: false as const,
          actualOutcomeStatus: "observed" as const
        };
        currentProposal = { ...currentProposal, outcomeObservations: [observation] };
        return { proposal: currentProposal, observation, audit: { written: true } };
      },
      reviewDecision: async (_proposalId, request, scope) => {
        actors.push(scope?.actor ?? "");
        const review = {
          reviewId: "review-one",
          proposalId: governedProposal.proposalId,
          shadowExecutionId: shadowExecution.shadowExecutionId,
          observationIds: request.observationIds,
          assessment: request.assessment,
          findings: request.findings,
          rationale: request.rationale,
          reviewedAt: "2026-06-07T00:00:00.000Z",
          reviewedBy: scope?.actor ?? "",
          inputDigest: `sha256:${"c".repeat(64)}`,
          independentReview: true as const,
          actualOutcomeStatus: "reviewed" as const
        };
        currentProposal = { ...currentProposal, decisionReviews: [review] };
        return { proposal: currentProposal, review, audit: { written: true } };
      }
    };

    await withGovernedWriteApi(async ({ request }) => {
      const observed = await request("/api/proposals/proposal-one/outcome-observations?projectId=project-one", {
        method: "POST",
        body: {
          observedAt: "2026-06-06T00:00:00.000Z",
          measurementBasis: "Authoritative timestamps",
          source: { kind: "external_record", sourceId: "record-one", sourceVersion: "v1", evidenceDigest: `sha256:${"d".repeat(64)}`, verification: "signer_attested" },
          metrics: [{ metricId: "delay", semantics: "Observed delay", value: 4, unit: "minutes" }]
        }
      });
      assert.equal(observed.status, 200, JSON.stringify(observed.body));
      assert.equal((observed.body.observation as JsonObject).simulationDerived, false);

      const reviewed = await request("/api/proposals/proposal-one/decision-reviews?projectId=project-one", {
        method: "POST",
        body: { observationIds: ["outcome-one"], assessment: "confirmed", findings: ["Expectation matched."], rationale: "Signed evidence supports the expectation." }
      });
      assert.equal(reviewed.status, 403, JSON.stringify(reviewed.body));
      assert.match(String(reviewed.body.error), /reviewer must be independent/i);
      assert.deepEqual(actors, ["outcome-signer"]);
    }, {
      auth: authService(authUser("outcome-signer")),
      projects: projectService("outcome-signer"),
      proposals
    });

    await withGovernedWriteApi(async ({ request }) => {
      const reviewed = await request("/api/proposals/proposal-one/decision-reviews?projectId=project-one", {
        method: "POST",
        body: { observationIds: ["outcome-one"], assessment: "confirmed", findings: ["Expectation matched."], rationale: "Signed evidence supports the expectation." }
      });
      assert.equal(reviewed.status, 200, JSON.stringify(reviewed.body));
      assert.equal((reviewed.body.review as JsonObject).independentReview, true);
      assert.deepEqual(actors, ["outcome-signer", "decision-reviewer"]);
    }, {
      auth: authService(authUser("decision-reviewer", [], ["decision-reviewers"])),
      projects: projectService("decision-reviewer"),
      proposals
    });
  });

  it("discovers retained outcome evidence through the authenticated project scope", async () => {
    const record = {
      objectTypeId: "PortCall",
      objectId: "tenaga-baru-i",
      displayName: "TENAGA BARU I",
      properties: { status: "all_fast" }
    };
    const proposal: WriteProposalRecord = {
      ...proposalRecord({ question: "Observe the port call", operation: "create_document" }),
      projectId: "project-one",
      executionTarget: {
        kind: "saved_object_set",
        savedObjectSetId: "port-call-one",
        total: 1,
        objectIdPreview: [record.objectId],
        objectPreview: [record]
      }
    };
    let readPrincipal = "";
    const objects = {
      history: async (_type: string, _id: string, _options: unknown, access?: PlatformObjectSetAccessRequest) => {
        readPrincipal = access?.principal?.id ?? "";
        return {
          ok: true,
          kind: "object_history",
          generatedAt: "2026-07-22T10:01:00.000Z",
          objectTypeId: record.objectTypeId,
          objectId: record.objectId,
          source: "object_index_snapshots",
          coverage: "available",
          query: {},
          page: { limit: 100, nextCursor: null },
          items: [{ snapshotId: "snapshot-42", indexedAt: "2026-07-22T10:00:00.000Z", state: "present", record }]
        };
      }
    } as unknown as PlatformObjectService;

    await withGovernedWriteApi(async ({ request }) => {
      const response = await request("/api/proposals/proposal-one/outcome-evidence-sources?projectId=project-one&kind=ontology_object_version");
      assert.equal(response.status, 200, JSON.stringify(response.body));
      assert.equal(response.body.kind, "write_outcome_evidence_source_catalog");
      assert.equal((response.body.candidates as JsonObject[])[0]?.sourceId, "ontology-object:PortCall:tenaga-baru-i");
      assert.equal(readPrincipal, "outcome-signer");
    }, {
      auth: authService(authUser("outcome-signer")),
      projects: projectService("outcome-signer"),
      objects,
      proposals: { ...proposalService(), get: async () => proposal }
    });
  });

  it("requires an independent reviewer in a published ActionType approval group", async () => {
    const governedProposal: WriteProposalRecord = {
      ...proposalRecord({ question: "label", operation: "create_document" }),
      requestedBy: "operator-one",
      approvalGroups: ["maritime-approvers"],
      separationOfDuties: true
    };
    let approvals = 0;
    const proposals: PlatformWriteProposalService = {
      ...proposalService(),
      get: async () => governedProposal,
      approve: async () => {
        approvals += 1;
        return { proposal: { ...governedProposal, status: "approved" }, audit: { written: true } };
      }
    };

    await withGovernedWriteApi(async ({ request }) => {
      const response = await request("/api/proposals/proposal-one/approve?projectId=project-one", {
        method: "POST",
        body: { attestation: "decide_as_current_principal" }
      });
      assert.equal(response.status, 403);
      assert.equal(response.body.error, "proposal requester cannot decide the same governed write");
    }, {
      auth: authService(authUser("operator-one", ["maritime_approver"], ["maritime-approvers"])),
      projects: projectService("operator-one"),
      proposals
    });

    await withGovernedWriteApi(async ({ request }) => {
      const response = await request("/api/proposals/proposal-one/approve?projectId=project-one", {
        method: "POST",
        body: { attestation: "decide_as_current_principal" }
      });
      assert.equal(response.status, 403);
      assert.match(String(response.body.error), /maritime-approvers/);
    }, {
      auth: authService(authUser("reviewer-two", ["maritime_approver"])),
      projects: projectService("reviewer-two"),
      proposals
    });

    await withGovernedWriteApi(async ({ request }) => {
      const response = await request("/api/proposals/proposal-one/approve?projectId=project-one", {
        method: "POST",
        body: { attestation: "decide_as_current_principal" }
      });
      assert.equal(response.status, 200, JSON.stringify(response.body));
    }, {
      auth: authService(authUser("reviewer-three", ["maritime_approver"], ["maritime-approvers"])),
      projects: projectService("reviewer-three"),
      proposals
    });
    assert.equal(approvals, 1);
  });

  it("fails closed for proposals carrying retired approval roles", async () => {
    const governedProposal: WriteProposalRecord = {
      ...proposalRecord({ question: "legacy approval", operation: "create_document" }),
      requestedBy: "operator-one",
      approvalRoles: ["maritime_approver"],
      approvalGroups: ["maritime-approvers"],
      separationOfDuties: true
    };
    let approvals = 0;
    const proposals: PlatformWriteProposalService = {
      ...proposalService(),
      get: async () => governedProposal,
      approve: async () => {
        approvals += 1;
        return { proposal: governedProposal, audit: { written: true } };
      }
    };

    await withGovernedWriteApi(async ({ request }) => {
      const response = await request("/api/proposals/proposal-one/approve?projectId=project-one", {
        method: "POST",
        body: { attestation: "decide_as_current_principal" }
      });
      assert.equal(response.status, 409);
      assert.match(String(response.body.error), /retired role authorization/);
    }, {
      auth: authService(authUser("reviewer-one", ["maritime_approver"], ["maritime-approvers"])),
      projects: projectService("reviewer-one"),
      proposals
    });
    assert.equal(approvals, 0);
  });

  it("projects the project approval queue for the current verified principal", async () => {
    const governedProposal: WriteProposalRecord = {
      ...proposalRecord({ question: "review arrival readiness", operation: "create_document" }),
      projectId: "project-one",
      resourceId: "application-one",
      resourceType: "runtime-workshop",
      requestedBy: "operator-one",
      approvalGroups: ["maritime-approvers"],
      separationOfDuties: true
    };
    const proposals: PlatformWriteProposalService = {
      ...proposalService(),
      list: async () => [governedProposal]
    };

    await withGovernedWriteApi(async ({ request }) => {
      const response = await request("/api/proposals/approval-queue?projectId=project-one");
      assert.equal(response.status, 200, JSON.stringify(response.body));
      assert.equal(response.body.kind, "write_proposal_approval_queue");
      assert.deepEqual(response.body.summary, { pending: 1, ready: 0, blocked: 1, requesterConflicts: 1 });
      const task = (response.body.tasks as JsonObject[])[0]!;
      assert.equal(task.state, "requester_conflict");
      assert.equal(task.canDecide, false);
      assert.deepEqual(task.blockedChecks, ["separation_of_duties"]);
      assert.equal(task.resourceId, "application-one");
      assert.deepEqual(task.participantPlan, {
        minimumDistinctPrincipals: 3,
        minimumIndependentDecisionPrincipals: 2,
        remainingIndependentDecisionPrincipals: 2,
        requiredRoles: [],
        requiredGroups: ["maritime-approvers"],
        knownParticipants: {
          requester: "operator-one",
          outcomeSigners: [],
          decisionReviewers: []
        },
        constraints: {
          independentApproval: { mustDifferFrom: ["requester"] },
          decisionReview: { mustDifferFrom: ["requester", "approver", "shadow_recorder", "outcome_signer"] }
        }
      });
    }, {
      auth: authService(authUser("operator-one", [], ["maritime-approvers"])),
      projects: projectService("operator-one"),
      proposals
    });

    await withGovernedWriteApi(async ({ request }) => {
      const response = await request("/api/proposals/approval-queue?projectId=project-one");
      assert.equal(response.status, 200, JSON.stringify(response.body));
      assert.deepEqual(response.body.summary, { pending: 1, ready: 1, blocked: 0, requesterConflicts: 0 });
      const task = (response.body.tasks as JsonObject[])[0]!;
      assert.equal(task.state, "ready");
      assert.equal(task.canDecide, true);
    }, {
      auth: authService(authUser("reviewer-one", [], ["maritime-approvers"])),
      projects: projectService("reviewer-one"),
      proposals
    });
  });

  it("reports approval readiness and applies the same authority to rejection", async () => {
    const governedProposal: WriteProposalRecord = {
      ...proposalRecord({ question: "label", operation: "create_document" }),
      projectId: "project-one",
      requestedBy: "operator-one",
      approvalGroups: ["maritime-approvers"],
      separationOfDuties: true
    };
    let rejections = 0;
    const proposals: PlatformWriteProposalService = {
      ...proposalService(),
      get: async () => governedProposal,
      reject: async () => {
        rejections += 1;
        return { proposal: { ...governedProposal, status: "rejected" }, audit: { written: true } };
      }
    };

    await withGovernedWriteApi(async ({ request }) => {
      const readiness = await request("/api/proposals/proposal-one/approval-readiness?projectId=project-one");
      assert.equal(readiness.status, 200, JSON.stringify(readiness.body));
      assert.equal(readiness.body.kind, "write_proposal_approval_readiness");
      assert.equal(readiness.body.canDecide, false);
      assert.equal((readiness.body.principal as JsonObject).verified, true);
      const checks = readiness.body.checks as JsonObject[];
      assert.equal(checks.find((check) => check.id === "separation_of_duties")?.status, "blocked");

      const rejected = await request("/api/proposals/proposal-one/reject?projectId=project-one", {
        method: "POST",
        body: { attestation: "decide_as_current_principal", reason: "requester must not reject" }
      });
      assert.equal(rejected.status, 403);
    }, {
      auth: authService(authUser("operator-one", [], ["maritime-approvers"])),
      projects: projectService("operator-one"),
      proposals
    });

    await withGovernedWriteApi(async ({ request }) => {
      const readiness = await request("/api/proposals/proposal-one/approval-readiness?projectId=project-one");
      assert.equal(readiness.status, 200, JSON.stringify(readiness.body));
      assert.equal(readiness.body.canDecide, false);
      const checks = readiness.body.checks as JsonObject[];
      assert.equal(checks.find((check) => check.id === "approval_group")?.status, "blocked");

      const rejected = await request("/api/proposals/proposal-one/reject?projectId=project-one", {
        method: "POST",
        body: { attestation: "decide_as_current_principal", reason: "missing group" }
      });
      assert.equal(rejected.status, 403);
    }, {
      auth: authService(authUser("reviewer-one")),
      projects: projectService("reviewer-one"),
      proposals
    });

    await withGovernedWriteApi(async ({ request }) => {
      const readiness = await request("/api/proposals/proposal-one/approval-readiness?projectId=project-one");
      assert.equal(readiness.status, 200, JSON.stringify(readiness.body));
      assert.equal(readiness.body.canDecide, false);
      assert.equal((readiness.body.principal as JsonObject).verified, false);

      const rejected = await request("/api/proposals/proposal-one/reject?projectId=project-one", {
        method: "POST",
        body: { attestation: "decide_as_current_principal", reason: "automation must not decide" }
      });
      assert.equal(rejected.status, 403);
      assert.equal(rejected.body.error, "governed proposal decisions require a verified interactive session");
    }, {
      auth: authService(authUser("service-reviewer", [], ["maritime-approvers"]), "api_key"),
      projects: projectService("service-reviewer"),
      proposals
    });

    await withGovernedWriteApi(async ({ request }) => {
      const readiness = await request("/api/proposals/proposal-one/approval-readiness?projectId=project-one");
      assert.equal(readiness.status, 200, JSON.stringify(readiness.body));
      assert.equal(readiness.body.canDecide, true);

      const legacySecret = await request("/api/proposals/proposal-one/reject?projectId=project-one", {
        method: "POST",
        body: { approvalSecret: "placebo", reason: "must attest" }
      });
      assert.equal(legacySecret.status, 400);
      assert.equal(legacySecret.body.error, "invalid request body");

      const rejected = await request("/api/proposals/proposal-one/reject?projectId=project-one", {
        method: "POST",
        body: { attestation: "decide_as_current_principal", reason: "operational evidence is insufficient" }
      });
      assert.equal(rejected.status, 200, JSON.stringify(rejected.body));
    }, {
      auth: authService(authUser("reviewer-two", [], ["maritime-approvers"])),
      projects: projectService("reviewer-two"),
      proposals
    });
    assert.equal(rejections, 1);
  });

  it("reports actor-aware lifecycle readiness before exposing governed actions", async () => {
    const draft: WriteProposalRecord = {
      ...proposalRecord({ question: "lifecycle", operation: "create_document" }),
      projectId: "project-one",
      requestedBy: "operator-one",
      approvalGroups: ["maritime-approvers"],
      separationOfDuties: true
    };
    await withGovernedWriteApi(async ({ request }) => {
      const response = await request("/api/proposals/proposal-one/lifecycle-readiness?projectId=project-one");
      assert.equal(response.status, 200, JSON.stringify(response.body));
      assert.equal(response.body.kind, "write_proposal_lifecycle_readiness");
      assert.equal(response.body.nextAction, "none");
      assert.deepEqual(response.body.participantPlan, {
        minimumDistinctPrincipals: 3,
        minimumIndependentDecisionPrincipals: 2,
        remainingIndependentDecisionPrincipals: 2,
        requiredRoles: [],
        requiredGroups: ["maritime-approvers"],
        knownParticipants: {
          requester: "operator-one",
          outcomeSigners: [],
          decisionReviewers: []
        },
        constraints: {
          independentApproval: { mustDifferFrom: ["requester"] },
          decisionReview: { mustDifferFrom: ["requester", "approver", "shadow_recorder", "outcome_signer"] }
        }
      });
      const stages = response.body.stages as Record<string, JsonObject>;
      assert.equal(stages.independentApproval.status, "blocked");
      assert.equal(stages.independentApproval.canAct, false);
      assert.equal(stages.shadowExecution.status, "locked");
      assert.equal(stages.actualOutcome.status, "locked");
      assert.equal(stages.decisionReview.status, "locked");
    }, {
      auth: authService(authUser("operator-one", [], ["maritime-approvers"])),
      projects: projectService("operator-one"),
      proposals: { ...proposalService(), get: async () => draft }
    });

    const approved = {
      ...draft,
      status: "approved" as const,
      approvedAt: "2026-07-23T00:00:00.000Z",
      approvedBy: "reviewer-one"
    };
    await withGovernedWriteApi(async ({ request }) => {
      const response = await request("/api/proposals/proposal-one/lifecycle-readiness?projectId=project-one");
      assert.equal(response.status, 200, JSON.stringify(response.body));
      assert.equal(response.body.nextAction, "shadow_execution");
      const stages = response.body.stages as Record<string, JsonObject>;
      assert.equal(stages.independentApproval.status, "completed");
      assert.equal(stages.shadowExecution.status, "ready");
      assert.equal(stages.shadowExecution.canAct, true);
    }, {
      auth: authService(authUser("shadow-operator")),
      projects: projectService("shadow-operator"),
      proposals: { ...proposalService(), get: async () => approved }
    });
  });

  it("recovers a legacy Proposal approval group only from the same ActionType version", async () => {
    const legacyProposal: WriteProposalRecord = {
      ...proposalRecord({ question: "legacy proposal", operation: "create_document" }),
      projectId: "project-one",
      requestedBy: "operator-one",
      actionTypeVersion: "1"
    };
    const proposals: PlatformWriteProposalService = {
      ...proposalService(),
      get: async () => legacyProposal
    };
    const actions = {
      get: () => ({ ...actionType(), authorization: { approvalGroups: ["maritime-approvers"] } })
    } as unknown as PlatformActionService;

    await withGovernedWriteApi(async ({ request }) => {
      const response = await request("/api/proposals/proposal-one/approve?projectId=project-one", {
        method: "POST",
        body: { attestation: "decide_as_current_principal" }
      });
      assert.equal(response.status, 403);
      assert.match(String(response.body.error), /maritime-approvers/);
    }, {
      auth: authService(authUser("reviewer-one")),
      projects: projectService("reviewer-one"),
      actions,
      proposals
    });

    await withGovernedWriteApi(async ({ request }) => {
      const response = await request("/api/proposals/proposal-one/approve?projectId=project-one", {
        method: "POST",
        body: { attestation: "decide_as_current_principal" }
      });
      assert.equal(response.status, 200, JSON.stringify(response.body));
    }, {
      auth: authService(authUser("reviewer-two", [], ["maritime-approvers"])),
      projects: projectService("reviewer-two"),
      actions,
      proposals
    });

    const changedActions = {
      get: () => ({ ...actionType(), version: "2", authorization: { approvalGroups: ["maritime-approvers"] } })
    } as unknown as PlatformActionService;
    await withGovernedWriteApi(async ({ request }) => {
      const response = await request("/api/proposals/proposal-one/approve?projectId=project-one", {
        method: "POST",
        body: { attestation: "decide_as_current_principal" }
      });
      assert.equal(response.status, 409);
      assert.match(String(response.body.error), /version changed/i);
    }, {
      auth: authService(authUser("reviewer-two", [], ["maritime-approvers"])),
      projects: projectService("reviewer-two"),
      actions: changedActions,
      proposals
    });
  });

  it("requires project scope for proposal state", async () => {
    let listScope: unknown;
    let approveScope: unknown;

    await withGovernedWriteApi(async ({ request }) => {
      let response = await request("/api/proposals", {
        headers: { "X-Platform-Principal": "header-actor" }
      });
      assert.equal(response.status, 400);
      assert.equal(response.body.error, "governed write access requires projectId");

      response = await request("/api/proposals?projectId=project-one", {
        headers: { "X-Platform-Principal": "header-actor" }
      });
      assert.equal(response.status, 200);
      assert.equal((listScope as JsonObject).projectId, "project-one");
      assert.equal((listScope as JsonObject).actor, "session-operator");

      response = await request("/api/proposals/proposal-one/approve?projectId=project-one", {
        method: "POST",
        body: { attestation: "decide_as_current_principal" }
      });
      assert.equal(response.status, 200);
      assert.equal((approveScope as JsonObject).projectId, "project-one");
      assert.equal((approveScope as JsonObject).actor, "session-operator");
    }, {
      auth: authService(authUser("session-operator")),
      projects: projectService("session-operator"),
      proposals: {
        ...proposalService(),
        list: async (_limit, scope) => {
          listScope = scope;
          return [];
        },
        approve: async (_proposalId, _request, scope) => {
          approveScope = scope;
          return {
            proposal: proposalRecord({
              question: "question",
              operation: "create_document"
            }),
            audit: { written: false }
          };
        }
      }
    });
  });

  it("lists and drains execution outbox through governed write scope", async () => {
    let listScope: unknown;
    let alertScope: unknown;
    let drainScope: unknown;
    let retryScope: unknown;
    let retryRequest: unknown;
    let retryOutboxId: string | undefined;

    await withGovernedWriteApi(async ({ request }) => {
      const list = await request("/api/proposals/execution-outbox?projectId=project-one&limit=5");
      assert.equal(list.status, 200, JSON.stringify(list.body));
      assert.equal(list.body.kind, "write_execution_outbox");
      assert.equal(((list.body.outbox as JsonObject[])[0]?.outboxId), "outbox-one");
      assert.equal((listScope as JsonObject).projectId, "project-one");

      const alerts = await request("/api/proposals/execution-outbox/alerts?projectId=project-one&limit=5");
      assert.equal(alerts.status, 200, JSON.stringify(alerts.body));
      assert.equal(alerts.body.kind, "write_execution_outbox_alerts");
      assert.equal(((alerts.body.alerts as JsonObject[])[0]?.outboxId), "outbox-one");
      assert.equal((alertScope as JsonObject).projectId, "project-one");

      const notifications = await request("/api/proposals/notifications?projectId=project-one&limit=5");
      assert.equal(notifications.status, 200, JSON.stringify(notifications.body));
      assert.equal(notifications.body.kind, "action_notification_inbox");
      assert.equal(((notifications.body.notifications as JsonObject[])[0]?.notificationId), "outbox-one:notify");

      const drain = await request("/api/proposals/execution-outbox/drain?projectId=project-one", {
        method: "POST",
        body: { limit: 5, force: true }
      });
      assert.equal(drain.status, 200, JSON.stringify(drain.body));
      assert.equal(drain.body.kind, "write_execution_outbox_drain");
      assert.equal((drain.body.summary as JsonObject).processed, 1);
      assert.equal(((drain.body.outbox as JsonObject[])[0]?.status), "ready_for_retry");
      assert.equal((drainScope as JsonObject).projectId, "project-one");

      const retry = await request("/api/proposals/execution-outbox/outbox-one/retry?projectId=project-one", {
        method: "POST",
        body: {
          reason: "operator reviewed failed Windchill mutation",
          externalReviewConfirmed: true
        }
      });
      assert.equal(retry.status, 200, JSON.stringify(retry.body));
      assert.equal(retry.body.kind, "write_execution_outbox_retry");
      assert.equal(((retry.body.outbox as JsonObject).status), "ready_for_retry");
      assert.equal(retryOutboxId, "outbox-one");
      assert.equal((retryScope as JsonObject).projectId, "project-one");
      assert.equal((retryRequest as JsonObject).reason, "operator reviewed failed Windchill mutation");
      assert.equal((retryRequest as JsonObject).externalReviewConfirmed, true);
    }, {
      auth: authService(authUser("session-operator")),
      projects: projectService("session-operator"),
      executions: {
        ...executionService(),
        listOutbox: async (_limit, scope) => {
          listScope = scope;
          return [{
            ...outboxRecord("waiting_executor"),
            sideEffectExecutions: [{
              effectId: "notify",
              effectKind: "notify",
              phase: "post_object_write",
              startedAt: "2026-06-05T00:01:00.000Z",
              completedAt: "2026-06-05T00:01:00.000Z",
              status: "succeeded",
              ok: true,
              dispatcherName: "platform-action-inbox",
              retryable: false,
              blockers: [],
              warnings: [],
              failureVisibleToUser: false,
              outputPreview: {
                notificationId: "outbox-one:notify",
                channel: "platform_inbox",
                recipientUserIds: ["session-operator"],
                recipientGroupIds: [],
                subject: "Document created",
                body: "The document was created.",
                deliveredAt: "2026-06-05T00:01:00.000Z"
              }
            }]
          }];
        },
        listOutboxAlerts: async (_limit, scope) => {
          alertScope = scope;
          return [{
            alertId: "governed-write-outbox:outbox-one",
            outboxId: "outbox-one",
            proposalId: "proposal-one",
            severity: "critical",
            active: true,
            message: "retry budget exhausted",
            attempt: 3,
            maxAttempts: 3,
            firstOpenedAt: "2026-06-05T00:01:00.000Z",
            lastChangedAt: "2026-06-05T00:01:00.000Z"
          }];
        },
        drainOutbox: async (_request, scope, executionOptions) => {
          drainScope = scope;
          const currentPrincipal = await executionOptions?.resolvePrincipal?.("session-operator", {
            projectId: "project-one",
            organizationId: "org-governed-write-test",
            spaceId: "space-governed-write-test"
          });
          assert.equal(currentPrincipal?.id, "session-operator");
          return {
            ok: true,
            kind: "write_execution_outbox_drain",
            drainedAt: "2026-06-05T00:01:00.000Z",
            summary: {
              requested: 1,
              processed: 1,
              rescheduled: 1,
              executed: 0,
              failed: 0,
              skipped: 0,
              realWriteEnabled: false,
              executorAttached: false
            },
            outbox: [outboxRecord("ready_for_retry")]
          };
        },
        retryOutbox: async (outboxId, request, scope) => {
          retryOutboxId = outboxId;
          retryRequest = request;
          retryScope = scope;
          return {
            ok: true,
            kind: "write_execution_outbox_retry",
            retriedAt: "2026-06-05T00:02:00.000Z",
            outbox: outboxRecord("ready_for_retry")
          };
        }
      }
    });
  });

  it("routes Action reverts with verified project scope and principal attestation", async () => {
    let revertScope: unknown;
    let revertRequest: unknown;
    let revertedOutboxId: string | undefined;
    const executedOutbox = {
      ...outboxRecord("executed"),
      requestedBy: "session-operator",
      realWriteEnabled: true,
      executorAttached: true
    };
    const executedProposal = {
      ...proposalRecord({
        question: "Create document",
        operation: "create_document",
        requestedBy: "session-operator"
      }),
      requestedBy: "session-operator",
      status: "executed" as const
    };

    await withGovernedWriteApi(async ({ request }) => {
      const response = await request(
        "/api/proposals/execution-outbox/outbox-one/revert?projectId=project-one",
        {
          method: "POST",
          body: {
            attestation: "revert_as_current_principal",
            reason: "Submitted by mistake"
          }
        }
      );
      assert.equal(response.status, 200, JSON.stringify(response.body));
      assert.equal(response.body.kind, "write_execution_revert");
      assert.equal((response.body.outbox as JsonObject).status, "reverted");
      assert.equal(revertedOutboxId, "outbox-one");
      assert.equal((revertScope as JsonObject).projectId, "project-one");
      assert.equal((revertScope as JsonObject).actor, "session-operator");
      assert.equal((revertRequest as JsonObject).attestation, "revert_as_current_principal");
    }, {
      auth: authService(authUser("session-operator")),
      projects: projectService("session-operator"),
      proposals: {
        ...proposalService(),
        get: async () => executedProposal
      },
      executions: {
        ...executionService(),
        getOutbox: async () => executedOutbox,
        revertOutbox: async (outboxId, request, scope) => {
          revertedOutboxId = outboxId;
          revertRequest = request;
          revertScope = scope;
          const result = {
            ok: true,
            reverted: true,
            revertedAt: "2026-06-05T00:02:00.000Z",
            executorName: "test-object-store-v2",
            operation: "create_document" as const,
            blockers: [],
            warnings: [],
            versionCheck: {
              supported: true,
              latestEditVerified: true,
              expectedVersion: "2",
              currentVersion: "2",
              evidence: ["object-version:2"]
            },
            sideEffectsReverted: false as const
          };
          return {
            ok: true,
            kind: "write_execution_revert",
            revertedAt: result.revertedAt,
            proposal: { ...executedProposal, status: "reverted" },
            outbox: { ...executedOutbox, status: "reverted", executorRevert: result },
            result
          };
        }
      }
    });
  });
});

async function withGovernedWriteApi(
  run: (context: { request: (path: string, options?: ApiRequestOptions) => Promise<ApiResponse> }) => Promise<void>,
  context: {
    auth?: PlatformAuthService;
    actions?: PlatformActionService;
    actionBranches?: PlatformActionBranchService;
    developerApplications?: DeveloperApplicationService;
    objects?: PlatformObjectService;
    proposals?: PlatformWriteProposalService;
    executions?: PlatformWriteExecutionService;
    projects?: PlatformProjectService;
    persistence?: PlatformPersistenceService;
    workerFleetCapacityHandoffs?: SimulationWorkerFleetCapacityHandoffService;
  } = {}
): Promise<void> {
  const server = createServer((request, response) => {
    void (async () => {
      const handled = await handleGovernedWriteRoutes(
        request,
        response,
        new URL(request.url ?? "/", "http://127.0.0.1"),
        {
          proposals: context.proposals ?? proposalService(),
          dryRuns: dryRunService(),
          executions: context.executions ?? executionService(),
          actions: context.actions,
          actionBranches: context.actionBranches,
          objects: context.objects,
          projects: context.projects,
          persistence: context.persistence,
          developerApplications: context.developerApplications,
          workerFleetCapacityHandoffs: context.workerFleetCapacityHandoffs,
          auth: context.auth
        }
      );
      if (!handled) {
        response.writeHead(404, { "Content-Type": "application/json; charset=utf-8" });
        response.end(JSON.stringify({ error: "not found" }));
      }
    })().catch((error: unknown) => {
      response.writeHead(routeErrorStatus(error), { "Content-Type": "application/json; charset=utf-8" });
      response.end(JSON.stringify(routeErrorBody(error)));
    });
  });

  try {
    await listen(server);
    const { port } = server.address() as AddressInfo;
    await run({
      request: async (path, options = {}) => {
        const hasBody = options.body !== undefined;
        const response = await fetch(`http://127.0.0.1:${port}${path}`, {
          method: options.method ?? "GET",
          headers: hasBody
            ? { "Content-Type": "application/json", ...options.headers }
            : options.headers,
          body: hasBody ? JSON.stringify(options.body) : undefined
        });
        return {
          status: response.status,
          body: await response.json() as JsonObject
        };
      }
    });
  } finally {
    await close(server);
  }
}

function outboxRecord(status: "waiting_executor" | "ready_for_retry" | "executed") {
  return {
    outboxId: "outbox-one",
    proposalId: "proposal-one",
    projectId: "project-one",
    operation: "create_document" as const,
    actionTypeId: "create_document",
    status,
    attempt: status === "waiting_executor" ? 1 : 2,
    maxAttempts: 3,
    createdAt: "2026-06-05T00:00:00.000Z",
    updatedAt: "2026-06-05T00:01:00.000Z",
    nextRetryAt: "2026-06-05T00:16:00.000Z",
    blockedReason: "Real write executor is not attached.",
    readinessBlockers: [],
    readinessWarnings: [],
    realWriteEnabled: false,
    executorAttached: false
  };
}

function actionService(definition: ActionTypeDefinition = actionType()): PlatformActionService {
  return {
    get: () => definition
  } as unknown as PlatformActionService;
}

function objectService(onRead: (access?: PlatformObjectSetAccessRequest) => void): PlatformObjectService {
  return {
    get: async (objectTypeId: string, objectId: string) => objectTypeId === "Document"
      && (objectId === "doc-1" || objectId === "doc-2")
      ? {
          objectTypeId,
          objectId,
          displayName: objectId,
          properties: {
            status: "Open",
            title: objectId === "doc-1" ? "First" : "Second"
          }
        }
      : null,
    getSavedObjectSet: async (_objectSetId: string, access?: PlatformObjectSetAccessRequest) => {
      onRead(access);
      return {
        ok: true,
        kind: "saved_object_set",
        generatedAt: "2026-06-05T00:00:00.000Z",
        objectSet: {
          objectSetId: "object-set-one",
          sourceObjectSetId: "source-object-set-one",
          name: "Object Set One",
          query: { objectTypeId: "Document" },
          objectTypeId: "Document",
          total: 1,
          objectIds: ["doc-1"],
          membershipVersion: "membership-v1",
          savedAt: "2026-06-05T00:00:00.000Z",
          updatedAt: "2026-06-05T00:00:00.000Z"
        },
        records: [{
          objectTypeId: "Document",
          objectId: "doc-1",
          displayName: "Document 1",
          properties: { id: "doc-1" }
        }]
      };
    }
  } as unknown as PlatformObjectService;
}

function proposalService(onCreate: (request: WriteProposalRequest) => void = () => undefined): PlatformWriteProposalService {
  return {
    list: async () => [],
    create: async (request): Promise<WriteProposalResponse> => {
      onCreate(request);
      return {
        proposal: proposalRecord(request),
        audit: { written: false }
      };
    },
    get: async () => proposalRecord({
      question: "question",
      operation: "create_document"
    }),
    approve: async (_proposalId, _request) => ({
      proposal: proposalRecord({
        question: "question",
        operation: "create_document"
      }),
      audit: { written: false }
    }),
    reject: async (_proposalId, _request) => ({
      proposal: proposalRecord({
        question: "question",
        operation: "create_document"
      }),
      audit: { written: false }
    }),
    withdraw: async (_proposalId, _request) => ({
      proposal: proposalRecord({
        question: "question",
        operation: "create_document"
      }),
      audit: { written: false }
    })
  };
}

function dryRunService(): PlatformWriteDryRunService {
  return {
    dryRun: async () => ({
      proposalId: "proposal-one",
      createdAt: "2026-06-05T00:00:00.000Z",
      mode: "dry_run",
      ok: true,
      validation: {
        ok: true,
        checkedAt: "2026-06-05T00:00:00.000Z",
        summary: "ok"
      },
      steps: [],
      audit: { written: false }
    })
  };
}

function executionService(): PlatformWriteExecutionService {
  return {
    execute: async (): Promise<WriteExecutionResponse> => ({
      proposalId: "proposal-one",
      createdAt: "2026-06-05T00:00:00.000Z",
      mode: "execute",
      ok: true,
      realWriteEnabled: false,
      executed: false,
      validation: {
        ok: true,
        checkedAt: "2026-06-05T00:00:00.000Z",
        summary: "ok"
      },
      steps: [],
      audit: { written: false }
    })
  };
}

function proposalRecord(request: WriteProposalRequest): WriteProposalRecord {
  return {
    proposalId: "proposal-one",
    createdAt: "2026-06-05T00:00:00.000Z",
    status: "draft",
    mode: "write_proposed",
    riskLevel: "medium",
    title: "Proposal",
    question: request.question,
    operation: request.operation ?? "create_document",
    actionTypeId: request.operation ?? "create_document",
    target: request.target ?? "Object Set One",
    ...(request.executionTarget ? { executionTarget: request.executionTarget } : {}),
    ...(request.targetValidation ? { targetValidation: request.targetValidation } : {}),
    rationale: request.rationale ?? "Test rationale",
    parameters: request.parameters,
    evidencePreview: [],
    actions: [],
    approvalRequired: true,
    blockedReason: ""
  };
}

function actionType(): ActionTypeDefinition {
  return {
    id: "create_document",
    version: "1",
    title: "Create document",
    description: "Create document",
    operation: "create_document",
    objectTypes: ["Document"],
    ontology: {
      primaryObjectType: "Document",
      affectedObjectTypes: ["Document"],
      effectObjectTypes: []
    },
    riskLevel: "medium",
    executionMode: "proposal_only",
    approvalRequired: true,
    realWriteEnvironmentFlag: "TEST_WRITE_ENABLED",
    parameters: [],
    validationRules: [],
    effects: [],
    requiredToolboxes: [],
    guardrails: []
  };
}

function inlineEditActionType(): ActionTypeDefinition {
  return {
    ...actionType(),
    id: "update_document_title",
    title: "Update document title",
    operation: "update_document",
    projectId: "project-one",
    parameters: [{
      id: "document",
      label: "Document",
      type: "object_ref",
      objectType: "Document",
      required: false,
      defaultValue: { kind: "current_object" }
    }, {
      id: "title",
      label: "Title",
      type: "string",
      required: false,
      defaultValue: {
        kind: "object_property",
        objectParameterId: "document",
        propertyId: "title"
      }
    }],
    submissionCriteria: {
      logic: "all",
      conditions: [{
        id: "open",
        left: { source: "parameter", parameterId: "document", propertyId: "status" },
        operator: "is",
        right: { source: "static", value: "Open" }
      }],
      failureMessage: "Document must be open."
    },
    effects: [{
      id: "update-document",
      kind: "update",
      target: "Document",
      targetObjectTypeId: "Document",
      objectParameterId: "document",
      description: "Update document",
      propertyMappings: [{
        propertyId: "title",
        value: { source: "parameter", parameterId: "title" }
      }]
    }]
  };
}

function functionBatchActionType(): ActionTypeDefinition {
  return {
    ...actionType(),
    id: "resolve_ticket_batch",
    title: "Resolve ticket batch",
    operation: "resolve_tickets",
    projectId: "project-one",
    objectTypes: ["Ticket"],
    ontology: {
      primaryObjectType: "Ticket",
      affectedObjectTypes: ["Ticket"],
      effectObjectTypes: ["Ticket"]
    },
    executionMode: "executor_v0",
    parameters: [{
      id: "ticketId",
      label: "Ticket ID",
      type: "string",
      required: true
    }, {
      id: "priority",
      label: "Priority",
      type: "string",
      required: true,
      enumValues: ["high", "low"]
    }, {
      id: "source",
      label: "Source",
      type: "string",
      required: true,
      defaultValue: { kind: "static", value: "operator" }
    }],
    effects: [{
      id: "resolve-function",
      kind: "function",
      target: "logic.resolve-ticket-batch",
      description: "Resolve ticket batch",
      function: {
        functionId: "logic.resolve-ticket-batch",
        version: "1.0.0",
        autoUpgrade: false,
        inputMappings: [],
        provenanceObjectTypeIds: ["Ticket"],
        batchExecution: {
          enabled: true,
          listInputId: "requests",
          itemMappings: [{
            fieldId: "ticketId",
            parameterId: "ticketId"
          }, {
            fieldId: "priority",
            parameterId: "priority"
          }, {
            fieldId: "source",
            parameterId: "source"
          }]
        }
      }
    }],
    executor: {
      name: "logic_function",
      supported: true,
      notes: []
    }
  };
}

function authService(
  user: PlatformAuthUser | undefined,
  source: "verified_session" | "api_key" = "verified_session"
): PlatformAuthService {
  return {
    resolveObjectSecurityPrincipal: async (principalId: string) => user && user.status === "active"
      && user.userId.toLowerCase() === principalId.toLowerCase()
      ? {
          id: user.userId,
          displayName: user.displayName,
          roles: user.roles,
          groups: user.groups,
          permissions: user.permissions,
          source
        }
      : null,
    currentSession: async () => ({
      ok: true,
      authenticated: Boolean(user),
      ...(user ? { user } : {}),
      ...(user ? {
        principal: {
          id: user.userId,
          displayName: user.displayName,
          roles: user.roles,
          groups: user.groups,
          permissions: user.permissions,
          source
        }
      } : {}),
      auth: {
        ok: true
      }
    })
  } as unknown as PlatformAuthService;
}

function authUser(userId: string, roles: string[] = [], groups: string[] = []): PlatformAuthUser {
  return {
    userId,
    username: userId,
    displayName: userId,
    status: "active",
    organizationId: "org-governed-write-test",
    defaultSpaceId: "space-governed-write-test",
    roles,
    groups,
    permissions: [],
    createdAt: "2026-06-05T00:00:00.000Z",
    updatedAt: "2026-06-05T00:00:00.000Z"
  };
}

function projectService(
  memberUserId: string,
  ontologyResourceAccess: PlatformProjectOntologyResourceAccessPolicy[] = []
): PlatformProjectService {
  const unused = async (): Promise<never> => {
    throw new Error("not used");
  };
  return {
    listProjects: unused,
    getProject: async (projectId: string, options: PlatformProjectAccessOptions = {}) => ({
      ok: true,
      kind: "platform_project",
      generatedAt: "2026-06-06T00:00:00.000Z",
      project: options.actor === memberUserId || options.unrestricted
        ? projectRecord(projectId, memberUserId, ontologyResourceAccess)
        : null
    }),
    createProject: unused,
    listProjectMembers: unused,
    updateProjectMember: unused,
    removeProjectMember: unused,
    listResourceTypes: unused,
    listResources: unused,
    createResource: unused,
    updateResource: unused,
    archiveResource: unused,
    listResourceFiles: unused,
    readResourceFile: unused
  } as unknown as PlatformProjectService;
}

function projectRecord(
  projectId: string,
  memberUserId: string,
  ontologyResourceAccess: PlatformProjectOntologyResourceAccessPolicy[] = []
): PlatformProjectRecord {
  return {
    projectId,
    name: "Project One",
    portfolio: "Tests",
    role: "owner",
    status: "active",
    icon: "folder-close",
    createdAt: "2026-06-06T00:00:00.000Z",
    createdBy: memberUserId,
    updatedAt: "2026-06-06T00:00:00.000Z",
    updatedBy: memberUserId,
    tags: [],
    ...(ontologyResourceAccess.length ? { ontologyResourceAccess } : {}),
    members: [{
      principalId: memberUserId,
      role: "owner",
      addedAt: "2026-06-06T00:00:00.000Z",
      addedBy: memberUserId
    }]
  };
}

function listen(server: Server): Promise<void> {
  return new Promise((resolve, reject) => {
    server.listen(0, "127.0.0.1", () => resolve());
    server.once("error", reject);
  });
}

function close(server: Server): Promise<void> {
  return new Promise((resolve, reject) => {
    server.close((error) => error ? reject(error) : resolve());
  });
}
