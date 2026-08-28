import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type {
  ActionTypeDefinition,
  WriteExecutorDryRunResult,
  WriteExecutorExecutionResult,
  WriteExecutionOutboxRecord,
  WriteProposalRecord
} from "#shared/actions";
import { createMemoryPlatformPersistence } from "../../core/persistence/platform_persistence_memory.test_support.js";
import { listPlatformDatasetKernelProjectionTestEntries } from "../../core/persistence/platform_dataset_kernel_projection_test_support.js";
import {
  createPlatformWriteProposalServices as createProductionPlatformWriteProposalServices,
  type PlatformActionSideEffectDispatcher,
  type PlatformGovernedWriteExecutor,
  type PlatformWriteProposalServicesOptions
} from "./write_proposal_service.js";
import type { PlatformWriteProposalPersistence } from "./write_proposal_persistence.js";
import { retryExecutionOutbox } from "./write_proposal_execution.js";
import { actionWriteCacheKey } from "./write_proposal_repository.js";

const TEST_REAL_WRITE_FLAG = "TEST_REAL_WRITE_ENABLED";
const TEST_WRITE_TENANT = {
  organizationId: "org-governed-write-test",
  spaceId: "space-governed-write-test"
} as const;

function withTestWriteTenant<T extends { organizationId?: string; spaceId?: string }>(
  scope: T | undefined
): T & typeof TEST_WRITE_TENANT {
  return {
    ...TEST_WRITE_TENANT,
    ...(scope ?? {} as T)
  };
}

function createPlatformWriteProposalServices(
  options: PlatformWriteProposalServicesOptions = {}
): ReturnType<typeof createProductionPlatformWriteProposalServices> {
  const services = createProductionPlatformWriteProposalServices({
    ...options,
    objectWriteAuthorizer: options.objectWriteAuthorizer ?? (async () => ({ blockers: [] }))
  });
  const proposals = services.writeProposals!;
  const dryRuns = services.writeDryRuns!;
  const executions = services.writeExecutions!;
  return {
    ...services,
    writeProposals: {
      ...proposals,
      list: (limit, filters) => proposals.list(limit, withTestWriteTenant(filters)),
      create: (request, actionType) => proposals.create(withTestWriteTenant({
        ...request,
        requestedBy: request.requestedBy ?? "test-operator"
      }), actionType),
      get: (proposalId, filters) => proposals.get(proposalId, withTestWriteTenant(filters)),
      approve: (proposalId, request, filters) =>
        proposals.approve(proposalId, request, withTestWriteTenant(filters)),
      reject: (proposalId, request, filters) =>
        proposals.reject(proposalId, request, withTestWriteTenant(filters)),
      withdraw: (proposalId, request, filters) =>
        proposals.withdraw(proposalId, request, withTestWriteTenant(filters)),
      ...(proposals.shadowExecute
        ? {
            shadowExecute: (proposalId, request, filters) =>
              proposals.shadowExecute!(proposalId, request, withTestWriteTenant(filters))
          }
        : {}),
      ...(proposals.observeOutcome
        ? {
            observeOutcome: (proposalId, request, filters) =>
              proposals.observeOutcome!(proposalId, request, withTestWriteTenant(filters))
          }
        : {}),
      ...(proposals.reviewDecision
        ? {
            reviewDecision: (proposalId, request, filters) =>
              proposals.reviewDecision!(proposalId, request, withTestWriteTenant(filters))
          }
        : {})
    },
    writeDryRuns: {
      ...dryRuns,
      dryRun: (proposalId, filters) => dryRuns.dryRun(proposalId, withTestWriteTenant(filters))
    },
    writeExecutions: {
      ...executions,
      execute: (proposalId, request, filters, executionOptions) =>
        executions.execute(proposalId, request, withTestWriteTenant(filters), executionOptions),
      ...(executions.listOutbox
        ? { listOutbox: (limit, filters) => executions.listOutbox!(limit, withTestWriteTenant(filters)) }
        : {}),
      ...(executions.listOutboxAlerts
        ? { listOutboxAlerts: (limit, filters) => executions.listOutboxAlerts!(limit, withTestWriteTenant(filters)) }
        : {}),
      ...(executions.getOutbox
        ? { getOutbox: (outboxId, filters) => executions.getOutbox!(outboxId, withTestWriteTenant(filters)) }
        : {}),
      ...(executions.drainOutbox
        ? {
            drainOutbox: (request, filters, executionOptions) =>
              executions.drainOutbox!(request, withTestWriteTenant(filters), executionOptions ?? {
                resolvePrincipal: async (principalId) => ({
                  id: principalId,
                  groups: ["test-operators"],
                  source: "verified_session"
                })
              })
          }
        : {}),
      ...(executions.retryOutbox
        ? {
            retryOutbox: (outboxId, request, filters) =>
              executions.retryOutbox!(outboxId, request, withTestWriteTenant(filters))
          }
        : {}),
      ...(executions.revertOutbox
        ? {
            revertOutbox: (outboxId, request, filters, executionOptions) =>
              executions.revertOutbox!(outboxId, request, withTestWriteTenant(filters), executionOptions)
          }
        : {})
    }
  };
}

function windchillActionTypes(): ActionTypeDefinition[] {
  return [
    actionType("create_part", "Create Windchill part proposal", "create_part", ["WindchillPart"], [
      parameter("partNumber", "Part number", "string", true),
      parameter("name", "Name", "string", true),
      parameter("contextId", "Context", "string", true),
      parameter("traceCode", "Trace code", "string", false)
    ], "/Windchill/servlet/odata/ProdMgmt/Parts"),
    actionType("update_document", "Update Windchill document proposal", "update_document", ["WindchillDocument"], [
      parameter("documentNumber", "Document number", "string", true),
      parameter("expectedVersion", "Expected version", "string", false),
      parameter("expectedState", "Expected state", "string", false),
      parameter("propertyName", "Property", "string", true),
      parameter("value", "Value", "string", true),
      parameter("traceCode", "Trace code", "string", false)
    ], "/Windchill/servlet/odata/DocMgmt/Documents"),
    actionType("update_bom", "Update Windchill BOM proposal", "update_bom", ["WindchillPart", "WindchillBomUsage"], [
      parameter("parentNumber", "Parent part", "string", true),
      parameter("childNumber", "Child part", "string", true),
      parameter("expectedVersion", "Expected parent version", "string", false),
      parameter("expectedState", "Expected parent state", "string", false),
      parameter("quantity", "Quantity", "number", false),
      parameter("unit", "Unit", "string", false),
      parameter("bomAction", "BOM action", "string", true),
      parameter("traceCode", "Trace code", "string", false)
    ], "/Windchill/servlet/odata/ProdMgmt/PartUses")
  ];
}

function actionType(
  id: ActionTypeDefinition["id"],
  title: string,
  operation: ActionTypeDefinition["operation"],
  objectTypes: string[],
  parameters: ActionTypeDefinition["parameters"],
  endpoint: string
): ActionTypeDefinition {
  return {
    id,
    version: "1.0.0",
    title,
    description: title,
    operation,
    objectTypes,
    ontology: {
      primaryObjectType: objectTypes[0] ?? "WindchillPart",
      affectedObjectTypes: objectTypes,
      effectObjectTypes: objectTypes
    },
    riskLevel: "high",
    executionMode: "executor_v0",
    approvalRequired: true,
    realWriteEnvironmentFlag: TEST_REAL_WRITE_FLAG,
    parameters,
    validationRules: [],
    effects: [{
      id: `${id}-effect`,
      kind: id === "update_bom" ? "link" : id === "create_part" ? "create" : "update",
      target: objectTypes[0] ?? "WindchillPart",
      description: title,
      endpoint
    }],
    requiredToolboxes: [],
    authorization: {
      allowedGroups: ["windchill-operators"],
      approvalGroups: ["windchill-approvers"]
    },
    executor: {
      name: "test-governed-write-executor",
      supported: true,
      notes: []
    },
    guardrails: []
  };
}

function parameter(
  id: string,
  label: string,
  type: ActionTypeDefinition["parameters"][number]["type"],
  required: boolean
): ActionTypeDefinition["parameters"][number] {
  return { id, label, type, required, description: label };
}

function createWindchillGovernedWriteExecutor(options: {
  realWriteEnabled: () => boolean;
  preflightChecker?: {
    check(plan: Record<string, unknown>): Promise<Partial<NonNullable<WriteExecutorExecutionResult["preflight"]>> & { ok: boolean; blockers: string[]; warnings: string[] }>;
  };
  submitter?: {
    submit(): Promise<{ ok: boolean; retryable: boolean }>;
  };
}): PlatformGovernedWriteExecutor {
  return {
    name: "test-windchill-executor",
    dryRun: async (proposal) => testExecutorDryRun(proposal, options.realWriteEnabled()),
    execute: async (outbox) => {
      const checked = options.preflightChecker
        ? await options.preflightChecker.check({})
        : { ok: true, checkedAt: "2026-06-05T00:01:00.000Z", blockers: [], warnings: [] };
      const preflight: NonNullable<WriteExecutorExecutionResult["preflight"]> = {
        required: true,
        checks: [],
        ...checked,
        checkedAt: checked.checkedAt ?? "2026-06-05T00:01:00.000Z"
      };
      if (!preflight.ok) {
        return {
          ok: false,
          executed: false,
          executedAt: String(preflight.checkedAt ?? "2026-06-05T00:01:00.000Z"),
          executorName: "test-windchill-executor",
          operation: outbox.operation,
          mutationSubmitted: false,
          retryable: false,
          blockers: preflight.blockers,
          warnings: preflight.warnings,
          preflight,
          mutationAudit: {
            auditId: `audit-${outbox.outboxId}`,
            submittedAt: String(preflight.checkedAt ?? "2026-06-05T00:01:00.000Z"),
            outcome: "failed",
            method: "PATCH",
            endpoint: "/Windchill/servlet/odata/DocMgmt/Documents",
            failureKind: "windchill_version_conflict",
            rollback: {
              required: false,
              status: "not_required",
              reason: "Preflight blocked before mutation submission.",
              evidence: [`outbox:${outbox.outboxId}`]
            },
            retryGuidance: [],
            notes: []
          }
        };
      }
      const submitted = await options.submitter?.submit();
      return {
        ok: submitted?.ok ?? true,
        executed: submitted?.ok ?? true,
        executedAt: "2026-06-05T00:02:00.000Z",
        executorName: "test-windchill-executor",
        operation: outbox.operation,
        mutationSubmitted: true,
        retryable: submitted?.retryable ?? false,
        blockers: submitted?.ok === false ? ["submit failed"] : [],
        warnings: [],
        preflight,
        responsePreview: { ok: true }
      };
    }
  };
}

function testExecutorDryRun(
  proposal: WriteProposalRecord,
  realWriteEnabled: boolean
): WriteExecutorDryRunResult {
  return {
    ok: true,
    checkedAt: "2026-06-05T00:00:00.000Z",
    executorName: "test-windchill-executor",
    operation: proposal.operation,
    method: proposal.operation === "create_part" ? "POST" : "PATCH",
    endpoint: proposal.operation === "update_bom"
      ? "/Windchill/servlet/odata/ProdMgmt/PartUses"
      : proposal.operation === "update_document"
        ? "/Windchill/servlet/odata/DocMgmt/Documents"
        : "/Windchill/servlet/odata/ProdMgmt/Parts",
    payloadPreview: proposal.operation === "update_bom"
      ? {
          ParentNumber: targetValue(proposal, "parentNumber"),
          ChildNumber: targetValue(proposal, "childNumber"),
          Quantity: proposal.parameters?.quantity,
          Unit: proposal.parameters?.unit,
          Action: proposal.parameters?.bomAction,
          TraceCode: proposal.parameters?.traceCode,
          TraceCodeValue: "0"
        }
      : { Number: targetValue(proposal, proposal.operation === "create_part" ? "partNumber" : "documentNumber") },
    blockers: [],
    warnings: [],
    realWriteEnabled,
    mutationSubmitted: false,
    preflight: {
      required: true,
      objectNumber: stringTargetValue(proposal, proposal.operation === "update_bom" ? "parentNumber" : "documentNumber"),
      expectedVersion: stringTargetValue(proposal, "expectedVersion"),
      expectedState: stringTargetValue(proposal, "expectedState"),
      checks: ["local fixture preflight"]
    }
  };
}

function targetValue(proposal: WriteProposalRecord, key: string): unknown {
  if (proposal.parameters && key in proposal.parameters) return proposal.parameters[key];
  const preview = proposal.executionTarget?.kind === "saved_object_set"
    ? proposal.executionTarget.objectPreview?.[0]?.properties
    : undefined;
  const aliases: Record<string, string[]> = {
    documentNumber: ["documentNumber", "Number", "objectId"],
    parentNumber: ["parentNumber", "Number", "objectId"],
    childNumber: ["childNumber", "ChildNumber"],
    expectedVersion: ["expectedVersion", "Version"],
    expectedState: ["expectedState", "State"]
  };
  for (const alias of aliases[key] ?? [key]) {
    if (preview && alias in preview) return preview[alias];
  }
  return undefined;
}

function stringTargetValue(proposal: WriteProposalRecord, key: string): string | undefined {
  const value = targetValue(proposal, key);
  return typeof value === "string" ? value : undefined;
}

function writeOutboxRecord(overrides: Partial<WriteExecutionOutboxRecord> = {}): WriteExecutionOutboxRecord {
  return {
    outboxId: "outbox-one",
    proposalId: "proposal-one",
    requestedBy: "operator-one",
    projectId: "demo-manufacturing-ops",
    resourceId: "windchill-documents",
    resourceType: "governed-write",
    organizationId: "org-a",
    spaceId: "space-a",
    operation: "update_document",
    actionTypeId: "windchill-update-document",
    status: "ready_for_retry",
    attempt: 1,
    maxAttempts: 3,
    createdAt: "2026-06-20T10:30:00.000Z",
    updatedAt: "2026-06-20T10:35:00.000Z",
    readinessBlockers: [],
    readinessWarnings: [],
    realWriteEnabled: false,
    executorAttached: false,
    ...overrides
  };
}

function writeProposalForOutbox(outbox: WriteExecutionOutboxRecord): WriteProposalRecord {
  return {
    proposalId: outbox.proposalId,
    projectId: outbox.projectId,
    resourceId: outbox.resourceId,
    resourceType: outbox.resourceType,
    organizationId: outbox.organizationId,
    spaceId: outbox.spaceId,
    requestedBy: outbox.requestedBy,
    createdAt: outbox.createdAt,
    status: "approved",
    mode: "write_proposed",
    riskLevel: "medium",
    title: "Lease fixture",
    question: "Execute lease fixture?",
    operation: outbox.operation,
    actionTypeId: outbox.actionTypeId,
    actionTypeVersion: outbox.actionTypeVersion,
    target: outbox.resourceId ?? "lease-fixture",
    rationale: "Exercise outbox claim behavior.",
    evidencePreview: [],
    actions: [],
    approvalRequired: true,
    separationOfDuties: true,
    blockedReason: ""
  };
}

function governedWriteAuditEvent(eventType: string, subjectId: string) {
  return {
    namespace: "test-runtime",
    eventType,
    subjectId,
    createdAt: "2026-06-20T11:10:00.000Z",
    payload: { subjectId }
  };
}

function offsetIso(base: string, minutes: number): string {
  return new Date(Date.parse(base) + minutes * 60_000).toISOString();
}

describe("write proposal service", () => {
  it("rejects missing governed-write tenant context instead of using a platform default", async () => {
    const services = createProductionPlatformWriteProposalServices({
      actionTypes: windchillActionTypes
    });

    await assert.rejects(
      services.writeProposals!.list(10),
      (error: unknown) =>
        error instanceof Error
        && error.message === "governed write tenant context is required"
        && "status" in error
        && error.status === 400
    );
    await assert.rejects(
      services.writeProposals!.create({ question: "Create a governed proposal" }),
      /governed write tenant context is required/
    );
  });

  it("builds governed object-rule previews from configured mappings without inventing write capability", async () => {
    const objectRule: ActionTypeDefinition = {
      ...actionType(
        "update_support_request",
        "Update support request",
        "update_document",
        ["SupportRequest"],
        [
          parameter("supportrequest_object", "Support request", "object_ref", true),
          parameter("priority", "Priority", "string", true)
        ],
        "proposal-only"
      ),
      executionMode: "proposal_only",
      executor: {
        name: "ontology_rules",
        supported: false,
        notes: ["Explicit data-source executor required."]
      },
      effects: [{
        id: "update-support-request",
        kind: "update",
        target: "SupportRequest",
        objectParameterId: "supportrequest_object",
        description: "Update support request",
        propertyMappings: [
          { propertyId: "priority", value: { source: "parameter", parameterId: "priority" } },
          { propertyId: "updatedBy", value: { source: "current_user" } },
          { propertyId: "sourceTeam", value: {
            source: "object_parameter_property",
            objectParameterId: "supportrequest_object",
            objectPropertyId: "team"
          } }
        ]
      }]
    };
    const services = createPlatformWriteProposalServices({ actionTypes: () => [objectRule] });

    const created = await services.writeProposals!.create({
      actionTypeId: objectRule.id,
      operation: "update_document",
      question: "Raise the request priority",
      requestedBy: "operator@example.com",
      parameters: {
        supportrequest_object: {
          objectTypeId: "SupportRequest",
          objectId: "request-42",
          properties: { team: "Customer Operations" }
        },
        priority: "High",
        ignoredField: "must not leak into mapped payload"
      }
    });

    assert.equal(created.proposal.actions[0]?.target, "SupportRequest/request-42");
    assert.deepEqual(created.proposal.actions[0]?.payloadPreview, {
      priority: "High",
      updatedBy: "operator@example.com",
      sourceTeam: "Customer Operations"
    });
    assert.match(created.proposal.blockedReason, /explicit real-write executor/i);
  });

  it("creates, lists, approves, dry-runs, and blocks proposal-only execution", async () => {
    const services = createPlatformWriteProposalServices({ actionTypes: windchillActionTypes });
    assert.ok(services.writeProposals);
    assert.ok(services.writeDryRuns);
    assert.ok(services.writeExecutions);

    const created = await services.writeProposals.create({
      question: "Create a Windchill part",
      operation: "create_part",
      projectId: "demo-manufacturing-ops",
      target: "WindchillPart WCAI-SVC-001",
      rationale: "Smoke proposal",
      requestedBy: "admin",
      parameters: {
        partNumber: "WCAI-SVC-001",
        name: "Service proposal part",
        contextId: "Demo Product"
      }
    });

    assert.equal(created.audit.written, true);
    assert.equal(created.proposal.status, "draft");
    assert.equal(created.proposal.actionTypeId, "create_part");
    assert.equal(created.proposal.actions[0]?.endpoint, "/Windchill/servlet/odata/ProdMgmt/Parts");

    const visible = await services.writeProposals.list(10, { projectId: "demo-manufacturing-ops" });
    assert.deepEqual(visible.map((proposal) => proposal.proposalId), [created.proposal.proposalId]);
    const hidden = await services.writeProposals.list(10, { projectId: "other-project" });
    assert.equal(hidden.length, 0);

    const approved = await services.writeProposals.approve(
      created.proposal.proposalId,
      { attestation: "decide_as_current_principal", comment: "approved for smoke" },
      { projectId: "demo-manufacturing-ops", actor: "reviewer" }
    );
    assert.equal(approved.proposal.status, "approved");
    assert.equal(approved.proposal.approvedBy, "reviewer");
    assert.equal(approved.proposal.approvalComment, "approved for smoke");

    const dryRun = await services.writeDryRuns.dryRun(created.proposal.proposalId, { projectId: "demo-manufacturing-ops" });
    assert.equal(dryRun.ok, true);
    assert.equal(dryRun.steps[0]?.blocked, true);
    assert.match(dryRun.blockedReason ?? "", /proposal-only/i);

    const execution = await services.writeExecutions.execute(
      created.proposal.proposalId,
      { approvalSecret: "test-secret", confirmRealWrite: true },
      { projectId: "demo-manufacturing-ops" }
    );
    assert.equal(execution.ok, false);
    assert.equal(execution.realWriteEnabled, false);
    assert.equal(execution.executed, false);
    assert.match(execution.blockedReason ?? "", /executor is not attached/i);
    assert.equal(execution.result?.outbox?.status, "waiting_executor");
    assert.equal(execution.result?.outbox?.attempt, 1);
    assert.equal(execution.result?.outbox?.maxAttempts, 3);
    assert.equal(execution.result?.outbox?.executorAttached, false);
    assert.equal(execution.result?.outbox?.realWriteEnabled, false);
    assert.ok(execution.result?.outbox?.nextRetryAt);

    const repeatedExecution = await services.writeExecutions.execute(
      created.proposal.proposalId,
      { approvalSecret: "test-secret", confirmRealWrite: true },
      { projectId: "demo-manufacturing-ops" }
    );
    assert.equal(repeatedExecution.result?.outbox?.outboxId, execution.result?.outbox?.outboxId);
    assert.equal(repeatedExecution.result?.outbox?.createdAt, execution.result?.outbox?.createdAt);

    const listedOutbox = await services.writeExecutions.listOutbox?.(10, { projectId: "demo-manufacturing-ops" });
    assert.equal(listedOutbox?.length, 1);
    assert.equal(listedOutbox?.[0]?.outboxId, execution.result?.outbox?.outboxId);

    const firstDrain = await services.writeExecutions.drainOutbox?.({ limit: 10, force: true }, { projectId: "demo-manufacturing-ops" });
    assert.equal(firstDrain?.summary.processed, 1);
    assert.equal(firstDrain?.summary.rescheduled, 1);
    assert.equal(firstDrain?.summary.failed, 0);
    assert.equal(firstDrain?.outbox[0]?.status, "ready_for_retry");
    assert.equal(firstDrain?.outbox[0]?.attempt, 2);
    assert.ok(firstDrain?.outbox[0]?.nextRetryAt);

    const secondDrain = await services.writeExecutions.drainOutbox?.({ limit: 10, force: true }, { projectId: "demo-manufacturing-ops" });
    assert.equal(secondDrain?.summary.processed, 1);
    assert.equal(secondDrain?.summary.failed, 1);
    assert.equal(secondDrain?.outbox[0]?.status, "failed");
    assert.equal(secondDrain?.outbox[0]?.attempt, 3);
    assert.equal(secondDrain?.outbox[0]?.nextRetryAt, undefined);
    const alerts = await services.writeExecutions.listOutboxAlerts?.(10, { projectId: "demo-manufacturing-ops" });
    assert.equal(alerts?.length, 1);
    assert.equal(alerts?.[0]?.outboxId, secondDrain?.outbox[0]?.outboxId);
    assert.equal(alerts?.[0]?.active, true);
    assert.equal(alerts?.[0]?.severity, "critical");
  });

  it("enforces requester-reviewer separation and immutable reviewer identity", async () => {
    const services = createPlatformWriteProposalServices({ actionTypes: windchillActionTypes });
    const created = await services.writeProposals!.create({
      question: "Governed write requiring independent review",
      operation: "create_part",
      projectId: "demo-manufacturing-ops",
      requestedBy: "operator-one"
    });

    await assert.rejects(
      services.writeProposals!.approve(
        created.proposal.proposalId,
        { attestation: "decide_as_current_principal" },
        { projectId: "demo-manufacturing-ops", actor: "OPERATOR-ONE" }
      ),
      /requester cannot approve/i
    );
    const approved = await services.writeProposals!.approve(
      created.proposal.proposalId,
      { approvalSecret: "test-secret", attestation: "decide_as_current_principal" },
      { projectId: "demo-manufacturing-ops", actor: "reviewer-two" }
    );
    assert.equal(approved.proposal.approvedBy, "reviewer-two");
    const retry = await services.writeProposals!.approve(
      created.proposal.proposalId,
      { approvalSecret: "test-secret", attestation: "decide_as_current_principal" },
      { projectId: "demo-manufacturing-ops", actor: "reviewer-two" }
    );
    assert.equal(retry.audit.written, false);
    await assert.rejects(
      services.writeProposals!.approve(
        created.proposal.proposalId,
        { attestation: "decide_as_current_principal", comment: "change the immutable decision" },
        { projectId: "demo-manufacturing-ops", actor: "reviewer-two" }
      ),
      /approved proposal is immutable/i
    );
    await assert.rejects(
      services.writeProposals!.approve(
        created.proposal.proposalId,
        { attestation: "decide_as_current_principal" },
        { projectId: "demo-manufacturing-ops", actor: "reviewer-three" }
      ),
      /approved proposal is immutable/i
    );
  });

  it("keeps rejection terminal, immutable, and exactly idempotent", async () => {
    const services = createPlatformWriteProposalServices({ actionTypes: windchillActionTypes });
    const created = await services.writeProposals!.create({
      question: "Governed write that may be rejected once",
      operation: "create_part",
      projectId: "demo-manufacturing-ops",
      requestedBy: "operator-one"
    });
    const request = {
      attestation: "decide_as_current_principal" as const,
      reason: "Evidence is insufficient"
    };
    const filters = { projectId: "demo-manufacturing-ops", actor: "reviewer-two" };

    const rejected = await services.writeProposals!.reject(created.proposal.proposalId, request, filters);
    assert.equal(rejected.proposal.status, "rejected");
    assert.equal(rejected.proposal.rejectedBy, "reviewer-two");
    const retry = await services.writeProposals!.reject(created.proposal.proposalId, request, filters);
    assert.equal(retry.audit.written, false);

    await assert.rejects(
      services.writeProposals!.reject(
        created.proposal.proposalId,
        { ...request, reason: "A different terminal rationale" },
        filters
      ),
      /rejected proposal is immutable/i
    );
    await assert.rejects(
      services.writeProposals!.approve(
        created.proposal.proposalId,
        { attestation: "decide_as_current_principal" },
        { projectId: "demo-manufacturing-ops", actor: "reviewer-three" }
      ),
      /rejected proposal cannot be approved/i
    );
  });

  it("allows only the verified requester to withdraw a draft and keeps withdrawal immutable", async () => {
    const services = createPlatformWriteProposalServices({ actionTypes: windchillActionTypes });
    const created = await services.writeProposals!.create({
      projectId: "demo-manufacturing-ops",
      requestedBy: "operator-one",
      question: "Review evidence before approval",
      actionTypeId: "create_part",
      parameters: { partNumber: "P-1", name: "Port call", contextId: "ctx" }
    });
    const request = {
      attestation: "withdraw_as_current_principal" as const,
      reason: "The immutable evidence package has been superseded."
    };
    await assert.rejects(
      services.writeProposals!.withdraw(created.proposal.proposalId, request, {
        projectId: "demo-manufacturing-ops",
        actor: "reviewer-two"
      }),
      /only the verified Proposal requester/i
    );
    const withdrawn = await services.writeProposals!.withdraw(created.proposal.proposalId, request, {
      projectId: "demo-manufacturing-ops",
      actor: "operator-one"
    });
    assert.equal(withdrawn.proposal.status, "withdrawn");
    assert.equal(withdrawn.proposal.withdrawnBy, "operator-one");
    assert.equal(withdrawn.proposal.withdrawalReason, request.reason);
    assert.equal(withdrawn.audit.written, true);
    const retry = await services.writeProposals!.withdraw(created.proposal.proposalId, request, {
      projectId: "demo-manufacturing-ops",
      actor: "operator-one"
    });
    assert.equal(retry.audit.written, false);
    await assert.rejects(
      services.writeProposals!.withdraw(created.proposal.proposalId, { ...request, reason: "Different reason" }, {
        projectId: "demo-manufacturing-ops",
        actor: "operator-one"
      }),
      /withdrawn proposal is immutable/i
    );
    await assert.rejects(
      services.writeProposals!.approve(created.proposal.proposalId, { attestation: "decide_as_current_principal" }, {
        projectId: "demo-manufacturing-ops",
        actor: "reviewer-two"
      }),
      /withdrawn proposal cannot be approved/i
    );
  });

  it("preserves immutable simulation evidence on a governed proposal", async () => {
    const services = createPlatformWriteProposalServices({ actionTypes: windchillActionTypes });
    const created = await services.writeProposals!.create({
      projectId: "demo-manufacturing-ops",
      question: "Review a simulated port-call option",
      actionTypeId: "create_part",
      parameters: { partNumber: "P-1", name: "Port call", contextId: "ctx" },
      simulationEvidence: {
        candidateRunId: "run-candidate",
        baselineRunId: "run-baseline",
        eventIds: ["event-1"],
        metricIds: ["metric-1"],
        profileBinding: { profileId: "maritime.port_call_decision/v1", profileVersion: "1", inputSchemaVersion: "1", executionMode: "inline", rulePack: { id: "maritime", version: "1" }, parametersHash: "sha256:parameters" }
      }
    });
    assert.equal(created.proposal.simulationEvidence?.candidateRunId, "run-candidate");
    assert.equal(created.proposal.simulationEvidence?.baselineRunId, "run-baseline");
  });

  it("records an immutable approved shadow execution without submitting an external write", async () => {
    const services = createPlatformWriteProposalServices({ actionTypes: windchillActionTypes });
    const created = await services.writeProposals!.create({
      projectId: "demo-manufacturing-ops",
      question: "Review a simulated port-call option",
      actionTypeId: "create_part",
      requestedBy: "operator-one",
      parameters: { partNumber: "P-1", name: "Port call", contextId: "ctx" },
      simulationEvidence: {
        candidateRunId: "run-candidate",
        baselineRunId: "run-baseline",
        eventIds: ["event-2", "event-1"],
        metricIds: ["metric-1"],
        profileBinding: { profileId: "maritime.port_call_decision/v1", profileVersion: "1", inputSchemaVersion: "1", executionMode: "inline", rulePack: { id: "maritime", version: "1" }, parametersHash: "sha256:parameters" }
      }
    });
    await assert.rejects(
      services.writeProposals!.shadowExecute!(created.proposal.proposalId, {}, {
        projectId: "demo-manufacturing-ops",
        actor: "operator-one"
      }),
      /independent approval/i
    );
    await services.writeProposals!.approve(created.proposal.proposalId, {
      attestation: "decide_as_current_principal",
      comment: "independent review complete"
    }, {
      projectId: "demo-manufacturing-ops",
      actor: "reviewer-two"
    });

    const first = await services.writeProposals!.shadowExecute!(created.proposal.proposalId, {
      rationale: "Record expected port-call changes only."
    }, {
      projectId: "demo-manufacturing-ops",
      actor: "operator-one"
    });
    assert.equal(first.audit.written, true);
    assert.equal(first.proposal.status, "approved");
    assert.equal(first.shadowExecution.mode, "shadow");
    assert.equal(first.shadowExecution.externalWriteSubmitted, false);
    assert.equal(first.shadowExecution.actualOutcomeStatus, "not_observed");
    assert.equal(first.shadowExecution.approval.approvedBy, "reviewer-two");
    assert.deepEqual(first.shadowExecution.eventIds, ["event-1", "event-2"]);
    assert.equal(first.shadowExecution.expectedChanges.length, 1);
    assert.match(first.shadowExecution.inputDigest, /^sha256:[a-f0-9]{64}$/);

    const retry = await services.writeProposals!.shadowExecute!(created.proposal.proposalId, {
      rationale: "Record expected port-call changes only."
    }, {
      projectId: "demo-manufacturing-ops",
      actor: "operator-one"
    });
    assert.equal(retry.audit.written, false);
    assert.equal(retry.shadowExecution.shadowExecutionId, first.shadowExecution.shadowExecutionId);
    assert.equal((await services.writeExecutions!.listOutbox?.(10, { projectId: "demo-manufacturing-ops" }))?.length, 0);
  });

  it("appends authoritative outcomes and independent decision reviews without accepting Simulation as Actual", async () => {
    const services = createPlatformWriteProposalServices({
      actionTypes: () => windchillActionTypes().map((action) => action.id === "create_part"
        ? { ...action, authorization: { ...action.authorization, approvalGroups: ["decision-reviewers"] } }
        : action)
    });
    const created = await services.writeProposals!.create({
      projectId: "demo-manufacturing-ops",
      question: "Review a simulated port-call option",
      actionTypeId: "create_part",
      requestedBy: "operator-one",
      parameters: { partNumber: "P-1", name: "Port call", contextId: "ctx" },
      simulationEvidence: {
        candidateRunId: "run-candidate",
        baselineRunId: "run-baseline",
        eventIds: ["event-1"],
        metricIds: ["metric-1"],
        profileBinding: { profileId: "maritime.port_call_decision/v1", profileVersion: "1", inputSchemaVersion: "1", executionMode: "inline", rulePack: { id: "maritime", version: "1" }, parametersHash: "sha256:parameters" }
      }
    });
    await services.writeProposals!.approve(created.proposal.proposalId, { attestation: "decide_as_current_principal" }, {
      projectId: "demo-manufacturing-ops",
      actor: "approver-two"
    });
    await services.writeProposals!.shadowExecute!(created.proposal.proposalId, {}, {
      projectId: "demo-manufacturing-ops",
      actor: "operator-one"
    });
    assert.deepEqual(created.proposal.approvalGroups, ["decision-reviewers"]);

    const request = {
      observedAt: "2026-07-21T12:00:00.000Z",
      measurementBasis: "Authoritative berth event timestamps, minutes from pilot boarding to all-fast.",
      source: {
        kind: "ontology_object_version" as const,
        sourceId: "port-call:TENAGA-BARU-I",
        sourceVersion: "object-version-42",
        evidenceDigest: `sha256:${"a".repeat(64)}`,
        verification: "signer_attested" as const
      },
      metrics: [{ metricId: "time_to_all_fast_minutes", semantics: "Elapsed minutes from pilot boarding to all-fast", value: 47, unit: "minutes" }]
    };
    await assert.rejects(
      services.writeProposals!.observeOutcome!(created.proposal.proposalId, {
        ...request,
        source: { ...request.source, verification: "platform_verified" }
      } as unknown as typeof request, { projectId: "demo-manufacturing-ops", actor: "outcome-signer" }),
      /cannot be self-asserted/i
    );
    await assert.rejects(
      services.writeProposals!.observeOutcome!(created.proposal.proposalId, {
        ...request,
        source: { ...request.source, verification: "request_platform_verification" }
      }, { projectId: "demo-manufacturing-ops", actor: "outcome-signer" }),
      /trusted outcome evidence resolver is unavailable/i
    );
    await assert.rejects(
      services.writeProposals!.observeOutcome!(created.proposal.proposalId, {
        ...request,
        source: { ...request.source, sourceId: "run-candidate" }
      }, { projectId: "demo-manufacturing-ops", actor: "outcome-signer" }),
      /simulation runs cannot be recorded/i
    );
    const observed = await services.writeProposals!.observeOutcome!(created.proposal.proposalId, request, {
      projectId: "demo-manufacturing-ops",
      actor: "outcome-signer"
    });
    assert.equal(observed.audit.written, true);
    assert.equal(observed.observation.simulationDerived, false);
    assert.equal(observed.observation.actualOutcomeStatus, "observed");
    assert.match(observed.observation.inputDigest, /^sha256:[a-f0-9]{64}$/);
    const observedRetry = await services.writeProposals!.observeOutcome!(created.proposal.proposalId, request, {
      projectId: "demo-manufacturing-ops",
      actor: "outcome-signer"
    });
    assert.equal(observedRetry.audit.written, false);
    assert.equal(observedRetry.observation.observationId, observed.observation.observationId);

    const reviewRequest = {
      observationIds: [observed.observation.observationId],
      assessment: "partially_confirmed" as const,
      findings: ["Observed berth completion was slower than the shadow expectation."],
      rationale: "The authoritative timestamps support only part of the expected operational improvement."
    };
    await assert.rejects(
      services.writeProposals!.reviewDecision!(created.proposal.proposalId, reviewRequest, {
        projectId: "demo-manufacturing-ops",
        actor: "outcome-signer"
      }),
      /reviewer must be independent/i
    );
    await assert.rejects(
      services.writeProposals!.reviewDecision!(created.proposal.proposalId, reviewRequest, {
        projectId: "demo-manufacturing-ops",
        actor: "approver-two"
      }),
      /reviewer must be independent/i
    );
    await assert.rejects(
      services.writeProposals!.reviewDecision!(created.proposal.proposalId, reviewRequest, {
        projectId: "demo-manufacturing-ops",
        actor: "operator-one"
      }),
      /reviewer must be independent/i
    );
    const reviewed = await services.writeProposals!.reviewDecision!(created.proposal.proposalId, reviewRequest, {
      projectId: "demo-manufacturing-ops",
      actor: "decision-reviewer"
    });
    assert.equal(reviewed.audit.written, true);
    assert.equal(reviewed.review.independentReview, true);
    assert.equal(reviewed.review.actualOutcomeStatus, "reviewed");
    assert.equal(reviewed.proposal.outcomeObservations?.length, 1);
    assert.equal(reviewed.proposal.decisionReviews?.length, 1);
    const reviewedRetry = await services.writeProposals!.reviewDecision!(created.proposal.proposalId, reviewRequest, {
      projectId: "demo-manufacturing-ops",
      actor: "decision-reviewer"
    });
    assert.equal(reviewedRetry.audit.written, false);
    assert.equal((await services.writeExecutions!.listOutbox?.(10, { projectId: "demo-manufacturing-ops" }))?.length, 0);
  });

  it("records platform_verified only after a trusted outcome evidence resolver confirms the exact source", async () => {
    const services = createPlatformWriteProposalServices({
      actionTypes: windchillActionTypes,
      outcomeEvidenceVerifier: async ({ source }) => ({ ...source, verification: "platform_verified" })
    });
    const created = await services.writeProposals!.create({
      projectId: "demo-manufacturing-ops",
      requestedBy: "operator-one",
      question: "Verify an authoritative port-call outcome",
      actionTypeId: "create_part",
      parameters: { partNumber: "P-VERIFIED", name: "Port call", contextId: "ctx" },
      simulationEvidence: {
        candidateRunId: "run-candidate",
        eventIds: [],
        metricIds: [],
        profileBinding: { profileId: "maritime.port_call_decision/v1", profileVersion: "1", inputSchemaVersion: "1", executionMode: "inline", rulePack: { id: "maritime", version: "1" }, parametersHash: "sha256:parameters" }
      }
    });
    await services.writeProposals!.approve(created.proposal.proposalId, { attestation: "decide_as_current_principal" }, {
      projectId: "demo-manufacturing-ops",
      actor: "approver-two"
    });
    await services.writeProposals!.shadowExecute!(created.proposal.proposalId, {}, {
      projectId: "demo-manufacturing-ops",
      actor: "operator-one"
    });
    const observed = await services.writeProposals!.observeOutcome!(created.proposal.proposalId, {
      observedAt: "2026-07-21T12:00:00.000Z",
      measurementBasis: "Retained object snapshot",
      source: {
        kind: "ontology_object_version",
        sourceId: "ontology-object:PortCall:tenaga-baru-i",
        sourceVersion: "snapshot-42",
        evidenceDigest: `sha256:${"a".repeat(64)}`,
        verification: "request_platform_verification"
      },
      metrics: [{ metricId: "delay_minutes", semantics: "Observed delay", value: 42, unit: "minutes" }]
    }, { projectId: "demo-manufacturing-ops", actor: "outcome-signer" });
    assert.equal(observed.observation.source.verification, "platform_verified");
    assert.equal(observed.audit.written, true);
  });

  it("uses a deterministic evidence identity to prevent duplicate Simulation proposals", async () => {
    const services = createPlatformWriteProposalServices({ actionTypes: windchillActionTypes });
    const request = {
      projectId: "demo-manufacturing-ops",
      resourceId: "operations-app",
      resourceType: "runtime-application",
      question: "Review a simulated port-call option",
      actionTypeId: "create_part",
      parameters: { partNumber: "P-1", name: "Port call", contextId: "ctx" },
      simulationEvidence: {
        candidateRunId: "run-candidate",
        eventIds: ["event-2", "event-1"],
        metricIds: ["metric-1"],
        profileBinding: { profileId: "maritime.port_call_decision/v1", profileVersion: "1", inputSchemaVersion: "1", executionMode: "inline" as const, rulePack: { id: "maritime", version: "1" }, parametersHash: "sha256:parameters" }
      }
    };
    const first = await services.writeProposals!.create(request);
    const second = await services.writeProposals!.create({
      ...request,
      simulationEvidence: { ...request.simulationEvidence, eventIds: ["event-1", "event-2"] }
    });

    assert.match(first.proposal.proposalId, /^proposal-simulation-[a-f0-9]{32}$/);
    assert.equal(second.proposal.proposalId, first.proposal.proposalId);
    assert.equal(second.audit.written, false);
    assert.equal((await services.writeProposals!.list(20, {
      projectId: request.projectId,
      resourceId: request.resourceId,
      resourceType: request.resourceType
    })).length, 1);
  });

  it("creates a new immutable Proposal identity when governed Simulation evidence changes", async () => {
    const services = createPlatformWriteProposalServices({ actionTypes: windchillActionTypes });
    const request = {
      projectId: "demo-manufacturing-ops",
      resourceId: "operations-app",
      resourceType: "runtime-application",
      question: "Review a simulated port-call option",
      actionTypeId: "create_part",
      simulationEvidence: {
        candidateRunId: "run-candidate",
        eventIds: ["event-1"],
        metricIds: ["metric-1"],
        profileBinding: {
          profileId: "maritime.port_call_decision/v1",
          profileVersion: "1",
          inputSchemaVersion: "1",
          executionMode: "inline" as const,
          rulePack: { id: "maritime", version: "1" },
          parametersHash: "sha256:parameters"
        }
      }
    };
    const withoutBaseline = await services.writeProposals!.create(request);
    const withBaseline = await services.writeProposals!.create({
      ...request,
      simulationEvidence: { ...request.simulationEvidence, baselineRunId: "run-baseline" }
    });
    const withDifferentMetrics = await services.writeProposals!.create({
      ...request,
      simulationEvidence: { ...request.simulationEvidence, metricIds: ["metric-2"] }
    });

    assert.notEqual(withBaseline.proposal.proposalId, withoutBaseline.proposal.proposalId);
    assert.notEqual(withDifferentMetrics.proposal.proposalId, withoutBaseline.proposal.proposalId);
    assert.equal(withBaseline.proposal.simulationEvidence?.baselineRunId, "run-baseline");
  });

  it("keeps deterministic proposals and outboxes isolated across tenants", async () => {
    const services = createPlatformWriteProposalServices({ actionTypes: windchillActionTypes });
    const tenantA = { organizationId: "org-a", spaceId: "space-a" };
    const tenantB = { organizationId: "org-b", spaceId: "space-b" };
    const request = {
      projectId: "demo-manufacturing-ops",
      resourceId: "operations-app",
      resourceType: "runtime-application" as const,
      question: "Review the same simulated option",
      actionTypeId: "create_part",
      requestedBy: "requester",
      parameters: { partNumber: "P-1", name: "Port call", contextId: "ctx" },
      simulationEvidence: {
        candidateRunId: "run-candidate",
        eventIds: ["event-1"],
        metricIds: ["metric-1"],
        profileBinding: {
          profileId: "maritime.port_call_decision/v1",
          profileVersion: "1",
          inputSchemaVersion: "1",
          executionMode: "inline" as const,
          rulePack: { id: "maritime", version: "1" },
          parametersHash: "sha256:parameters"
        }
      }
    };

    const createdA = await services.writeProposals!.create({ ...request, ...tenantA });
    const createdB = await services.writeProposals!.create({ ...request, ...tenantB });
    const approvalRequest = {
      approvalSecret: "test-secret",
      attestation: "decide_as_current_principal"
    } as Parameters<NonNullable<typeof services.writeProposals>["approve"]>[1];

    assert.notEqual(createdA.proposal.proposalId, createdB.proposal.proposalId);
    assert.equal(createdA.audit.written, true);
    assert.equal(createdB.audit.written, true);

    await services.writeProposals!.approve(
      createdA.proposal.proposalId,
      approvalRequest,
      { ...tenantA, projectId: request.projectId, actor: "reviewer-a" }
    );
    assert.equal((await services.writeProposals!.get(createdB.proposal.proposalId, {
      ...tenantB,
      projectId: request.projectId
    })).status, "draft");

    await services.writeProposals!.approve(
      createdB.proposal.proposalId,
      approvalRequest,
      { ...tenantB, projectId: request.projectId, actor: "reviewer-b" }
    );
    const executionA = await services.writeExecutions!.execute(
      createdA.proposal.proposalId,
      { approvalSecret: "test-secret", confirmRealWrite: true },
      { ...tenantA, projectId: request.projectId }
    );
    const executionB = await services.writeExecutions!.execute(
      createdB.proposal.proposalId,
      { approvalSecret: "test-secret", confirmRealWrite: true },
      { ...tenantB, projectId: request.projectId }
    );

    assert.notEqual(executionA.result?.outbox?.outboxId, executionB.result?.outbox?.outboxId);
    assert.deepEqual((await services.writeExecutions!.listOutbox!(10, tenantA)).map((outbox) => outbox.organizationId), ["org-a"]);
    assert.deepEqual((await services.writeExecutions!.listOutbox!(10, tenantB)).map((outbox) => outbox.organizationId), ["org-b"]);
  });

  it("requires an explicit principal decision attestation before approval", async () => {
    const services = createPlatformWriteProposalServices({ actionTypes: windchillActionTypes });
    const created = await services.writeProposals!.create({
      question: "Update Windchill document",
      operation: "update_document",
      projectId: "demo-manufacturing-ops",
      parameters: {
        documentNumber: "DOC-1",
        propertyName: "Title",
        value: "New title"
      }
    });

    await assert.rejects(
      services.writeProposals!.approve(created.proposal.proposalId, { approvalSecret: "legacy-placebo" }, { projectId: "demo-manufacturing-ops" }),
      /verified principal decision attestation is required/
    );
  });

  it("records executor dry-run contract when an executor is attached but real writes are disabled", async () => {
    const executor: PlatformGovernedWriteExecutor = {
      name: "test-windchill-executor",
      dryRun: async (proposal) => ({
        ok: true,
        checkedAt: "2026-06-05T00:00:00.000Z",
        executorName: "test-windchill-executor",
        operation: proposal.operation,
        method: "POST",
        endpoint: "/Windchill/servlet/odata/ProdMgmt/Parts",
        payloadPreview: { Number: proposal.parameters?.partNumber },
        blockers: [],
        warnings: [],
        realWriteEnabled: false,
        mutationSubmitted: false
      })
    };
    const services = createPlatformWriteProposalServices({
      actionTypes: windchillActionTypes,
      realWriteEnabled: () => false,
      executor
    });
    const created = await services.writeProposals!.create({
      question: "Create a Windchill part with dry-run executor",
      operation: "create_part",
      projectId: "demo-manufacturing-ops",
      parameters: {
        partNumber: "WCAI-EXECUTOR-DRY-RUN",
        name: "Executor dry-run part",
        contextId: "Demo Product",
        traceCode: "CHANGE-1"
      }
    });
    await services.writeProposals!.approve(created.proposal.proposalId, {
      attestation: "decide_as_current_principal"
    }, { projectId: "demo-manufacturing-ops", actor: "reviewer-one" });

    const execution = await services.writeExecutions!.execute(created.proposal.proposalId, {
      approvalSecret: "test-secret",
      confirmRealWrite: true
    }, { projectId: "demo-manufacturing-ops", actor: "reviewer-one" });
    assert.equal(execution.realWriteEnabled, false);
    assert.equal(execution.executed, false);
    assert.match(execution.blockedReason ?? "", /environment flag/i);
    assert.equal(execution.result?.outbox?.status, "waiting_enablement");
    assert.equal(execution.result?.outbox?.executorAttached, true);
    assert.equal(execution.result?.outbox?.realWriteEnabled, false);
    assert.equal(execution.result?.executorDryRun?.executorName, "test-windchill-executor");
    assert.equal(execution.result?.executorDryRun?.method, "POST");
    assert.equal(execution.result?.executorDryRun?.mutationSubmitted, false);

    const drained = await services.writeExecutions!.drainOutbox?.({ limit: 10, force: true }, { projectId: "demo-manufacturing-ops" });
    assert.equal(drained?.summary.processed, 0);
    assert.equal(drained?.summary.skipped, 0);
  });

  it("selects plugin executors by governed Action identity instead of attaching one connector globally", async () => {
    const calls: string[] = [];
    const executor: PlatformGovernedWriteExecutor = {
      name: "create-part-only",
      readiness: () => ({ checks: ["Connector-owned readiness executed."] }),
      dryRun: async (proposal) => {
        calls.push(proposal.actionTypeId ?? proposal.operation);
        return {
          ok: true,
          checkedAt: "2026-07-22T00:00:00.000Z",
          executorName: "create-part-only",
          operation: proposal.operation,
          method: "POST",
          endpoint: "/parts",
          blockers: [],
          warnings: [],
          realWriteEnabled: false,
          mutationSubmitted: false
        };
      }
    };
    const services = createPlatformWriteProposalServices({
      actionTypes: windchillActionTypes,
      executorBindings: [{
        actionTypeIds: ["create_part"],
        operations: ["create_part"],
        executor,
        realWriteEnabled: () => false
      }]
    });
    const createPart = await services.writeProposals!.create({
      question: "Create a part through the bound executor",
      operation: "create_part",
      projectId: "demo-manufacturing-ops",
      parameters: {
        partNumber: "BOUND-1",
        name: "Bound executor",
        contextId: "Demo Product"
      }
    });
    const updateDocument = await services.writeProposals!.create({
      question: "Keep an unrelated connector action detached",
      operation: "update_document",
      projectId: "demo-manufacturing-ops",
      parameters: {
        documentNumber: "DOC-1",
        expectedVersion: "A.1",
        propertyName: "Title",
        value: "Updated"
      }
    });
    for (const proposal of [createPart.proposal, updateDocument.proposal]) {
      await services.writeProposals!.approve(proposal.proposalId, { attestation: "decide_as_current_principal" }, {
        projectId: "demo-manufacturing-ops",
        actor: "independent-reviewer"
      });
    }
    const bound = await services.writeExecutions!.execute(createPart.proposal.proposalId, {
      approvalSecret: "secret",
      confirmRealWrite: true
    }, { projectId: "demo-manufacturing-ops", actor: "reviewer-one" });
    const detached = await services.writeExecutions!.execute(updateDocument.proposal.proposalId, {
      approvalSecret: "secret",
      confirmRealWrite: true
    }, { projectId: "demo-manufacturing-ops", actor: "reviewer-one" });

    assert.deepEqual(calls, ["create_part"]);
    assert.equal(bound.result?.outbox?.executorAttached, true);
    assert.equal(detached.result?.outbox?.executorAttached, false);
    assert.equal(detached.result?.executorDryRun, undefined);
  });

  it("fails startup when two connector executors claim the same governed Action", () => {
    const executor = (name: string): PlatformGovernedWriteExecutor => ({
      name,
      dryRun: async (proposal) => ({
        ok: true,
        checkedAt: "2026-07-22T00:00:00.000Z",
        executorName: name,
        operation: proposal.operation,
        blockers: [],
        warnings: [],
        realWriteEnabled: false,
        mutationSubmitted: false
      })
    });

    assert.throws(() => createPlatformWriteProposalServices({
      executorBindings: [
        { actionTypeIds: ["shared.action"], executor: executor("connector-a") },
        { actionTypeIds: ["shared.action"], executor: executor("connector-b") }
      ]
    }), /owned by both 'connector-a' and 'connector-b'/);
  });

  it("marks outbox executed when an enabled executor execution succeeds", async () => {
    const executor: PlatformGovernedWriteExecutor = {
      name: "test-windchill-executor",
      dryRun: async (proposal) => ({
        ok: true,
        checkedAt: "2026-06-05T00:00:00.000Z",
        executorName: "test-windchill-executor",
        operation: proposal.operation,
        method: "POST",
        endpoint: "/Windchill/servlet/odata/ProdMgmt/Parts",
        payloadPreview: { Number: proposal.parameters?.partNumber },
        blockers: [],
        warnings: [],
        realWriteEnabled: true,
        mutationSubmitted: false
      }),
      execute: async (outbox) => ({
        ok: true,
        executed: true,
        startedAt: "2026-06-05T00:00:58.000Z",
        executedAt: "2026-06-05T00:01:00.000Z",
        executorName: "test-windchill-executor",
        operation: outbox.operation,
        mutationSubmitted: true,
        retryable: false,
        blockers: [],
        warnings: [],
        responsePreview: { objectId: "OR:wt.part.WTPart:1" },
        createdLinks: [{
          effectId: "assign-owner",
          linkTypeId: "part-owner",
          source: { objectTypeId: "Part", objectId: "OR:wt.part.WTPart:1" },
          target: { objectTypeId: "Person", objectId: "person-1" },
          backingObjectTypeId: "PartOwnerEdge",
          backingObjectId: "edge-1"
        }]
      })
    };
    const services = createPlatformWriteProposalServices({
      actionTypes: windchillActionTypes,
      realWriteEnabled: () => true,
      executor
    });
    const created = await services.writeProposals!.create({
      question: "Create a Windchill part with enabled executor",
      operation: "create_part",
      projectId: "demo-manufacturing-ops",
      parameters: {
        partNumber: "WCAI-EXECUTOR-LIVE",
        name: "Executor live part",
        contextId: "Demo Product",
        traceCode: "CHANGE-2"
      }
    });
    await services.writeProposals!.approve(created.proposal.proposalId, {
      attestation: "decide_as_current_principal"
    }, { projectId: "demo-manufacturing-ops", actor: "reviewer-one" });

    const execution = await services.writeExecutions!.execute(created.proposal.proposalId, {
      approvalSecret: "test-secret",
      confirmRealWrite: true
    }, { projectId: "demo-manufacturing-ops" });
    assert.equal(execution.realWriteEnabled, true);
    assert.equal(execution.executed, false);
    assert.equal(execution.result?.outbox?.status, "waiting_executor");
    assert.equal(execution.result?.outbox?.executorDryRun?.realWriteEnabled, true);

    const drained = await services.writeExecutions!.drainOutbox?.({ limit: 10, force: true }, { projectId: "demo-manufacturing-ops" });
    assert.equal(drained?.summary.processed, 1);
    assert.equal(drained?.summary.executed, 1);
    assert.equal(drained?.summary.failed, 0);
    assert.equal(drained?.outbox[0]?.status, "executed");
    assert.equal(drained?.outbox[0]?.executorExecution?.mutationSubmitted, true);
    assert.equal(drained?.outbox[0]?.executorExecution?.startedAt, "2026-06-05T00:00:58.000Z");
    assert.deepEqual(drained?.outbox[0]?.executorExecution?.responsePreview, { objectId: "OR:wt.part.WTPart:1" });
    assert.equal(
      drained?.outbox[0]?.executorExecution?.createdLinks?.[0]?.backingObjectId,
      "edge-1"
    );
    assert.equal(
      (await services.writeProposals!.get(created.proposal.proposalId, { projectId: "demo-manufacturing-ops" })).status,
      "executed"
    );
  });

  it("starts a schedule before object edits and resolves its run RID into the executor payload", async () => {
    const action = actionType(
      "create_part",
      "Build and create part",
      "create_part",
      ["WindchillPart"],
      [parameter("partNumber", "Part number", "string", true)],
      "/parts"
    );
    action.effects = [
      {
        id: "build-part",
        kind: "schedule",
        target: "ri.scheduler.main.schedule.part",
        description: "Start part build",
        schedule: {
          scheduleRid: "ri.scheduler.main.schedule.part",
          parameterMappings: [{
            scheduleParameterId: "part_number",
            value: { source: "parameter", parameterId: "partNumber" }
          }]
        }
      },
      {
        id: "create-part",
        kind: "create",
        target: "WindchillPart",
        description: "Create part",
        propertyMappings: [
          {
            propertyId: "partNumber",
            value: { source: "parameter", parameterId: "partNumber" }
          },
          {
            propertyId: "buildRunRid",
            value: { source: "schedule_run_rid", scheduleEffectId: "build-part" }
          }
        ]
      }
    ];
    const order: string[] = [];
    let executorPayload: unknown;
    const executor: PlatformGovernedWriteExecutor = {
      name: "test-governed-write-executor",
      dryRun: async (proposal) => ({
        ok: true,
        checkedAt: "2026-07-28T00:00:00.000Z",
        executorName: "test-governed-write-executor",
        operation: proposal.operation,
        payloadPreview: proposal.actions[1]?.payloadPreview,
        blockers: [],
        warnings: [],
        realWriteEnabled: false,
        mutationSubmitted: false
      }),
      execute: async (outbox) => {
        order.push("object");
        executorPayload = outbox.executorDryRun?.payloadPreview;
        return {
          ok: true,
          executed: true,
          executedAt: "2026-07-28T00:00:02.000Z",
          executorName: "test-governed-write-executor",
          operation: outbox.operation,
          mutationSubmitted: true,
          retryable: false,
          blockers: [],
          warnings: []
        };
      }
    };
    const services = createPlatformWriteProposalServices({
      actionTypes: () => [action],
      realWriteEnabled: () => true,
      executor,
      sideEffectDispatcher: {
        name: "schedule-test",
        dispatch: async (input) => {
          order.push("schedule");
          return {
            ok: true,
            completedAt: "2026-07-28T00:00:01.000Z",
            dispatcherName: "schedule-test",
            retryable: false,
            blockers: [],
            warnings: [],
            outputPreview: {
              scheduleRid: input.effect.schedule?.scheduleRid,
              scheduleRunRid: "ri.scheduler.main.run.part-1",
              startedAt: "2026-07-28T00:00:01.000Z"
            }
          };
        }
      }
    });
    const created = await services.writeProposals!.create({
      actionTypeId: action.id,
      operation: "create_part",
      question: "Build and create P-101",
      projectId: "project-one",
      requestedBy: "operator-one",
      parameters: { partNumber: "P-101" }
    });
    await services.writeProposals!.approve(created.proposal.proposalId, {
      attestation: "decide_as_current_principal"
    }, { projectId: "project-one", actor: "reviewer-one" });
    await services.writeExecutions!.execute(created.proposal.proposalId, {
      approvalSecret: "test-secret",
      confirmRealWrite: true
    }, { projectId: "project-one" });

    const drained = await services.writeExecutions!.drainOutbox!(
      { limit: 10, force: true },
      { projectId: "project-one" }
    );
    assert.deepEqual(order, ["schedule", "object"]);
    assert.deepEqual(executorPayload, {
      partNumber: "P-101",
      buildRunRid: "ri.scheduler.main.run.part-1"
    });
    assert.equal(
      drained.outbox[0]?.scheduleRuns?.[0]?.scheduleRunRid,
      "ri.scheduler.main.run.part-1"
    );
  });

  it("runs one writeback before object changes and records best-effort side effects after success", async () => {
    const action: ActionTypeDefinition = {
      ...windchillActionTypes()[0]!,
      effects: [
        {
          id: "erp-writeback",
          kind: "webhook",
          target: "erp-part-writeback",
          description: "Write the decision to ERP",
          webhook: {
            webhookId: "erp-part-writeback",
            mode: "writeback",
            inputMappings: [],
            outputSchema: [{
              id: "externalPartId",
              path: ["externalPartId"],
              type: "string",
              required: true
            }]
          }
        },
        {
          id: "audit-webhook",
          kind: "webhook",
          target: "audit-stream",
          description: "Send an audit event",
          webhook: {
            webhookId: "audit-stream",
            mode: "side_effect",
            inputMappings: []
          }
        },
        {
          id: "owner-notification",
          kind: "notify",
          target: "foundry-notifications",
          description: "Notify the owner",
          notification: {
            recipients: [{ source: "current_user" }],
            subject: "Part created",
            body: "The requested part was created."
          }
        }
      ]
    };
    const calls: string[] = [];
    const dispatcher: PlatformActionSideEffectDispatcher = {
      name: "test-action-side-effects",
      dispatch: async ({ effect, phase }) => {
        calls.push(`${phase}:${effect.id}`);
        return {
          ok: effect.id !== "audit-webhook",
          completedAt: "2026-06-05T00:01:30.000Z",
          dispatcherName: "test-action-side-effects",
          retryable: false,
          blockers: effect.id === "audit-webhook" ? ["audit endpoint unavailable"] : [],
          warnings: [],
          outputPreview: effect.id === "erp-writeback" ? {
            operationId: "operation-erp-writeback",
            status: "completed",
            detail: "ERP writeback completed",
            webhookDispatch: {
              dryRun: false,
              statusCode: 200,
              responseBody: { externalPartId: "ERP-42", accessToken: "must-not-persist" }
            }
          } : undefined
        };
      }
    };
    const executor: PlatformGovernedWriteExecutor = {
      name: "test-object-store-v2",
      dryRun: async (proposal) => testExecutorDryRun(proposal, true),
      execute: async (outbox) => {
        calls.push("object-write");
        const preview = outbox.sideEffectExecutions
          ?.find((execution) => execution.effectId === "erp-writeback")
          ?.outputPreview as Record<string, unknown>;
        assert.equal(preview.operationId, "operation-erp-writeback");
        const retainedDispatch = preview.webhookDispatch as Record<string, unknown>;
        assert.equal(retainedDispatch.dryRun, false);
        assert.equal(retainedDispatch.statusCode, 200);
        assert.equal(Object.hasOwn(retainedDispatch, "responseBody"), false);
        assert.deepEqual(retainedDispatch.declaredResponse, { externalPartId: "ERP-42" });
        assert.match(String(retainedDispatch.responseDigest), /^sha256:[a-f0-9]{64}$/);
        return {
          ok: true,
          executed: true,
          executedAt: "2026-06-05T00:01:00.000Z",
          executorName: "test-object-store-v2",
          operation: outbox.operation,
          mutationSubmitted: true,
          retryable: false,
          blockers: [],
          warnings: []
        };
      }
    };
    const services = createPlatformWriteProposalServices({
      actionTypes: () => [action],
      realWriteEnabled: () => true,
      executor,
      sideEffectDispatcher: dispatcher
    });
    const created = await services.writeProposals!.create({
      question: "Create a part and orchestrate side effects",
      actionTypeId: action.id,
      operation: "create_part",
      projectId: "demo-manufacturing-ops",
      requestedBy: "operator-one",
      parameters: {
        partNumber: "WCAI-SIDE-EFFECTS",
        name: "Side effects part",
        contextId: "Demo Product"
      }
    }, action);
    await services.writeProposals!.approve(created.proposal.proposalId, {
      attestation: "decide_as_current_principal"
    }, { projectId: "demo-manufacturing-ops", actor: "reviewer-one" });
    await services.writeExecutions!.execute(created.proposal.proposalId, {
      approvalSecret: "test-secret",
      confirmRealWrite: true
    }, { projectId: "demo-manufacturing-ops", actor: "operator-one" });

    const drained = await services.writeExecutions!.drainOutbox!({ limit: 10, force: true }, {
      projectId: "demo-manufacturing-ops",
      actor: "operator-one"
    });
    assert.deepEqual(calls, [
      "pre_object_write:erp-writeback",
      "object-write",
      "post_object_write:audit-webhook",
      "post_object_write:owner-notification"
    ]);
    assert.equal(drained.outbox[0]?.status, "executed");
    assert.equal(drained.outbox[0]?.sideEffectExecutions?.length, 3);
    assert.equal(
      drained.outbox[0]?.sideEffectExecutions?.find((execution) => execution.effectId === "audit-webhook")?.status,
      "failed"
    );
    assert.equal(
      drained.outbox[0]?.sideEffectExecutions?.find((execution) => execution.effectId === "audit-webhook")?.failureVisibleToUser,
      false
    );
    assert.equal(
      (await services.writeProposals!.get(created.proposal.proposalId, { projectId: "demo-manufacturing-ops" })).status,
      "executed"
    );
  });

  it("blocks every side effect and object mutation when the queued requester is no longer active", async () => {
    const action: ActionTypeDefinition = {
      ...windchillActionTypes()[0]!,
      effects: [{
        id: "source-writeback",
        kind: "webhook",
        target: "source-system",
        description: "Update source before object mutation",
        webhook: {
          webhookId: "source-system",
          mode: "writeback",
          inputMappings: []
        }
      }]
    };
    const calls: string[] = [];
    const services = createPlatformWriteProposalServices({
      actionTypes: () => [action],
      realWriteEnabled: () => true,
      executor: {
        name: "current-principal-gated-executor",
        dryRun: async (proposal) => testExecutorDryRun(proposal, true),
        execute: async (outbox) => {
          calls.push("object-write");
          return {
            ok: true,
            executed: true,
            executedAt: new Date().toISOString(),
            executorName: "current-principal-gated-executor",
            operation: outbox.operation,
            mutationSubmitted: true,
            retryable: false,
            blockers: [],
            warnings: []
          };
        }
      },
      sideEffectDispatcher: {
        name: "current-principal-gated-side-effects",
        dispatch: async () => {
          calls.push("pre-effect");
          throw new Error("revoked requester must be rejected before dispatch");
        }
      }
    });
    const projectId = "demo-manufacturing-ops";
    const created = await services.writeProposals!.create({
      question: "Create a part after approval",
      actionTypeId: action.id,
      operation: "create_part",
      projectId,
      requestedBy: "revoked-operator",
      parameters: { partNumber: "P-REVOKED", name: "Revoked", contextId: "Demo" }
    }, action);
    await services.writeProposals!.approve(created.proposal.proposalId, {
      attestation: "decide_as_current_principal"
    }, { projectId, actor: "reviewer-one" });
    await services.writeExecutions!.execute(created.proposal.proposalId, {
      approvalSecret: "test-secret",
      confirmRealWrite: true
    }, { projectId, actor: "revoked-operator" });

    const drained = await services.writeExecutions!.drainOutbox!(
      { limit: 10, force: true },
      { projectId, actor: "reviewer-one" },
      { resolvePrincipal: async () => null }
    );

    assert.deepEqual(calls, []);
    assert.equal(drained.outbox[0]?.status, "failed");
    assert.match(drained.outbox[0]?.blockedReason ?? "", /disabled, deleted, or unavailable/);
    assert.deepEqual(drained.outbox[0]?.sideEffectExecutions ?? [], []);
  });

  it("blocks object changes when the writeback webhook fails", async () => {
    const action: ActionTypeDefinition = {
      ...windchillActionTypes()[0]!,
      effects: [{
        id: "source-system-writeback",
        kind: "webhook",
        target: "source-system",
        description: "Update the source system first",
        webhook: {
          webhookId: "source-system",
          mode: "writeback",
          inputMappings: []
        }
      }]
    };
    let objectWrites = 0;
    const services = createPlatformWriteProposalServices({
      actionTypes: () => [action],
      realWriteEnabled: () => true,
      executor: {
        name: "test-object-store-v2",
        dryRun: async (proposal) => testExecutorDryRun(proposal, true),
        execute: async (outbox) => {
          objectWrites += 1;
          return {
            ok: true,
            executed: true,
            executedAt: "2026-06-05T00:01:00.000Z",
            executorName: "test-object-store-v2",
            operation: outbox.operation,
            mutationSubmitted: true,
            retryable: false,
            blockers: [],
            warnings: []
          };
        }
      },
      sideEffectDispatcher: {
        name: "test-action-side-effects",
        dispatch: async () => ({
          ok: false,
          completedAt: "2026-06-05T00:00:30.000Z",
          dispatcherName: "test-action-side-effects",
          retryable: false,
          blockers: ["source system rejected the request"],
          warnings: []
        })
      }
    });
    const created = await services.writeProposals!.create({
      question: "Create a part after source writeback",
      actionTypeId: action.id,
      operation: "create_part",
      projectId: "demo-manufacturing-ops",
      requestedBy: "operator-one",
      parameters: {
        partNumber: "WCAI-WRITEBACK-FAIL",
        name: "Blocked part",
        contextId: "Demo Product"
      }
    }, action);
    await services.writeProposals!.approve(created.proposal.proposalId, {
      attestation: "decide_as_current_principal"
    }, { projectId: "demo-manufacturing-ops", actor: "reviewer-one" });
    await services.writeExecutions!.execute(created.proposal.proposalId, {
      approvalSecret: "test-secret",
      confirmRealWrite: true
    }, { projectId: "demo-manufacturing-ops", actor: "operator-one" });

    const drained = await services.writeExecutions!.drainOutbox!({ limit: 10, force: true }, {
      projectId: "demo-manufacturing-ops",
      actor: "operator-one"
    });
    assert.equal(objectWrites, 0);
    assert.equal(drained.outbox[0]?.status, "failed");
    assert.equal(drained.outbox[0]?.executorExecution?.mutationSubmitted, false);
    assert.equal(drained.outbox[0]?.sideEffectExecutions?.[0]?.failureVisibleToUser, true);
    assert.equal(
      (await services.writeProposals!.get(created.proposal.proposalId, { projectId: "demo-manufacturing-ops" })).status,
      "failed"
    );
  });

  it("does not repeat a successful writeback while retrying the object write", async () => {
    const action: ActionTypeDefinition = {
      ...windchillActionTypes()[0]!,
      effects: [{
        id: "source-writeback",
        kind: "webhook",
        target: "source-writeback",
        description: "Write source first",
        webhook: {
          webhookId: "source-writeback",
          mode: "writeback",
          inputMappings: []
        }
      }]
    };
    let writebacks = 0;
    let objectAttempts = 0;
    const services = createPlatformWriteProposalServices({
      actionTypes: () => [action],
      realWriteEnabled: () => true,
      executor: {
        name: "test-object-store-v2",
        dryRun: async (proposal) => testExecutorDryRun(proposal, true),
        execute: async (outbox) => {
          objectAttempts += 1;
          return {
            ok: objectAttempts > 1,
            executed: objectAttempts > 1,
            executedAt: `2026-06-05T00:0${objectAttempts}:00.000Z`,
            executorName: "test-object-store-v2",
            operation: outbox.operation,
            mutationSubmitted: objectAttempts > 1,
            retryable: objectAttempts === 1,
            blockers: objectAttempts === 1 ? ["temporary object store failure"] : [],
            warnings: []
          };
        }
      },
      sideEffectDispatcher: {
        name: "test-action-side-effects",
        dispatch: async () => {
          writebacks += 1;
          return {
            ok: true,
            completedAt: "2026-06-05T00:00:30.000Z",
            dispatcherName: "test-action-side-effects",
            retryable: false,
            blockers: [],
            warnings: [],
            outputPreview: {
              operationId: "operation-source-writeback",
              status: "completed",
              detail: "Source writeback completed",
              webhookDispatch: {
                dryRun: false,
                statusCode: 200,
                responseBody: { externalId: "source-42" }
              }
            }
          };
        }
      }
    });
    const created = await services.writeProposals!.create({
      question: "Retry object write without repeating source writeback",
      actionTypeId: action.id,
      operation: "create_part",
      projectId: "demo-manufacturing-ops",
      parameters: {
        partNumber: "WCAI-WRITEBACK-ONCE",
        name: "Writeback once",
        contextId: "Demo Product"
      }
    }, action);
    await services.writeProposals!.approve(created.proposal.proposalId, {
      attestation: "decide_as_current_principal"
    }, { projectId: "demo-manufacturing-ops", actor: "reviewer-one" });
    await services.writeExecutions!.execute(created.proposal.proposalId, {
      approvalSecret: "test-secret",
      confirmRealWrite: true
    }, { projectId: "demo-manufacturing-ops", actor: "operator-one" });

    const first = await services.writeExecutions!.drainOutbox!({ limit: 10, force: true }, {
      projectId: "demo-manufacturing-ops"
    });
    assert.equal(first.outbox[0]?.status, "ready_for_retry");
    const second = await services.writeExecutions!.drainOutbox!({ limit: 10, force: true }, {
      projectId: "demo-manufacturing-ops"
    });
    assert.equal(second.outbox[0]?.status, "executed");
    assert.equal(writebacks, 1);
    assert.equal(objectAttempts, 2);
  });

  it("preserves failed pre-write side-effect evidence after a successful retry", async () => {
    const action: ActionTypeDefinition = {
      ...windchillActionTypes()[0]!,
      effects: [{
        id: "retrying-writeback",
        kind: "webhook",
        target: "source-system",
        description: "Retry source writeback before the object write",
        webhook: {
          webhookId: "retrying-writeback",
          mode: "writeback",
          inputMappings: []
        }
      }]
    };
    let sideEffectAttempts = 0;
    const services = createPlatformWriteProposalServices({
      actionTypes: () => [action],
      realWriteEnabled: () => true,
      executor: {
        name: "test-object-store-v2",
        dryRun: async (proposal) => testExecutorDryRun(proposal, true),
        execute: async (outbox) => ({
          ok: true,
          executed: true,
          executedAt: "2026-06-05T00:02:00.000Z",
          executorName: "test-object-store-v2",
          operation: outbox.operation,
          mutationSubmitted: true,
          retryable: false,
          blockers: [],
          warnings: []
        })
      },
      sideEffectDispatcher: {
        name: "test-action-side-effects",
        dispatch: async () => {
          sideEffectAttempts += 1;
          return {
            ok: sideEffectAttempts > 1,
            completedAt: `2026-06-05T00:0${sideEffectAttempts}:00.000Z`,
            dispatcherName: "test-action-side-effects",
            retryable: sideEffectAttempts === 1,
            blockers: sideEffectAttempts === 1 ? ["temporary source failure"] : [],
            warnings: [],
            ...(sideEffectAttempts > 1 ? {
              outputPreview: {
                operationId: "operation-retrying-writeback",
                status: "completed",
                detail: "Source writeback completed",
                webhookDispatch: {
                  dryRun: false,
                  statusCode: 200,
                  responseBody: { externalId: "source-retried" }
                }
              }
            } : {})
          };
        }
      }
    });
    const created = await services.writeProposals!.create({
      question: "Create a part after retrying source writeback",
      actionTypeId: action.id,
      operation: "create_part",
      projectId: "demo-manufacturing-ops",
      requestedBy: "operator-one",
      parameters: {
        partNumber: "WCAI-WRITEBACK-RETRY",
        name: "Retried writeback",
        contextId: "Demo Product"
      }
    }, action);
    await services.writeProposals!.approve(created.proposal.proposalId, {
      attestation: "decide_as_current_principal"
    }, { projectId: "demo-manufacturing-ops", actor: "reviewer-one" });
    await services.writeExecutions!.execute(created.proposal.proposalId, {
      approvalSecret: "test-secret",
      confirmRealWrite: true
    }, { projectId: "demo-manufacturing-ops", actor: "operator-one" });

    const first = await services.writeExecutions!.drainOutbox!({ limit: 10, force: true }, {
      projectId: "demo-manufacturing-ops"
    });
    assert.equal(first.outbox[0]?.status, "ready_for_retry");
    const second = await services.writeExecutions!.drainOutbox!({ limit: 10, force: true }, {
      projectId: "demo-manufacturing-ops"
    });

    assert.equal(second.outbox[0]?.status, "executed");
    assert.deepEqual(second.outbox[0]?.sideEffectExecutions?.map((execution) => ({
      attempt: execution.attempt,
      status: execution.status
    })), [{ attempt: 1, status: "failed" }, { attempt: 2, status: "succeeded" }]);
  });

  it("rejects Action definitions with more than one writeback webhook", async () => {
    const action: ActionTypeDefinition = {
      ...windchillActionTypes()[0]!,
      effects: ["first", "second"].map((id) => ({
        id,
        kind: "webhook" as const,
        target: id,
        description: id,
        webhook: {
          webhookId: id,
          mode: "writeback" as const,
          inputMappings: []
        }
      }))
    };
    const services = createPlatformWriteProposalServices({
      actionTypes: () => [action],
      realWriteEnabled: () => true,
      executor: createWindchillGovernedWriteExecutor({ realWriteEnabled: () => true })
    });
    const created = await services.writeProposals!.create({
      question: "Invalid multiple writeback action",
      actionTypeId: action.id,
      operation: "create_part",
      projectId: "demo-manufacturing-ops",
      parameters: {
        partNumber: "WCAI-TWO-WRITEBACKS",
        name: "Invalid part",
        contextId: "Demo Product"
      }
    }, action);
    await services.writeProposals!.approve(created.proposal.proposalId, {
      attestation: "decide_as_current_principal"
    }, { projectId: "demo-manufacturing-ops", actor: "reviewer-one" });
    await assert.rejects(
      services.writeExecutions!.execute(created.proposal.proposalId, {
        approvalSecret: "test-secret",
        confirmRealWrite: true
      }, { projectId: "demo-manufacturing-ops", actor: "operator-one" }),
      /only one writeback webhook/
    );
  });

  it("reverts only the submitter's latest executed edit through an explicit version-aware executor", async () => {
    const revertibleAction: ActionTypeDefinition = {
      ...windchillActionTypes()[0]!,
      revertButtonAfterSubmission: true
    };
    let revertCalls = 0;
    const executor: PlatformGovernedWriteExecutor = {
      name: "test-windchill-executor",
      dryRun: async (proposal) => ({
        ok: true,
        checkedAt: "2026-06-05T00:00:00.000Z",
        executorName: "test-windchill-executor",
        operation: proposal.operation,
        blockers: [],
        warnings: [],
        realWriteEnabled: true,
        mutationSubmitted: false
      }),
      execute: async (outbox) => ({
        ok: true,
        executed: true,
        executedAt: "2026-06-05T00:01:00.000Z",
        executorName: "test-windchill-executor",
        operation: outbox.operation,
        mutationSubmitted: true,
        retryable: false,
        blockers: [],
        warnings: [],
        responsePreview: { objectId: "OR:wt.part.WTPart:revertible", version: "2" }
      }),
      revert: async (outbox, options) => {
        revertCalls += 1;
        assert.equal(options.actor, "operator-one");
        return {
          ok: true,
          reverted: true,
          revertedAt: "2026-06-05T00:02:00.000Z",
          executorName: "test-windchill-executor",
          operation: outbox.operation,
          blockers: [],
          warnings: [],
          versionCheck: {
            supported: true,
            latestEditVerified: true,
            expectedVersion: "2",
            currentVersion: "2",
            evidence: ["object-version:2", `outbox:${outbox.outboxId}`]
          },
          sideEffectsReverted: false,
          responsePreview: { objectId: "OR:wt.part.WTPart:revertible", version: "1" }
        };
      }
    };
    const services = createPlatformWriteProposalServices({
      actionTypes: () => [revertibleAction],
      realWriteEnabled: () => true,
      executor
    });
    const created = await services.writeProposals!.create({
      question: "Create and immediately revert a part",
      actionTypeId: revertibleAction.id,
      operation: "create_part",
      projectId: "demo-manufacturing-ops",
      requestedBy: "operator-one",
      parameters: {
        partNumber: "WCAI-REVERT-1",
        name: "Revertible part",
        contextId: "Demo Product"
      }
    }, revertibleAction);
    await services.writeProposals!.approve(created.proposal.proposalId, {
      attestation: "decide_as_current_principal"
    }, { projectId: "demo-manufacturing-ops", actor: "reviewer-one" });
    const execution = await services.writeExecutions!.execute(created.proposal.proposalId, {
      approvalSecret: "test-secret",
      confirmRealWrite: true
    }, { projectId: "demo-manufacturing-ops", actor: "operator-one" });
    const outboxId = execution.result?.outbox?.outboxId;
    assert.ok(outboxId);
    assert.equal(execution.result?.outbox?.revertPolicy?.enabledAtSubmission, true);
    assert.equal(execution.result?.outbox?.revertPolicy?.executorSupportedAtExecution, true);

    await services.writeExecutions!.drainOutbox!({ limit: 10, force: true }, {
      projectId: "demo-manufacturing-ops",
      actor: "operator-one"
    });
    await assert.rejects(
      services.writeExecutions!.revertOutbox!(outboxId, {
        attestation: "revert_as_current_principal"
      }, { projectId: "demo-manufacturing-ops", actor: "another-operator" }),
      /only the verified principal who applied the Action/
    );

    const reverted = await services.writeExecutions!.revertOutbox!(outboxId, {
      attestation: "revert_as_current_principal",
      reason: "Submitted by mistake"
    }, { projectId: "demo-manufacturing-ops", actor: "operator-one" });
    assert.equal(reverted.outbox.status, "reverted");
    assert.equal(reverted.proposal.status, "reverted");
    assert.equal(reverted.result.versionCheck.latestEditVerified, true);
    assert.equal(reverted.result.sideEffectsReverted, false);
    assert.equal(revertCalls, 1);

    const idempotent = await services.writeExecutions!.revertOutbox!(outboxId, {
      attestation: "revert_as_current_principal"
    }, { projectId: "demo-manufacturing-ops", actor: "operator-one" });
    assert.equal(idempotent.outbox.status, "reverted");
    assert.equal(revertCalls, 1);
  });

  it("fails closed when an executor cannot prove the Action is the latest object edit", async () => {
    const revertibleAction: ActionTypeDefinition = {
      ...windchillActionTypes()[0]!,
      revertButtonAfterSubmission: true
    };
    const executor: PlatformGovernedWriteExecutor = {
      name: "test-windchill-executor",
      dryRun: async (proposal) => ({
        ok: true,
        checkedAt: "2026-06-05T00:00:00.000Z",
        executorName: "test-windchill-executor",
        operation: proposal.operation,
        blockers: [],
        warnings: [],
        realWriteEnabled: true,
        mutationSubmitted: false
      }),
      execute: async (outbox) => ({
        ok: true,
        executed: true,
        executedAt: "2026-06-05T00:01:00.000Z",
        executorName: "test-windchill-executor",
        operation: outbox.operation,
        mutationSubmitted: true,
        retryable: false,
        blockers: [],
        warnings: []
      }),
      revert: async (outbox) => ({
        ok: false,
        reverted: false,
        revertedAt: "2026-06-05T00:02:00.000Z",
        executorName: "test-windchill-executor",
        operation: outbox.operation,
        blockers: ["object version changed after Action execution"],
        warnings: [],
        versionCheck: {
          supported: true,
          latestEditVerified: false,
          expectedVersion: "2",
          currentVersion: "3",
          evidence: ["object-version:3"]
        },
        sideEffectsReverted: false
      })
    };
    const services = createPlatformWriteProposalServices({
      actionTypes: () => [revertibleAction],
      realWriteEnabled: () => true,
      executor
    });
    const created = await services.writeProposals!.create({
      question: "Create a part that later changes",
      actionTypeId: revertibleAction.id,
      operation: "create_part",
      projectId: "demo-manufacturing-ops",
      requestedBy: "operator-one",
      parameters: {
        partNumber: "WCAI-REVERT-STALE",
        name: "Stale part",
        contextId: "Demo Product"
      }
    }, revertibleAction);
    await services.writeProposals!.approve(created.proposal.proposalId, {
      attestation: "decide_as_current_principal"
    }, { projectId: "demo-manufacturing-ops", actor: "reviewer-one" });
    const execution = await services.writeExecutions!.execute(created.proposal.proposalId, {
      approvalSecret: "test-secret",
      confirmRealWrite: true
    }, { projectId: "demo-manufacturing-ops", actor: "operator-one" });
    const outboxId = execution.result?.outbox?.outboxId;
    assert.ok(outboxId);
    await services.writeExecutions!.drainOutbox!({ limit: 10, force: true }, {
      projectId: "demo-manufacturing-ops",
      actor: "operator-one"
    });

    await assert.rejects(
      services.writeExecutions!.revertOutbox!(outboxId, {
        attestation: "revert_as_current_principal"
      }, { projectId: "demo-manufacturing-ops", actor: "operator-one" }),
      /not proven to be the latest object edit/
    );
    assert.equal((await services.writeExecutions!.getOutbox!(outboxId, {
      projectId: "demo-manufacturing-ops"
    }))?.status, "executed");
    assert.equal((await services.writeProposals!.get(created.proposal.proposalId, {
      projectId: "demo-manufacturing-ops"
    })).status, "executed");
  });

  it("blocks in-place retry after a multi-record write partially completes", async () => {
    const outbox = writeOutboxRecord({
      status: "failed",
      organizationId: TEST_WRITE_TENANT.organizationId,
      spaceId: TEST_WRITE_TENANT.spaceId,
      executorExecution: {
        ok: false,
        executed: false,
        executedAt: "2026-06-05T00:01:00.000Z",
        executorName: "data-connection-ontology-edit-v1",
        operation: "update_document",
        mutationSubmitted: true,
        retryable: false,
        blockers: ["One record completed and one record was blocked."],
        warnings: ["Completed records must not be replayed."],
        responsePreview: {
          summary: { requested: 2, completed: 1, blocked: 1, dryRun: false },
          completedWrites: [{ recordId: "record-one" }],
          blockedWrites: [{ recordId: "record-two", blockers: ["revision conflict"] }]
        }
      }
    });

    await assert.rejects(
      retryExecutionOutbox(
        new Map([[actionWriteCacheKey(outbox.outboxId, outbox), outbox]]),
        {},
        outbox.outboxId,
        { reason: "Retry only the failed record", externalReviewConfirmed: true },
        { ...TEST_WRITE_TENANT, projectId: outbox.projectId }
      ),
      /cannot be retried in place; reconcile the immutable per-record results/
    );
  });

  it("allows a failed outbox to be manually retried after review", async () => {
    let shouldSucceed = false;
    const executor: PlatformGovernedWriteExecutor = {
      name: "test-windchill-executor",
      dryRun: async (proposal) => ({
        ok: true,
        checkedAt: "2026-06-05T00:00:00.000Z",
        executorName: "test-windchill-executor",
        operation: proposal.operation,
        method: "POST",
        endpoint: "/Windchill/servlet/odata/ProdMgmt/Parts",
        payloadPreview: { Number: proposal.parameters?.partNumber },
        blockers: [],
        warnings: [],
        realWriteEnabled: true,
        mutationSubmitted: false
      }),
      execute: async (outbox) => ({
        ok: shouldSucceed,
        executed: shouldSucceed,
        executedAt: "2026-06-05T00:01:00.000Z",
        executorName: "test-windchill-executor",
        operation: outbox.operation,
        mutationSubmitted: true,
        retryable: !shouldSucceed,
        blockers: shouldSucceed ? [] : ["Windchill returned HTTP 409 Conflict."],
        warnings: [],
        responsePreview: shouldSucceed ? { objectId: "OR:wt.part.WTPart:2" } : { status: 409 },
        mutationAudit: shouldSucceed ? undefined : {
          auditId: `audit-${outbox.outboxId}`,
          submittedAt: "2026-06-05T00:01:00.000Z",
          completedAt: "2026-06-05T00:01:00.000Z",
          outcome: "failed",
          method: "POST",
          endpoint: "/Windchill/servlet/odata/ProdMgmt/Parts",
          responseStatus: 409,
          failureKind: "windchill_validation_error",
          rollback: {
            required: true,
            status: "manual_review_required",
            reason: "Windchill returned a failed mutation response; verify partial side effects before retrying.",
            suggestedAction: "Inspect Windchill audit trail before retry.",
            evidence: [`outbox:${outbox.outboxId}`]
          },
          retryGuidance: ["Fix the proposal payload or target binding before retrying."],
          notes: ["External Windchill mutation request completed with a failure response."]
        }
      })
    };
    const services = createPlatformWriteProposalServices({
      actionTypes: windchillActionTypes,
      realWriteEnabled: () => true,
      executor
    });
    const created = await services.writeProposals!.create({
      question: "Create a Windchill part with a retryable operator path",
      operation: "create_part",
      projectId: "demo-manufacturing-ops",
      parameters: {
        partNumber: "WCAI-EXECUTOR-RETRY",
        name: "Executor retry part",
        contextId: "Demo Product",
        traceCode: "CHANGE-RETRY"
      }
    });
    await services.writeProposals!.approve(created.proposal.proposalId, {
      attestation: "decide_as_current_principal"
    }, { projectId: "demo-manufacturing-ops", actor: "reviewer-one" });
    await services.writeExecutions!.execute(created.proposal.proposalId, {
      approvalSecret: "test-secret",
      confirmRealWrite: true
    }, { projectId: "demo-manufacturing-ops" });

    const failedDrain = await services.writeExecutions!.drainOutbox?.({ limit: 10, force: true }, { projectId: "demo-manufacturing-ops" });
    const failed = failedDrain?.outbox[0];
    assert.equal(failed?.status, "failed");
    assert.equal(failed?.attempt, 2);
    assert.match(failed?.blockedReason ?? "", /409/);
    assert.ok(failed?.outboxId);

    const retryOutbox = services.writeExecutions!.retryOutbox!;
    await assert.rejects(
      retryOutbox(failed!.outboxId, { reason: "" }, { projectId: "demo-manufacturing-ops" }),
      /reason is required/
    );
    await assert.rejects(
      retryOutbox(
        failed!.outboxId,
        { reason: "Operator confirmed Windchill has no partial side effect." },
        { projectId: "demo-manufacturing-ops" }
      ),
      /externalReviewConfirmed is required/
    );
    const retried = await retryOutbox(
      failed!.outboxId,
      {
        reason: "Operator confirmed Windchill has no partial side effect.",
        externalReviewConfirmed: true
      },
      { projectId: "demo-manufacturing-ops" }
    );
    assert.equal(retried?.outbox.status, "ready_for_retry");
    assert.equal(retried?.outbox.attempt, 2);
    assert.equal(retried?.outbox.maxAttempts, 3);
    assert.match(retried?.outbox.blockedReason ?? "", /Manual retry requested/);
    assert.ok(retried?.outbox.nextRetryAt);

    shouldSucceed = true;
    const successDrain = await services.writeExecutions!.drainOutbox?.({ limit: 10, force: true }, { projectId: "demo-manufacturing-ops" });
    assert.equal(successDrain?.outbox[0]?.status, "executed");
    assert.deepEqual(successDrain?.outbox[0]?.executorExecution?.responsePreview, { objectId: "OR:wt.part.WTPart:2" });
  });

  it("reruns Windchill live preflight after a manual outbox retry", async () => {
    const observedVersions = ["A.2", "A.3"];
    let preflightCalls = 0;
    let submitCalls = 0;
    const services = createPlatformWriteProposalServices({
      actionTypes: windchillActionTypes,
      realWriteEnabled: () => true,
      executor: createWindchillGovernedWriteExecutor({
        realWriteEnabled: () => true,
        preflightChecker: {
          check: async (plan) => {
            const currentVersion = observedVersions[Math.min(preflightCalls, observedVersions.length - 1)];
            preflightCalls += 1;
            return {
              ...plan,
              ok: false,
              checkedAt: `2026-06-05T00:0${preflightCalls}:00.000Z`,
              blockers: [`Windchill version conflict: expected A.1, current ${currentVersion}.`],
              warnings: [],
              objectId: "OR:wt.doc.WTDocument:100956",
              currentVersion,
              currentState: "In Work",
              responsePreview: { value: [{ ID: "OR:wt.doc.WTDocument:100956", Number: "0000000085", Version: currentVersion }] }
            };
          }
        },
        submitter: {
          submit: async () => {
            submitCalls += 1;
            return { ok: true, retryable: false };
          }
        }
      })
    });
    const created = await services.writeProposals!.create({
      question: "Update a Windchill document with stale version evidence",
      operation: "update_document",
      projectId: "demo-manufacturing-ops",
      target: "WindchillDocument 0000000085",
      parameters: {
        documentNumber: "0000000085",
        expectedVersion: "A.1",
        expectedState: "In Work",
        propertyName: "Description",
        value: "fresh preflight retry smoke",
        traceCode: "CHANGE-FRESH-PREFLIGHT"
      }
    });
    await services.writeProposals!.approve(created.proposal.proposalId, {
      attestation: "decide_as_current_principal"
    }, { projectId: "demo-manufacturing-ops", actor: "reviewer-one" });
    await services.writeExecutions!.execute(created.proposal.proposalId, {
      approvalSecret: "test-secret",
      confirmRealWrite: true
    }, { projectId: "demo-manufacturing-ops" });

    const firstDrain = await services.writeExecutions!.drainOutbox?.({ limit: 10, force: true }, { projectId: "demo-manufacturing-ops" });
    const firstFailed = firstDrain?.outbox[0];
    assert.equal(firstFailed?.status, "failed");
    assert.equal(firstFailed?.executorExecution?.preflight?.currentVersion, "A.2");
    assert.equal(firstFailed?.executorExecution?.mutationSubmitted, false);
    assert.equal(firstFailed?.executorExecution?.mutationAudit?.failureKind, "windchill_version_conflict");

    const retry = await services.writeExecutions!.retryOutbox?.(
      firstFailed!.outboxId,
      { reason: "Operator refreshed the Windchill document before retry." },
      { projectId: "demo-manufacturing-ops" }
    );
    assert.equal(retry?.outbox.status, "ready_for_retry");

    const secondDrain = await services.writeExecutions!.drainOutbox?.({ limit: 10, force: true }, { projectId: "demo-manufacturing-ops" });
    const secondFailed = secondDrain?.outbox[0];
    assert.equal(secondFailed?.status, "failed");
    assert.equal(secondFailed?.executorExecution?.preflight?.currentVersion, "A.3");
    assert.equal(secondFailed?.executorExecution?.mutationSubmitted, false);
    assert.equal(secondFailed?.executorExecution?.mutationAudit?.failureKind, "windchill_version_conflict");
    assert.equal(preflightCalls, 2);
    assert.equal(submitCalls, 0);
  });

  it("persists proposal records and transitions through platform persistence", async () => {
    const persistence = createMemoryPlatformPersistence();
    const first = createPlatformWriteProposalServices({
      actionTypes: windchillActionTypes,
      persistence: persistence.writeProposals,
      kernelPersistence: persistence,
      namespace: "test-runtime"
    });

    const created = await first.writeProposals!.create({
      question: "Create a persistent Windchill part proposal",
      operation: "create_part",
      projectId: "demo-manufacturing-ops",
      organizationId: "org-a",
      spaceId: "space-a",
      parameters: {
        partNumber: "WCAI-PERSIST-001",
        name: "Persistent proposal part",
        contextId: "Demo Product"
      }
    });
    await first.writeProposals!.approve(
      created.proposal.proposalId,
      { attestation: "decide_as_current_principal" },
      { projectId: "demo-manufacturing-ops", organizationId: "org-a", spaceId: "space-a", actor: "reviewer-one" }
    );

    const second = createPlatformWriteProposalServices({
      actionTypes: windchillActionTypes,
      persistence: persistence.writeProposals,
      kernelPersistence: persistence,
      namespace: "test-runtime"
    });
    const listed = await second.writeProposals!.list(10, {
      projectId: "demo-manufacturing-ops",
      organizationId: "org-a",
      spaceId: "space-a"
    });
    assert.equal(listed.length, 1);
    assert.equal(listed[0]?.proposalId, created.proposal.proposalId);
    assert.equal(listed[0]?.status, "approved");

    const hidden = await second.writeProposals!.list(10, {
      projectId: "demo-manufacturing-ops",
      organizationId: "org-b",
      spaceId: "space-a"
    });
    assert.equal(hidden.length, 0);

    const stored = await persistence.writeProposals?.getWriteProposal(
      "test-runtime",
      created.proposal.proposalId,
      { organizationId: "org-a", spaceId: "space-a" }
    );
    assert.equal(stored?.status, "approved");

    const execution = await second.writeExecutions!.execute(
      created.proposal.proposalId,
      { approvalSecret: "test-secret", confirmRealWrite: true },
      { projectId: "demo-manufacturing-ops", organizationId: "org-a", spaceId: "space-a" }
    );
    assert.equal(execution.result?.outbox?.status, "waiting_executor");
    const outboxId = execution.result?.outbox?.outboxId;
    assert.ok(outboxId);
    const outbox = (await persistence.writeProposals?.listWriteExecutionOutbox(
      "test-runtime",
      10,
      { organizationId: "org-a", spaceId: "space-a" }
    ))?.find((record) => record.outboxId === outboxId);
    assert.equal(outbox?.proposalId, created.proposal.proposalId);
    assert.equal(outbox?.status, "waiting_executor");
    assert.ok(outbox?.nextRetryAt);

    const listedOutbox = await second.writeExecutions!.listOutbox?.(10, {
      projectId: "demo-manufacturing-ops",
      organizationId: "org-a",
      spaceId: "space-a"
    });
    assert.equal(listedOutbox?.[0]?.outboxId, outboxId);
    const drained = await second.writeExecutions!.drainOutbox?.({
      limit: 1,
      force: true
    }, {
      projectId: "demo-manufacturing-ops",
      organizationId: "org-a",
      spaceId: "space-a"
    });
    assert.equal(drained?.summary.processed, 1);
    assert.equal(drained?.outbox[0]?.status, "ready_for_retry");
    const updatedOutbox = (await persistence.writeProposals?.listWriteExecutionOutbox(
      "test-runtime",
      10,
      { organizationId: "org-a", spaceId: "space-a" }
    ))?.find((record) => record.outboxId === outboxId);
    assert.equal(updatedOutbox?.status, "ready_for_retry");
    assert.equal(updatedOutbox?.attempt, 2);

    const ledger = await listPlatformDatasetKernelProjectionTestEntries(persistence, {
      namespace: "test-runtime",
      organizationId: "org-a",
      spaceId: "space-a"
    });
    const actionWriteEntries = ledger.filter((entry) => entry.payload.provider === "action_write_proposal");
    assert.equal(actionWriteEntries.length, 4);
    assert.deepEqual(new Set(actionWriteEntries.map((entry) => entry.payload.dataset.resourceType)), new Set(["action-write-proposals"]));
    assert.deepEqual(
      actionWriteEntries.map((entry) => entry.payload.transaction.operation),
      ["append", "update", "append", "update"]
    );
  });

  it("serializes concurrent outcome appends across service instances without losing observations", async () => {
    const persistence = createMemoryPlatformPersistence();
    const createServices = () => createPlatformWriteProposalServices({
      actionTypes: windchillActionTypes,
      persistence: persistence.writeProposals,
      kernelPersistence: persistence,
      namespace: "outcome-concurrency-test"
    });
    const first = createServices();
    const created = await first.writeProposals!.create({
      projectId: "demo-manufacturing-ops",
      requestedBy: "operator-one",
      question: "Observe concurrent actuals",
      actionTypeId: "create_part",
      parameters: { partNumber: "P-2", name: "Port call", contextId: "ctx" },
      simulationEvidence: {
        candidateRunId: "run-candidate",
        eventIds: [],
        metricIds: [],
        profileBinding: { profileId: "maritime.port_call_decision/v1", profileVersion: "1", inputSchemaVersion: "1", executionMode: "inline", rulePack: { id: "maritime", version: "1" }, parametersHash: "sha256:parameters" }
      }
    });
    await first.writeProposals!.approve(created.proposal.proposalId, { attestation: "decide_as_current_principal" }, {
      projectId: "demo-manufacturing-ops",
      actor: "approver-two"
    });
    await first.writeProposals!.shadowExecute!(created.proposal.proposalId, {}, {
      projectId: "demo-manufacturing-ops",
      actor: "operator-one"
    });
    const second = createServices();
    const observation = (suffix: string) => ({
      observedAt: "2026-07-21T12:00:00.000Z",
      measurementBasis: `Authoritative basis ${suffix}`,
      source: {
        kind: "ontology_object_version" as const,
        sourceId: `port-call:${suffix}`,
        sourceVersion: `version-${suffix}`,
        evidenceDigest: `sha256:${suffix.repeat(64).slice(0, 64)}`,
        verification: "signer_attested" as const
      },
      metrics: [{ metricId: `metric-${suffix}`, semantics: `Observed metric ${suffix}`, value: 1 }]
    });
    await Promise.all([
      first.writeProposals!.observeOutcome!(created.proposal.proposalId, observation("a"), { projectId: "demo-manufacturing-ops", actor: "signer-a" }),
      second.writeProposals!.observeOutcome!(created.proposal.proposalId, observation("b"), { projectId: "demo-manufacturing-ops", actor: "signer-b" })
    ]);
    const current = await second.writeProposals!.get(created.proposal.proposalId, { projectId: "demo-manufacturing-ops" });
    assert.deepEqual(current.outcomeObservations?.map((item) => item.source.sourceId).sort(), ["port-call:a", "port-call:b"]);
  });

  it("reads current proposal state after another service instance updates it", async () => {
    const persistence = createMemoryPlatformPersistence();
    const options = {
      actionTypes: windchillActionTypes,
      persistence: persistence.writeProposals,
      kernelPersistence: persistence,
      namespace: "cross-instance-write-proposal-test"
    };
    const first = createPlatformWriteProposalServices(options);
    const second = createPlatformWriteProposalServices(options);
    const filters = {
      projectId: "demo-manufacturing-ops",
      organizationId: "org-a",
      spaceId: "space-a"
    };
    const created = await first.writeProposals!.create({
      question: "Create a cross-instance Windchill part proposal",
      operation: "create_part",
      ...filters,
      parameters: {
        partNumber: "WCAI-CROSS-INSTANCE-001",
        name: "Cross-instance proposal part",
        contextId: "Demo Product"
      }
    });
    assert.equal((await first.writeProposals!.get(created.proposal.proposalId, filters)).status, "draft");

    await second.writeProposals!.approve(
      created.proposal.proposalId,
      { attestation: "decide_as_current_principal" },
      { ...filters, actor: "reviewer-one" }
    );

    assert.equal((await first.writeProposals!.get(created.proposal.proposalId, filters)).status, "approved");
  });

  it("serializes competing approve and reject decisions across service instances", async () => {
    const persistence = createMemoryPlatformPersistence();
    const options = {
      actionTypes: windchillActionTypes,
      persistence: persistence.writeProposals,
      kernelPersistence: persistence,
      namespace: "cross-instance-proposal-decision-test"
    };
    const first = createPlatformWriteProposalServices(options);
    const second = createPlatformWriteProposalServices(options);
    const filters = {
      projectId: "demo-manufacturing-ops",
      organizationId: "org-a",
      spaceId: "space-a"
    };
    const created = await first.writeProposals!.create({
      question: "Choose exactly one governed terminal decision",
      operation: "create_part",
      requestedBy: "operator-one",
      ...filters
    });

    const decisions = await Promise.allSettled([
      first.writeProposals!.approve(
        created.proposal.proposalId,
        { attestation: "decide_as_current_principal", comment: "approve once" },
        { ...filters, actor: "reviewer-approve" }
      ),
      second.writeProposals!.reject(
        created.proposal.proposalId,
        { attestation: "decide_as_current_principal", reason: "reject once" },
        { ...filters, actor: "reviewer-reject" }
      )
    ]);

    assert.equal(decisions.filter((decision) => decision.status === "fulfilled").length, 1);
    assert.equal(decisions.filter((decision) => decision.status === "rejected").length, 1);
    const rejectedDecision = decisions.find((decision) => decision.status === "rejected");
    assert.match(String(rejectedDecision && rejectedDecision.status === "rejected" ? rejectedDecision.reason : ""), /cannot be|immutable/i);

    const current = await first.writeProposals!.get(created.proposal.proposalId, filters);
    assert.ok(current.status === "approved" || current.status === "rejected");
    if (current.status === "approved") {
      const retry = await second.writeProposals!.approve(
        current.proposalId,
        { attestation: "decide_as_current_principal", comment: "approve once" },
        { ...filters, actor: "reviewer-approve" }
      );
      assert.equal(retry.audit.written, false);
      await assert.rejects(
        second.writeProposals!.reject(
          current.proposalId,
          { attestation: "decide_as_current_principal", reason: "reject once" },
          { ...filters, actor: "reviewer-reject" }
        ),
        /approved proposal cannot be rejected/i
      );
    } else {
      const retry = await first.writeProposals!.reject(
        current.proposalId,
        { attestation: "decide_as_current_principal", reason: "reject once" },
        { ...filters, actor: "reviewer-reject" }
      );
      assert.equal(retry.audit.written, false);
      await assert.rejects(
        first.writeProposals!.approve(
          current.proposalId,
          { attestation: "decide_as_current_principal", comment: "approve once" },
          { ...filters, actor: "reviewer-approve" }
        ),
        /rejected proposal cannot be approved/i
      );
    }
  });

  it("rolls back cached proposal state when persistence rejects a write", async () => {
    const memory = createMemoryPlatformPersistence();
    const stored = memory.writeProposals!;
    let failWrites = true;
    let attemptedProposal: WriteProposalRecord | undefined;
    const persistence: PlatformWriteProposalPersistence = {
      ...stored,
      upsertWriteProposal: async (namespace, proposal, event) => {
        attemptedProposal = proposal;
        if (failWrites) throw new Error("proposal persistence unavailable");
        await stored.upsertWriteProposal(namespace, proposal, event);
      }
    };
    const services = createPlatformWriteProposalServices({
      actionTypes: windchillActionTypes,
      persistence,
      namespace: "rollback-test"
    });
    const request = {
      question: "Create a guarded Windchill part proposal",
      operation: "create_part" as const,
      projectId: "demo-manufacturing-ops",
      parameters: { partNumber: "ROLLBACK-001", name: "Rollback part", contextId: "Demo Product" }
    };

    await assert.rejects(services.writeProposals!.create(request), /proposal persistence unavailable/);
    assert.ok(attemptedProposal);
    await assert.rejects(
      services.writeProposals!.get(attemptedProposal!.proposalId, { projectId: request.projectId }),
      /proposal not found/
    );

    failWrites = false;
    const created = await services.writeProposals!.create(request);
    failWrites = true;
    await assert.rejects(
      services.writeProposals!.approve(created.proposal.proposalId, { attestation: "decide_as_current_principal" }, { projectId: request.projectId, actor: "reviewer-one" }),
      /proposal persistence unavailable/
    );
    const afterFailedApproval = await services.writeProposals!.get(created.proposal.proposalId, { projectId: request.projectId });
    assert.equal(afterFailedApproval.status, "draft");
  });

  it("removes a cached execution outbox when persistence rejects its creation", async () => {
    const memory = createMemoryPlatformPersistence();
    const stored = memory.writeProposals!;
    let failOutboxWrites = false;
    let attemptedOutbox: WriteExecutionOutboxRecord | undefined;
    const persistence: PlatformWriteProposalPersistence = {
      ...stored,
      upsertWriteExecutionOutbox: async (namespace, outbox, event, expectedClaim) => {
        attemptedOutbox = outbox;
        if (failOutboxWrites) throw new Error("outbox persistence unavailable");
        await stored.upsertWriteExecutionOutbox(namespace, outbox, event, expectedClaim);
      }
    };
    const services = createPlatformWriteProposalServices({
      actionTypes: windchillActionTypes,
      persistence,
      namespace: "outbox-rollback-test"
    });
    const created = await services.writeProposals!.create({
      question: "Create a guarded Windchill part proposal",
      operation: "create_part",
      projectId: "demo-manufacturing-ops",
      parameters: { partNumber: "ROLLBACK-002", name: "Rollback outbox part", contextId: "Demo Product" }
    });
    await services.writeProposals!.approve(
      created.proposal.proposalId,
      { attestation: "decide_as_current_principal" },
      { projectId: "demo-manufacturing-ops", actor: "reviewer-one" }
    );

    failOutboxWrites = true;
    await assert.rejects(
      services.writeExecutions!.execute(
        created.proposal.proposalId,
        { approvalSecret: "test-secret", confirmRealWrite: true },
        { projectId: "demo-manufacturing-ops" }
      ),
      /outbox persistence unavailable/
    );
    assert.ok(attemptedOutbox);
    await assert.rejects(
      services.writeExecutions!.retryOutbox!(
        attemptedOutbox!.outboxId,
        { reason: "must not retry a ghost record" },
        { projectId: "demo-manufacturing-ops" }
      ),
      /was not found/
    );
  });

  it("renews every claimed outbox while earlier external writes are still running", async () => {
    const memory = createMemoryPlatformPersistence();
    const stored = memory.writeProposals!;
    const outboxes = [
      writeOutboxRecord({
        outboxId: "outbox-renew-first",
        status: "waiting_executor",
        realWriteEnabled: true,
        executorAttached: true
      }),
      writeOutboxRecord({
        outboxId: "outbox-renew-waiting",
        status: "waiting_executor",
        realWriteEnabled: true,
        executorAttached: true
      })
    ];
    const initialLeaseUntil = new Date(Date.now() + 1_000).toISOString();
    const renewals = new Map<string, number>();
    const terminalClaims = new Map<string, string>();
    const persistence: PlatformWriteProposalPersistence = {
      ...stored,
      getWriteProposal: async (_namespace, proposalId) => {
        const outbox = outboxes.find((candidate) => candidate.proposalId === proposalId);
        return outbox ? writeProposalForOutbox(outbox) : null;
      },
      claimWriteExecutionOutbox: async () => outboxes.map((outbox, index) => ({
        outbox,
        workerId: "write-worker-renew",
        leaseToken: `write-lease-${index}`,
        leaseUntil: initialLeaseUntil,
        fence: index + 1
      })),
      renewWriteExecutionOutboxClaim: async (_namespace, request) => {
        renewals.set(request.outboxId, (renewals.get(request.outboxId) ?? 0) + 1);
        return {
          workerId: request.workerId,
          leaseToken: request.leaseToken,
          leaseUntil: request.leaseUntil,
          fence: request.fence
        };
      },
      upsertWriteExecutionOutbox: async (namespace, outbox, event, expectedClaim) => {
        if (expectedClaim) terminalClaims.set(outbox.outboxId, expectedClaim.leaseUntil);
        await stored.upsertWriteExecutionOutbox(namespace, outbox, event, expectedClaim);
      }
    };
    let releaseFirst!: () => void;
    let markFirstStarted!: () => void;
    const firstStarted = new Promise<void>((resolve) => { markFirstStarted = resolve; });
    const firstRelease = new Promise<void>((resolve) => { releaseFirst = resolve; });
    const executed: string[] = [];
    const executor: PlatformGovernedWriteExecutor = {
      name: "lease-renewal-executor",
      dryRun: async (proposal) => testExecutorDryRun(proposal, true),
      execute: async (outbox) => {
        executed.push(outbox.outboxId);
        if (outbox.outboxId === "outbox-renew-first") {
          markFirstStarted();
          await firstRelease;
        }
        return {
          ok: true,
          executed: true,
          executedAt: new Date().toISOString(),
          executorName: "lease-renewal-executor",
          operation: outbox.operation,
          mutationSubmitted: true,
          retryable: false,
          blockers: [],
          warnings: []
        };
      }
    };
    const services = createPlatformWriteProposalServices({
      persistence,
      executor,
      namespace: "write-lease-renewal-test",
      writeExecutionClaimLeaseMs: 1_000
    });

    const drain = services.writeExecutions!.drainOutbox!(
      { limit: 2, force: true },
      { organizationId: "org-a", spaceId: "space-a", projectId: "demo-manufacturing-ops" }
    );
    await firstStarted;
    await new Promise<void>((resolve) => setTimeout(resolve, 1_100));

    assert.ok((renewals.get("outbox-renew-first") ?? 0) >= 2);
    assert.ok((renewals.get("outbox-renew-waiting") ?? 0) >= 2);
    assert.deepEqual(executed, ["outbox-renew-first"]);

    releaseFirst();
    const result = await drain;
    assert.deepEqual(executed, ["outbox-renew-first", "outbox-renew-waiting"]);
    assert.equal(result.summary.executed, 2);
    assert.ok(Date.parse(terminalClaims.get("outbox-renew-first") ?? "") > Date.parse(initialLeaseUntil));
    assert.ok(Date.parse(terminalClaims.get("outbox-renew-waiting") ?? "") > Date.parse(initialLeaseUntil));
  });

  it("aborts an external write and skips its terminal update after claim renewal is rejected", async () => {
    const memory = createMemoryPlatformPersistence();
    const stored = memory.writeProposals!;
    const outbox = writeOutboxRecord({
      outboxId: "outbox-lost-lease",
      status: "waiting_executor",
      realWriteEnabled: true,
      executorAttached: true
    });
    let terminalWrites = 0;
    const persistence: PlatformWriteProposalPersistence = {
      ...stored,
      getWriteProposal: async (_namespace, proposalId) =>
        proposalId === outbox.proposalId ? writeProposalForOutbox(outbox) : null,
      claimWriteExecutionOutbox: async () => [{
        outbox,
        workerId: "write-worker-stale",
        leaseToken: "write-lease-stale",
        leaseUntil: new Date(Date.now() + 1_000).toISOString(),
        fence: 1
      }],
      renewWriteExecutionOutboxClaim: async () => null,
      upsertWriteExecutionOutbox: async (namespace, updated, event, expectedClaim) => {
        if (expectedClaim) terminalWrites += 1;
        await stored.upsertWriteExecutionOutbox(namespace, updated, event, expectedClaim);
      }
    };
    let markExecutionStarted!: () => void;
    const executionStarted = new Promise<void>((resolve) => { markExecutionStarted = resolve; });
    const executor: PlatformGovernedWriteExecutor = {
      name: "lost-lease-executor",
      dryRun: async (proposal) => testExecutorDryRun(proposal, true),
      execute: async (claimedOutbox, executionOptions) => {
        markExecutionStarted();
        const signal = executionOptions?.signal;
        await new Promise<void>((resolve, reject) => {
          if (signal?.aborted) {
            reject(signal.reason);
            return;
          }
          signal?.addEventListener("abort", () => reject(signal.reason), { once: true });
        });
        return {
          ok: true,
          executed: true,
          executedAt: new Date().toISOString(),
          executorName: "lost-lease-executor",
          operation: claimedOutbox.operation,
          mutationSubmitted: true,
          retryable: false,
          blockers: [],
          warnings: []
        };
      }
    };
    const services = createPlatformWriteProposalServices({
      persistence,
      executor,
      namespace: "write-lost-lease-test",
      writeExecutionClaimLeaseMs: 1_000
    });

    const drain = services.writeExecutions!.drainOutbox!(
      { limit: 1, force: true },
      { organizationId: "org-a", spaceId: "space-a", projectId: "demo-manufacturing-ops" }
    );
    await executionStarted;
    const result = await drain;

    assert.equal(result.summary.processed, 0);
    assert.equal(result.summary.skipped, 1);
    assert.equal(terminalWrites, 0);
  });

  it("drains persisted eligible outbox records beyond the latest visible page", async () => {
    const persistence = createMemoryPlatformPersistence();
    const namespace = "test-runtime";
    for (let index = 0; index < 60; index += 1) {
      const outbox = writeOutboxRecord({
        outboxId: `outbox-blocked-${index}`,
        proposalId: `proposal-blocked-${index}`,
        status: "blocked",
        createdAt: offsetIso("2026-06-20T12:00:00.000Z", index),
        updatedAt: offsetIso("2026-06-20T12:30:00.000Z", index)
      });
      await persistence.writeProposals!.upsertWriteExecutionOutbox(
        namespace,
        outbox,
        governedWriteAuditEvent("governed_write.execution_outbox.seeded", outbox.outboxId)
      );
    }
    const eligible = writeOutboxRecord({
      outboxId: "outbox-eligible-old",
      proposalId: "proposal-eligible-old",
      status: "ready_for_retry",
      createdAt: "2026-06-20T09:00:00.000Z",
      updatedAt: "2026-06-20T09:05:00.000Z",
      nextRetryAt: "2026-06-20T09:10:00.000Z"
    });
    await persistence.writeProposals!.upsertWriteExecutionOutbox(
      namespace,
      eligible,
      governedWriteAuditEvent("governed_write.execution_outbox.seeded", eligible.outboxId)
    );

    const services = createPlatformWriteProposalServices({
      persistence: persistence.writeProposals,
      namespace
    });
    const drained = await services.writeExecutions!.drainOutbox?.({
      limit: 1
    }, {
      projectId: "demo-manufacturing-ops",
      organizationId: "org-a",
      spaceId: "space-a"
    });

    assert.equal(drained?.summary.processed, 1);
    assert.equal(drained?.outbox[0]?.outboxId, eligible.outboxId);
    assert.equal(drained?.outbox[0]?.attempt, 2);
  });

  it("retries persisted failed outbox records by exact id beyond the latest visible page", async () => {
    const persistence = createMemoryPlatformPersistence();
    const namespace = "test-runtime";
    for (let index = 0; index < 210; index += 1) {
      const outbox = writeOutboxRecord({
        outboxId: `outbox-visible-${index}`,
        proposalId: `proposal-visible-${index}`,
        status: "blocked",
        createdAt: offsetIso("2026-06-21T12:00:00.000Z", index),
        updatedAt: offsetIso("2026-06-21T12:30:00.000Z", index)
      });
      await persistence.writeProposals!.upsertWriteExecutionOutbox(
        namespace,
        outbox,
        governedWriteAuditEvent("governed_write.execution_outbox.seeded", outbox.outboxId)
      );
    }
    const failed = writeOutboxRecord({
      outboxId: "outbox-failed-old",
      proposalId: "proposal-failed-old",
      status: "failed",
      createdAt: "2026-06-20T08:00:00.000Z",
      updatedAt: "2026-06-20T08:05:00.000Z"
    });
    await persistence.writeProposals!.upsertWriteExecutionOutbox(
      namespace,
      failed,
      governedWriteAuditEvent("governed_write.execution_outbox.seeded", failed.outboxId)
    );

    const services = createPlatformWriteProposalServices({
      persistence: persistence.writeProposals,
      namespace
    });
    const retried = await services.writeExecutions!.retryOutbox?.(
      failed.outboxId,
      { reason: "Manual review completed." },
      {
        projectId: "demo-manufacturing-ops",
        organizationId: "org-a",
        spaceId: "space-a"
      }
    );

    assert.equal(retried?.outbox.outboxId, failed.outboxId);
    assert.equal(retried?.outbox.status, "ready_for_retry");
    assert.equal(retried?.outbox.attempt, 1);
    assert.ok(retried?.outbox.nextRetryAt);
  });

  it("projects authoritative proposal active views across service instances", async () => {
    const persistence = createMemoryPlatformPersistence();
    const createServices = () => createPlatformWriteProposalServices({
      actionTypes: windchillActionTypes,
      kernelPersistence: persistence,
      namespace: "test-runtime"
    });
    const first = createServices();
    const second = createServices();

    const [firstProposal] = await Promise.all([
      first.writeProposals!.create({
        question: "Create first Windchill part",
        operation: "create_part",
        projectId: "demo-manufacturing-ops",
        requestedBy: "admin",
        parameters: { partNumber: "WCAI-SVC-101", name: "First proposal part", contextId: "Demo Product" }
      }),
      second.writeProposals!.create({
        question: "Create second Windchill part",
        operation: "create_part",
        projectId: "demo-manufacturing-ops",
        requestedBy: "admin",
        parameters: { partNumber: "WCAI-SVC-102", name: "Second proposal part", contextId: "Demo Product" }
      })
    ]);
    await first.writeProposals!.approve(
      firstProposal.proposal.proposalId,
      { attestation: "decide_as_current_principal", comment: "authoritative projection check" },
      { projectId: "demo-manufacturing-ops", actor: "reviewer-one" }
    );

    const ledger = await listPlatformDatasetKernelProjectionTestEntries(persistence, {
      namespace: "test-runtime",
      ...TEST_WRITE_TENANT
    });
    const actionWriteEntries = ledger.filter((entry) => entry.payload.provider === "action_write_proposal");

    assert.equal(actionWriteEntries.length, 3);
    assert.deepEqual(actionWriteEntries.map((entry) => entry.payload.activeView.rowCount), [1, 2, 2]);
    assert.deepEqual(actionWriteEntries.map((entry) => entry.payload.rowEventCount), [1, 1, 1]);
    assert.equal(actionWriteEntries.at(-1)?.payload.dataset.datasetId, "action-write-proposals:demo-manufacturing-ops");
  });

});
