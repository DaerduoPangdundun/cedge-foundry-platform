import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  platformAgentResumeRecoveryPolicy,
  platformAgentRunnerHandoffFollowUpPacket,
  platformAgentRunnerHandoffIntegrity,
  platformAgentRunnerHandoffResultPacket
} from "./agents.js";

describe("platform agent resume recovery policy", () => {
  it("classifies invalid compaction packets as critical inspection work", () => {
    assert.deepEqual(platformAgentResumeRecoveryPolicy({
      diagnosticPayloadPresent: true,
      cursorPresent: true,
      contextCompactionReadiness: {
        present: true,
        usable: false,
        modelRenderable: false,
        storeBacked: false,
        referenceOnly: false,
        reason: "missing_summary"
      }
    }), {
      safety: {
        status: "critical",
        reasons: ["compaction_unusable", "compaction_not_model_renderable", "compaction_missing_summary"]
      },
      recommendedAction: "inspect_payload"
    });
  });

  it("keeps reference-only compaction packets refreshable", () => {
    assert.deepEqual(platformAgentResumeRecoveryPolicy({
      diagnosticPayloadPresent: true,
      cursorPresent: true,
      contextCompactionReadiness: {
        present: true,
        usable: false,
        modelRenderable: false,
        storeBacked: true,
        referenceOnly: true,
        reason: "reference_only_store"
      }
    }), {
      safety: {
        status: "warning",
        reasons: [
          "compaction_unusable",
          "compaction_not_model_renderable",
          "compaction_reference_only",
          "compaction_reference_only_store"
        ]
      },
      recommendedAction: "refresh_snapshot"
    });
  });

  it("treats blocked DAG nodes as refreshable progress", () => {
    assert.deepEqual(platformAgentResumeRecoveryPolicy({
      diagnosticPayloadPresent: true,
      cursorPresent: true,
      blockedPlanNodeCount: 1
    }), {
      safety: {
        status: "warning",
        reasons: ["blocked_plan_nodes"]
      },
      recommendedAction: "refresh_progress"
    });
  });

  it("continues from the cursor when no recovery risk is present", () => {
    assert.deepEqual(platformAgentResumeRecoveryPolicy({
      diagnosticPayloadPresent: true,
      cursorPresent: true
    }), {
      safety: {
        status: "ok",
        reasons: []
      },
      recommendedAction: "continue_from_cursor"
    });
  });

  it("flags runner follow-up actions that contradict critical resume recovery", () => {
    const executionPacket = {
      schema: "agent-studio.progress-action-execution.v1",
      intent: {
        transport: "http_get",
        targetPath: "/api/agents/agent-1/jobs/job-1/progress?projectId=demo"
      },
      preflight: {
        ok: true,
        reasons: []
      }
    } as const;
    const auditPacket = {
      schema: "agent-studio.progress-action-runner-audit.v1",
      executionPacket,
      plan: {
        kind: "http_request" as const,
        method: "GET" as const,
        targetPath: "/api/agents/agent-1/jobs/job-1/progress?projectId=demo"
      },
      runnable: true
    } as const;
    const resultPacket = platformAgentRunnerHandoffResultPacket(auditPacket, {
      status: "completed",
      planKind: "http_request",
      statusCode: 200
    });
    const followUpPacket = platformAgentRunnerHandoffFollowUpPacket(resultPacket);

    assert.deepEqual(platformAgentRunnerHandoffIntegrity({
      updatedAt: "2026-06-16T00:00:00.000Z",
      source: "runner",
      executionPacket,
      auditPacket,
      resultPacket,
      followUpPacket
    }, {
      resumeRecovery: {
        safety: {
          status: "critical",
          reasons: ["compaction_missing_summary"]
        },
        recommendedAction: "inspect_payload"
      }
    }), {
      present: true,
      status: "invalid",
      source: "runner",
      packetSchemas: [
        "agent-studio.progress-action-execution.v1",
        "agent-studio.progress-action-runner-audit.v1",
        "agent-studio.progress-action-runner-result.v1",
        "agent-studio.progress-action-runner-follow-up.v1"
      ],
      errors: ["follow_up_resume_recovery_mismatch"]
    });
  });
});
