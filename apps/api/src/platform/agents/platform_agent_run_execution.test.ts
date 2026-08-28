import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type {
  PlatformAgentDraftRecord,
  PlatformAgentRunRequest,
  PlatformAgentValidationResult
} from "#shared/agents";
import type { AgentToolRuntimeResult } from "./platform_agent_runtime_types.js";
import { createPlatformAgentRunExecutor } from "./platform_agent_run_execution.js";

const generatedAt = "2026-07-31T00:00:00.000Z";
const projectBinding = {
  projectId: "project-1",
  resourceId: "agent-resource-1",
  resourceType: "runtime-agent" as const
};

const draft: PlatformAgentDraftRecord = {
  agentId: "agent-1",
  name: "Port readiness agent",
  description: "Test published agent",
  agentType: "standard",
  status: "published",
  ...projectBinding,
  projectBinding,
  locationPath: "/Foundry Platform/Agents",
  createdAt: generatedAt,
  updatedAt: generatedAt,
  createdBy: "tester",
  updatedBy: "tester",
  version: 1,
  model: "test-model",
  temperature: 0,
  instructions: "Update configured application variables only.",
  variables: [
    { variableId: "region", kind: "string", name: "Region", accessMode: "READ_WRITE" }
  ],
  toolNames: ["agent.update_application_variable"],
  objectSetIds: [],
  governance: {
    citationsRequired: true,
    approvalRequiredForWrites: true,
    feedbackEnabled: true
  }
};

const validation: PlatformAgentValidationResult = {
  ok: true,
  generatedAt,
  summary: {
    variables: 1,
    objectSetVariables: 0,
    savedObjectSets: 0,
    errors: 0,
    warnings: 0
  },
  issues: []
};

const runtimeResult: AgentToolRuntimeResult = {
  status: "completed",
  answer: "Updated the region.",
  used: false,
  dryRun: false,
  model: "test-model",
  toolCalls: [{
    name: "agent.update_application_variable",
    permission: "write",
    ok: true,
    resultSummary: "Prepared application variable update.",
    resultPreview: {
      patch: { variableId: "region", value: "Singapore" }
    }
  }],
  trace: []
};

describe("platform agent run execution parameter updates", () => {
  it("merges trusted situation-scope audit evidence before persisting the published run", async () => {
    let persistedAudit: unknown;
    const executor = createPlatformAgentRunExecutor({
      namespace: "test",
      storage: {},
      persistence: {} as never,
      options: { runtimeId: "test-runtime" },
      requireDraft: async () => draft,
      saveRun: async (run) => {
        persistedAudit = run.audit.situationScope;
        return run;
      },
      listConversationRunRecords: async () => [],
      nextAgentRunTimestamp: () => generatedAt,
      runtimeOptionsForDraft: async () => ({ runtimeId: "test-runtime" })
    });
    const situationScope = {
      schemaVersion: "platform.agent-situation-scope-audit/v1" as const,
      kind: "situation_scope" as const,
      scopeHash: "a".repeat(64),
      applicationId: "application-1",
      applicationVersion: 1,
      ontologyVersion: "ontology-1",
      projectId: projectBinding.projectId,
      actor: "tester",
      organizationId: "organization-1",
      spaceId: "space-1",
      membershipDigest: "b".repeat(64),
      membershipCount: 1,
      membershipsTruncated: false,
      memberships: [{ objectSetId: "set-1", membershipVersion: "membership-1" }],
      evidenceDigest: "c".repeat(64),
      projection: {
        objects: 1,
        edges: 0,
        propertiesIncluded: 2,
        propertiesOmitted: 0,
        propertyValuesTruncated: 0,
        serializedBytes: 512,
        truncated: false
      },
      coverage: {
        requestedAnchors: 1,
        acceptedAnchors: 1,
        rejectedAnchors: 0,
        objects: 1,
        edges: 0
      },
      tools: { mode: "all_disabled" as const, configured: 2, disabled: 2 },
      knowledgeSources: { mode: "ignored" as const },
      retrievalContexts: { mode: "replaced_empty" as const },
      variables: { mode: "ignored" as const }
    };
    const run = await executor.executePublishedAgentRunRecord(
      draft.agentId,
      {
        ...projectBinding,
        projectBinding,
        organizationId: "organization-1",
        spaceId: "space-1",
        actor: "tester",
        input: "Assess scope."
      },
      undefined,
      {
        resumeValidation: validation,
        executeRuntime: async () => runtimeResult,
        runtime: { auditEvidence: { situationScope } }
      }
    );

    assert.deepEqual(run.audit.situationScope, situationScope);
    assert.deepEqual(persistedAudit, situationScope);
  });

  it("returns configured application variable updates through the formal run contract", async () => {
    const executor = createPlatformAgentRunExecutor({
      namespace: "test",
      storage: {},
      persistence: undefined,
      options: { runtimeId: "test-runtime" },
      requireDraft: async () => draft,
      saveRun: async (run) => run,
      listConversationRunRecords: async () => [],
      nextAgentRunTimestamp: () => generatedAt,
      runtimeOptionsForDraft: async () => ({ runtimeId: "test-runtime" })
    });
    const request: PlatformAgentRunRequest = {
      ...projectBinding,
      projectBinding,
      organizationId: "organization-1",
      spaceId: "space-1",
      actor: "tester",
      input: "Set the region to Singapore."
    };

    const run = await executor.executePublishedAgentRunRecord(
      draft.agentId,
      request,
      undefined,
      {
        resumeValidation: validation,
        executeRuntime: async () => runtimeResult
      }
    );

    assert.deepEqual(run.parameterUpdates, {
      region: { type: "string", value: "Singapore" }
    });
  });

  it("accepts official parameterInputs before runtime execution", async () => {
    const executor = createPlatformAgentRunExecutor({
      namespace: "test",
      storage: {},
      persistence: undefined,
      options: { runtimeId: "test-runtime" },
      requireDraft: async () => draft,
      saveRun: async (run) => run,
      listConversationRunRecords: async () => [],
      nextAgentRunTimestamp: () => generatedAt,
      runtimeOptionsForDraft: async () => ({ runtimeId: "test-runtime" })
    });
    const run = await executor.executePublishedAgentRunRecord(
      draft.agentId,
      {
        ...projectBinding,
        projectBinding,
        organizationId: "organization-1",
        spaceId: "space-1",
        actor: "tester",
        input: "Set the region.",
        parameterInputs: {
          region: { type: "string", value: "Singapore" }
        }
      },
      undefined,
      {
        resumeValidation: validation,
        executeRuntime: async () => runtimeResult
      }
    );

    assert.equal(run.status, "completed");
  });
});
