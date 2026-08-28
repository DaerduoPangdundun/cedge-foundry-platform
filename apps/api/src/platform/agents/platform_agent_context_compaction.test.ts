import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type {
  PlatformAgentJobContextCompaction,
  PlatformAgentJobPlan,
  PlatformAgentJobProgress,
  PlatformAgentJobProgressEvent,
  PlatformAgentJobProgressStepStatus
} from "#shared/agents";
import {
  attachPlatformAgentContextCompactionHumanSummary,
  buildPlatformAgentContextCompactionHumanSummaryPrompt,
  compactPlatformAgentRunJobContext,
  createPlatformAgentContextCompactionHumanSummaryFromProviderText,
  consumePlatformAgentRunJobContext,
  createPlatformAgentPersistenceContextCompactionStore,
  evaluatePlatformAgentContextCompactionHumanSummaryQuality,
  generatePlatformAgentContextCompactionHumanSummary,
  isUsablePlatformAgentContextCompaction,
  platformAgentContextCompactionReadiness,
  renderPlatformAgentContextCompactionForModel,
  type PlatformAgentContextCompactionProgressAdapter
} from "./platform_agent_context_compaction.js";

function plan(updatedAt: string): PlatformAgentJobPlan {
  return {
    planId: "agent-run-plan:v1",
    version: 1,
    updatedAt,
    resumeHint: {
      nodeId: "agent-plan:model",
      retryable: true,
      reason: "lease expired",
      attempt: 1,
      maxAttempts: 2,
      updatedAt
    },
    nodes: [{
      nodeId: "agent-plan:validate",
      kind: "validation",
      status: "completed",
      label: "Validate"
    }, {
      nodeId: "agent-plan:model",
      kind: "model_turn",
      status: "failed",
      label: "Run model"
    }, {
      nodeId: "agent-plan:persist",
      kind: "persistence",
      status: "pending",
      label: "Persist"
    }],
    edges: []
  };
}

function progress(updatedAt: string): PlatformAgentJobProgress {
  return {
    stage: "running",
    message: "Run queued agent",
    updatedAt,
    totalSteps: 1,
    completedSteps: 0,
    failedSteps: 0,
    steps: [{
      stepId: "agent-run:runtime",
      kind: "agent_run_runtime",
      label: "Runtime",
      status: "running",
      index: 1,
      total: 1
    }],
    events: Array.from({ length: 5 }, (_, index) => ({
      eventId: `event-${index}`,
      createdAt: updatedAt,
      stage: "running",
      message: `event ${index}`,
      stepStatus: "running"
    })),
    plan: plan(updatedAt)
  };
}

function adapter(): PlatformAgentContextCompactionProgressAdapter {
  return {
    initialPlan: plan,
    updatePlanNode(progress, nodeId, status: PlatformAgentJobProgressStepStatus, message, updatedAt) {
      const existingPlan = progress.plan ?? plan(updatedAt);
      return {
        ...progress,
        updatedAt,
        plan: {
          ...existingPlan,
          updatedAt,
          nodes: existingPlan.nodes.map((node) => node.nodeId === nodeId
            ? {
                ...node,
                status,
                message,
                ...(status === "completed" ? { completedAt: updatedAt } : {})
              }
            : node)
        }
      };
    },
    appendProgressEvent(progress, event: Omit<PlatformAgentJobProgressEvent, "eventId">) {
      return {
        ...progress,
        events: [
          ...(progress.events ?? []),
          {
            ...event,
            eventId: `event-${progress.events?.length ?? 0}`
          }
        ]
      };
    },
    progressWithCounts(progress) {
      return {
        ...progress,
        completedSteps: progress.steps.filter((step) => step.status === "completed").length,
        failedSteps: progress.steps.filter((step) => step.status === "failed").length
      };
    }
  };
}

describe("platform agent context compaction", () => {
  it("creates a bounded deterministic resume packet from plan and progress events", () => {
    const compacted = compactPlatformAgentRunJobContext(
      progress("2026-06-15T00:00:00.000Z"),
      "lease expired",
      "2026-06-15T00:00:01.000Z",
      true,
      adapter(),
      {
        draftVersion: 3,
        modelToolCallCheckpoints: [{
          turn: 2,
          finishReason: "tool_calls",
          toolCalls: [{
            id: "tool-call-two",
            name: "agent_query_objects",
            arguments: { query: "open orders" }
          }]
        }]
      },
      { maxEvents: 2, maxEvidenceRefs: 3 }
    );

    assert.equal(compacted.contextCompaction?.status, "compacted");
    assert.equal(compacted.contextCompaction?.retainedEventCount, 2);
    assert.equal(compacted.contextCompaction?.summary?.resumeNodeId, "agent-plan:model");
    assert.equal(compacted.contextCompaction?.summary?.draftVersion, 3);
    assert.equal(compacted.contextCompaction?.summary?.modelToolCallCheckpoints?.[0]?.turn, 2);
    assert.equal(compacted.contextCompaction?.summary?.modelToolCallCheckpoints?.[0]?.toolCalls[0]?.id, "tool-call-two");
    assert.deepEqual(compacted.contextCompaction?.summary?.completedNodeIds, ["agent-plan:validate"]);
    assert.deepEqual(compacted.contextCompaction?.summary?.failedNodeIds, ["agent-plan:model"]);
    assert.equal(compacted.contextCompaction?.evidenceRefs?.length, 3);
    assert.equal(compacted.plan?.nodes.find((node) => node.nodeId === "agent-plan:context")?.status, undefined);
  });

  it("preserves large schema and checkpoint boundaries while bounding progress evidence", () => {
    const updatedAt = "2026-06-15T00:00:00.000Z";
    const highVolumeProgress: PlatformAgentJobProgress = {
      ...progress(updatedAt),
      message: "Run high-volume ontology repair agent",
      events: Array.from({ length: 80 }, (_, index) => ({
        eventId: `event-${index}`,
        createdAt: updatedAt,
        stage: "running",
        message: `high-volume event ${index}`,
        stepStatus: "running"
      })),
      plan: {
        ...plan(updatedAt),
        resumeHint: {
          nodeId: "agent-plan:model:turn:7",
          retryable: true,
          reason: "provider interrupted after schema and memory checkpoints",
          attempt: 1,
          maxAttempts: 3,
          updatedAt
        },
        nodes: [{
          nodeId: "agent-plan:validate",
          kind: "validation",
          status: "completed",
          label: "Validate"
        }, {
          nodeId: "agent-plan:schema",
          kind: "schema_context",
          status: "completed",
          label: "Collect ontology schema"
        }, {
          nodeId: "agent-plan:memory",
          kind: "memory_retrieval",
          status: "completed",
          label: "Retrieve frame evidence"
        }, {
          nodeId: "agent-plan:model:turn:7",
          kind: "model_turn",
          status: "failed",
          label: "Resume model turn"
        }, {
          nodeId: "agent-plan:persist",
          kind: "persistence",
          status: "pending",
          label: "Persist"
        }]
      }
    };
    const schemaContext = Array.from({ length: 18 }, (_, objectIndex) => ({
      objectTypeId: `ObjectType${objectIndex}`,
      fields: Array.from({ length: 24 }, (_, fieldIndex) => ({
        name: `field_${objectIndex}_${fieldIndex}`,
        type: fieldIndex % 3 === 0 ? "string" : fieldIndex % 3 === 1 ? "number" : "boolean",
        sample: fieldIndex
      }))
    }));

    const compacted = compactPlatformAgentRunJobContext(
      highVolumeProgress,
      "provider interrupted",
      "2026-06-15T00:00:01.000Z",
      true,
      adapter(),
      {
        draftVersion: 42,
        schemaContext,
        longTurnMemoryToolCalls: [{
          name: "agent.search_long_turn_memory",
          permission: "read",
          resultSummary: "Recovered 12 frame evidence groups.",
          resultPreview: {
            query: "frames 1-120 contour drift evidence"
          }
        }],
        modelToolCallCheckpoints: [{
          turn: 6,
          finishReason: "tool_calls",
          toolCalls: [{
            id: "tool-call-large-schema",
            name: "agent_query_objects",
            arguments: {
              objectTypeId: "ObjectType7",
              query: "open repair work"
            }
          }]
        }],
        readToolCheckpoints: [{
          toolName: "agent.query_objects",
          inputHash: "hash-open-repair-work",
          scope: {
            projectId: "project-one",
            resourceId: "runtime-agent-one",
            resourceType: "runtime-agent"
          },
          call: {
            name: "agent.query_objects",
            permission: "read",
            resultSummary: "2 open repair objects.",
            resultPreview: {
              objectTypeId: "ObjectType7",
              query: "open repair work"
            }
          }
        }]
      },
      {
        maxEvents: 5,
        maxEvidenceRefs: 7
      }
    );

    assert.equal(compacted.contextCompaction?.sourceEventCount, 80);
    assert.equal(compacted.contextCompaction?.retainedEventCount, 5);
    assert.equal(compacted.contextCompaction?.evidenceRefs?.length, 7);
    assert.equal(compacted.contextCompaction?.summary?.resumeNodeId, "agent-plan:model:turn:7");
    assert.equal(compacted.contextCompaction?.summary?.draftVersion, 42);
    assert.equal(compacted.contextCompaction?.summary?.schemaContext?.length, 18);
    assert.equal(compacted.contextCompaction?.summary?.schemaContext?.[17]?.fields.length, 24);
    assert.equal(compacted.contextCompaction?.summary?.longTurnMemoryToolCalls?.[0]?.name, "agent.search_long_turn_memory");
    assert.equal(compacted.contextCompaction?.summary?.modelToolCallCheckpoints?.[0]?.toolCalls[0]?.id, "tool-call-large-schema");
    assert.equal(compacted.contextCompaction?.summary?.readToolCheckpoints?.[0]?.inputHash, "hash-open-repair-work");
    assert.deepEqual(compacted.contextCompaction?.summary?.completedNodeIds, [
      "agent-plan:validate",
      "agent-plan:schema",
      "agent-plan:memory"
    ]);
    assert.deepEqual(compacted.contextCompaction?.summary?.failedNodeIds, ["agent-plan:model:turn:7"]);
    assert.equal(isUsablePlatformAgentContextCompaction(compacted.contextCompaction), true);
  });

  it("marks compacted context as consumed and tags reused checkpoints", () => {
    const compacted = compactPlatformAgentRunJobContext(
      progress("2026-06-15T00:00:00.000Z"),
      "lease expired",
      "2026-06-15T00:00:01.000Z",
      true,
      adapter()
    );

    const consumed = consumePlatformAgentRunJobContext(
      compacted,
      "2026-06-15T00:00:02.000Z",
      2,
      adapter(),
      {
        consumedDispatch: {
          kind: "model_turn",
          nodeId: "agent-plan:model:turn:2",
          turn: 2
        },
        consumedWorkItems: [{
          kind: "model_turn",
          nodeId: "agent-plan:model:turn:2",
          turn: 2,
          source: "dispatch"
        }]
      }
    );

    assert.equal(consumed?.contextCompaction?.status, "consumed");
    assert.equal(consumed?.contextCompaction?.consumedByAttempt, 2);
    assert.deepEqual(consumed?.contextCompaction?.consumedDispatch, {
      kind: "model_turn",
      nodeId: "agent-plan:model:turn:2",
      turn: 2
    });
    assert.deepEqual(consumed?.contextCompaction?.consumedWorkItems, [{
      kind: "model_turn",
      nodeId: "agent-plan:model:turn:2",
      turn: 2,
      source: "dispatch"
    }]);
    assert.equal(
      consumed?.plan?.nodes.find((node) => node.nodeId === "agent-plan:validate")?.resumeCheckpoint?.status,
      "reused"
    );
    assert.equal(consumed?.events?.at(-1)?.message, "Loaded compacted resume context for this attempt.");
  });

  it("renders only summarized compaction packets into model-visible resume context", () => {
    const compacted = compactPlatformAgentRunJobContext(
      progress("2026-06-15T00:00:00.000Z"),
      "lease expired",
      "2026-06-15T00:00:01.000Z",
      true,
      adapter()
    );

    const rendered = renderPlatformAgentContextCompactionForModel(compacted.contextCompaction);
    assert.match(rendered.instruction ?? "", /durable orchestration state/);
    assert.equal(rendered.payload?.summary.resumeNodeId, "agent-plan:model");
    assert.equal(rendered.payload?.summary.completedNodeIds.includes("agent-plan:validate"), true);

    const empty = renderPlatformAgentContextCompactionForModel(undefined);
    assert.equal(empty.instruction, undefined);
    assert.equal(empty.payload, undefined);
  });

  it("keeps human summaries downstream of deterministic resume safety", () => {
    const compacted = compactPlatformAgentRunJobContext(
      progress("2026-06-15T00:00:00.000Z"),
      "lease expired",
      "2026-06-15T00:00:01.000Z",
      true,
      adapter()
    ).contextCompaction;
    assert.ok(compacted);

    const withHumanSummary = attachPlatformAgentContextCompactionHumanSummary(compacted, {
      kind: "llm_assisted",
      generatedAt: "2026-06-15T00:00:02.000Z",
      text: "Validation completed. Resume from the model node after checking the failed turn evidence.",
      model: "summary-model",
      promptVersion: "agent-compaction-human-summary.v1"
    });

    assert.equal(isUsablePlatformAgentContextCompaction(withHumanSummary), true);
    assert.deepEqual(platformAgentContextCompactionReadiness(withHumanSummary), {
      present: true,
      usable: true,
      modelRenderable: true,
      storeBacked: false,
      referenceOnly: false,
      reason: "ready"
    });
    const rendered = renderPlatformAgentContextCompactionForModel(withHumanSummary);
    assert.equal(rendered.payload?.summary.resumeNodeId, "agent-plan:model");
    assert.deepEqual(rendered.payload?.humanSummary, {
      kind: "llm_assisted",
      generatedAt: "2026-06-15T00:00:02.000Z",
      source: "deterministic_compaction_summary",
      text: "Validation completed. Resume from the model node after checking the failed turn evidence.",
      model: "summary-model",
      promptVersion: "agent-compaction-human-summary.v1"
    });

    const humanOnly = {
      ...withHumanSummary,
      summary: undefined
    };
    assert.deepEqual(platformAgentContextCompactionReadiness(humanOnly), {
      present: true,
      usable: false,
      modelRenderable: false,
      storeBacked: false,
      referenceOnly: false,
      reason: "missing_summary"
    });
    assert.equal(isUsablePlatformAgentContextCompaction(humanOnly), false);
    assert.equal(renderPlatformAgentContextCompactionForModel(humanOnly).payload, undefined);
    assert.equal(
      consumePlatformAgentRunJobContext(
        { ...progress("2026-06-15T00:00:00.000Z"), contextCompaction: humanOnly },
        "2026-06-15T00:00:03.000Z",
        2,
        adapter()
      )?.contextCompaction?.status,
      "compacted"
    );
  });

  it("builds provider prompt facts only from usable deterministic compaction packets", () => {
    const compacted = compactPlatformAgentRunJobContext(
      progress("2026-06-15T00:00:00.000Z"),
      "lease expired",
      "2026-06-15T00:00:01.000Z",
      true,
      adapter()
    ).contextCompaction;
    assert.ok(compacted);

    const prompt = buildPlatformAgentContextCompactionHumanSummaryPrompt(
      compacted,
      "2026-06-15T00:00:02.000Z"
    );

    assert.equal(prompt?.promptVersion, "agent-compaction-human-summary.v1");
    assert.match(prompt?.instruction ?? "", /Do not add new facts/);
    assert.equal(prompt?.facts.resumeNodeId, "agent-plan:model");
    assert.equal(prompt?.facts.retryable, true);
    assert.deepEqual(prompt?.facts.completedNodeIds, ["agent-plan:validate"]);
    assert.deepEqual(prompt?.facts.failedNodeIds, ["agent-plan:model"]);
    assert.equal(prompt?.facts.evidenceRefs.length, compacted.evidenceRefs?.length);

    const withProviderSummary = attachPlatformAgentContextCompactionHumanSummary(compacted, {
      kind: "llm_assisted",
      generatedAt: prompt?.generatedAt ?? "2026-06-15T00:00:02.000Z",
      text: "Validation completed. Resume at the model node; the prior model step failed and remains the retry boundary.",
      model: "summary-model",
      promptVersion: prompt?.promptVersion
    });
    assert.equal(withProviderSummary.humanSummary?.promptVersion, "agent-compaction-human-summary.v1");
    assert.equal(withProviderSummary.summary?.resumeNodeId, "agent-plan:model");

    assert.equal(buildPlatformAgentContextCompactionHumanSummaryPrompt({
      ...compacted,
      summary: undefined
    }, "2026-06-15T00:00:02.000Z"), null);
  });

  it("accepts provider summary text only through the validated prompt contract", () => {
    const compacted = compactPlatformAgentRunJobContext(
      progress("2026-06-15T00:00:00.000Z"),
      "lease expired",
      "2026-06-15T00:00:01.000Z",
      true,
      adapter()
    ).contextCompaction;
    assert.ok(compacted);
    const prompt = buildPlatformAgentContextCompactionHumanSummaryPrompt(
      compacted,
      "2026-06-15T00:00:02.000Z"
    );
    assert.ok(prompt);

    const accepted = createPlatformAgentContextCompactionHumanSummaryFromProviderText(compacted, prompt, {
      generatedAt: "2026-06-15T00:00:03.000Z",
      text: "  Resume from agent-plan:model after validation succeeded; the model node failed and is retryable.  ",
      model: "summary-model",
      promptVersion: "agent-compaction-human-summary.v1"
    });

    assert.equal(accepted?.summary?.resumeNodeId, "agent-plan:model");
    assert.equal(accepted?.summary?.retryable, true);
    assert.deepEqual(accepted?.humanSummary, {
      kind: "llm_assisted",
      generatedAt: "2026-06-15T00:00:03.000Z",
      source: "deterministic_compaction_summary",
      text: "Resume from agent-plan:model after validation succeeded; the model node failed and is retryable.",
      model: "summary-model",
      promptVersion: "agent-compaction-human-summary.v1"
    });

    assert.equal(createPlatformAgentContextCompactionHumanSummaryFromProviderText(compacted, prompt, {
      generatedAt: "2026-06-15T00:00:03.000Z",
      text: "Wrong version must not be accepted.",
      model: "summary-model",
      promptVersion: "agent-compaction-human-summary.v2"
    }), null);
    assert.equal(createPlatformAgentContextCompactionHumanSummaryFromProviderText(compacted, prompt, {
      generatedAt: "2026-06-15T00:00:03.000Z",
      text: "   ",
      model: "summary-model",
      promptVersion: "agent-compaction-human-summary.v1"
    }), null);
    assert.equal(createPlatformAgentContextCompactionHumanSummaryFromProviderText({
      ...compacted,
      summary: undefined
    }, prompt, {
      generatedAt: "2026-06-15T00:00:03.000Z",
      text: "Human text cannot rescue missing deterministic summary.",
      model: "summary-model",
      promptVersion: "agent-compaction-human-summary.v1"
    }), null);
  });

  it("generates human summaries through an injected provider without changing resume facts", async () => {
    const compacted = compactPlatformAgentRunJobContext(
      progress("2026-06-15T00:00:00.000Z"),
      "lease expired",
      "2026-06-15T00:00:01.000Z",
      true,
      adapter()
    ).contextCompaction;
    assert.ok(compacted);
    let seenResumeNodeId: string | undefined;
    const generated = await generatePlatformAgentContextCompactionHumanSummary(
      compacted,
      "2026-06-15T00:00:04.000Z",
      {
        model: "summary-model",
        summarize(prompt) {
          seenResumeNodeId = prompt.facts.resumeNodeId;
          return `Resume at ${prompt.facts.resumeNodeId}; retryable=${String(prompt.facts.retryable)}.`;
        }
      }
    );

    assert.equal(seenResumeNodeId, "agent-plan:model");
    assert.equal(generated?.summary?.resumeNodeId, compacted.summary?.resumeNodeId);
    assert.equal(generated?.summary?.retryable, compacted.summary?.retryable);
    assert.deepEqual(generated?.humanSummary, {
      kind: "llm_assisted",
      generatedAt: "2026-06-15T00:00:04.000Z",
      source: "deterministic_compaction_summary",
      text: "Resume at agent-plan:model; retryable=true.",
      model: "summary-model",
      promptVersion: "agent-compaction-human-summary.v1"
    });

    let calls = 0;
    const missingSummary = await generatePlatformAgentContextCompactionHumanSummary({
      ...compacted,
      summary: undefined
    }, "2026-06-15T00:00:04.000Z", {
      model: "summary-model",
      summarize() {
        calls += 1;
        return "should not run";
      }
    });
    assert.equal(missingSummary, null);
    assert.equal(calls, 0);

    const emptyModel = await generatePlatformAgentContextCompactionHumanSummary(compacted, "2026-06-15T00:00:04.000Z", {
      model: "  ",
      summarize() {
        calls += 1;
        return "should not run";
      }
    });
    assert.equal(emptyModel, null);
    assert.equal(calls, 0);

    const emptyText = await generatePlatformAgentContextCompactionHumanSummary(compacted, "2026-06-15T00:00:04.000Z", {
      model: "summary-model",
      summarize() {
        calls += 1;
        return " ";
      }
    });
    assert.equal(emptyText, null);
    assert.equal(calls, 1);
  });

  it("evaluates generated human summary quality without changing resume safety", async () => {
    const compacted = compactPlatformAgentRunJobContext(
      progress("2026-06-15T00:00:00.000Z"),
      "lease expired",
      "2026-06-15T00:00:01.000Z",
      true,
      adapter()
    ).contextCompaction;
    assert.ok(compacted);
    const prompt = buildPlatformAgentContextCompactionHumanSummaryPrompt(
      compacted,
      "2026-06-15T00:00:04.000Z"
    );
    assert.ok(prompt);

    const generated = await generatePlatformAgentContextCompactionHumanSummary(
      compacted,
      "2026-06-15T00:00:05.000Z",
      {
        model: "summary-model",
        summarize(input) {
          return [
            `Resume from ${input.facts.resumeNodeId}.`,
            `Failed node ${input.facts.failedNodeIds[0]} remains the retryable boundary.`,
            `Evidence ${input.facts.evidenceRefs[0]?.id} anchors the decision.`
          ].join(" ");
        }
      }
    );

    assert.deepEqual(
      evaluatePlatformAgentContextCompactionHumanSummaryQuality(generated ?? undefined, prompt),
      {
        status: "ok",
        reasons: [],
        checkedFacts: {
          promptVersion: "agent-compaction-human-summary.v1",
          model: "summary-model",
          resumeNodeId: "agent-plan:model",
          retryable: true,
          failedNodeIds: ["agent-plan:model"],
          runningNodeIds: [],
          evidenceRefCount: compacted.evidenceRefs?.length
        }
      }
    );

    const weakSummary = attachPlatformAgentContextCompactionHumanSummary(compacted, {
      kind: "llm_assisted",
      generatedAt: "2026-06-15T00:00:05.000Z",
      text: "Validation completed. Continue when safe.",
      model: "summary-model",
      promptVersion: "agent-compaction-human-summary.v1"
    });
    assert.deepEqual(evaluatePlatformAgentContextCompactionHumanSummaryQuality(weakSummary, prompt), {
      status: "warning",
      reasons: [
        "missing_resume_node",
        "missing_failed_node",
        "missing_retryability",
        "missing_evidence_ref"
      ],
      checkedFacts: {
        promptVersion: "agent-compaction-human-summary.v1",
        model: "summary-model",
        resumeNodeId: "agent-plan:model",
        retryable: true,
        failedNodeIds: ["agent-plan:model"],
        runningNodeIds: [],
        evidenceRefCount: compacted.evidenceRefs?.length
      }
    });

    const humanOnly = {
      ...weakSummary,
      summary: undefined
    };
    assert.deepEqual(evaluatePlatformAgentContextCompactionHumanSummaryQuality(humanOnly, prompt), {
      status: "invalid",
      reasons: [
        "missing_deterministic_summary",
        "prompt_resume_node_mismatch"
      ],
      checkedFacts: {
        promptVersion: "agent-compaction-human-summary.v1",
        model: "summary-model",
        resumeNodeId: undefined,
        retryable: undefined,
        failedNodeIds: [],
        runningNodeIds: [],
        evidenceRefCount: compacted.evidenceRefs?.length
      }
    });
  });

  it("rejects incomplete or unsupported resume packets before model rendering and consumption", () => {
    const compacted = compactPlatformAgentRunJobContext(
      progress("2026-06-15T00:00:00.000Z"),
      "lease expired",
      "2026-06-15T00:00:01.000Z",
      true,
      adapter()
    );
    const baseCompaction = compacted.contextCompaction;
    assert.ok(baseCompaction);
    const referenceOnly = {
      ...baseCompaction,
      summary: undefined
    };
    const futureVersion = {
      ...baseCompaction,
      version: 2
    };

    assert.equal(isUsablePlatformAgentContextCompaction(referenceOnly), false);
    assert.equal(isUsablePlatformAgentContextCompaction(futureVersion), false);
    assert.equal(renderPlatformAgentContextCompactionForModel(referenceOnly).payload, undefined);
    assert.equal(renderPlatformAgentContextCompactionForModel(futureVersion).payload, undefined);

    const referenceOnlyProgress = {
      ...compacted,
      contextCompaction: referenceOnly
    };
    const futureVersionProgress = {
      ...compacted,
      contextCompaction: futureVersion
    };

    assert.equal(
      consumePlatformAgentRunJobContext(
        referenceOnlyProgress,
        "2026-06-15T00:00:02.000Z",
        2,
        adapter()
      )?.contextCompaction?.status,
      "compacted"
    );
    assert.equal(
      consumePlatformAgentRunJobContext(
        futureVersionProgress,
        "2026-06-15T00:00:02.000Z",
        2,
        adapter()
      )?.contextCompaction?.status,
      "compacted"
    );
  });

  it("classifies compaction readiness for resume safety diagnostics", () => {
    const compacted = compactPlatformAgentRunJobContext(
      progress("2026-06-15T00:00:00.000Z"),
      "lease expired",
      "2026-06-15T00:00:01.000Z",
      true,
      adapter()
    ).contextCompaction;

    assert.ok(compacted);
    assert.deepEqual(platformAgentContextCompactionReadiness(compacted), {
      present: true,
      usable: true,
      modelRenderable: true,
      storeBacked: false,
      referenceOnly: false,
      reason: "ready"
    });
    assert.deepEqual(platformAgentContextCompactionReadiness({
      ...compacted,
      summary: undefined,
      storeRef: {
        kind: "persistence_value",
        key: "context-compaction:job-one",
        updatedAt: "2026-06-15T00:00:01.000Z"
      }
    }), {
      present: true,
      usable: false,
      modelRenderable: false,
      storeBacked: true,
      referenceOnly: true,
      reason: "reference_only_store"
    });
    assert.deepEqual(platformAgentContextCompactionReadiness({
      ...compacted,
      summary: undefined
    }), {
      present: true,
      usable: false,
      modelRenderable: false,
      storeBacked: false,
      referenceOnly: false,
      reason: "missing_summary"
    });
    assert.deepEqual(platformAgentContextCompactionReadiness({
      ...compacted,
      version: 2
    }), {
      present: true,
      usable: false,
      modelRenderable: false,
      storeBacked: false,
      referenceOnly: false,
      reason: "unsupported_version"
    });
    assert.deepEqual(platformAgentContextCompactionReadiness({
      ...compacted,
      status: "consumed"
    }), {
      present: true,
      usable: false,
      modelRenderable: false,
      storeBacked: false,
      referenceOnly: false,
      reason: "not_compacted"
    });
    assert.deepEqual(platformAgentContextCompactionReadiness(undefined), {
      present: false,
      usable: false,
      modelRenderable: false,
      storeBacked: false,
      referenceOnly: false,
      reason: "missing"
    });
    assert.deepEqual(platformAgentContextCompactionReadiness(null), {
      present: false,
      usable: false,
      modelRenderable: false,
      storeBacked: false,
      referenceOnly: false,
      reason: "missing"
    });
  });

  it("stores compacted packets through the dedicated agent persistence extension", async () => {
    const values = new Map<string, unknown>();
    const store = createPlatformAgentPersistenceContextCompactionStore({
      async saveAgentContextCompaction(record) {
        const key = `context-compaction:${record.jobId}`;
        values.set(`${record.organizationId}:${record.spaceId}:${record.namespace}:${key}`, record.compaction);
        return {
          kind: "persistence_value",
          key,
          updatedAt: record.updatedAt
        };
      },
      async loadAgentContextCompaction(namespace, jobId, tenant) {
        return (values.get(
          `${tenant?.organizationId}:${tenant?.spaceId}:${namespace}:context-compaction:${jobId}`
        ) as PlatformAgentJobContextCompaction | undefined) ?? null;
      }
    });
    const compacted = compactPlatformAgentRunJobContext(
      progress("2026-06-15T00:00:00.000Z"),
      "lease expired",
      "2026-06-15T00:00:01.000Z",
      true,
      adapter()
    ).contextCompaction;

    assert.ok(compacted);
    await store.saveCompaction({
      organizationId: "org-agent-compaction-test",
      spaceId: "space-agent-compaction-test",
      namespace: "agent-compaction-store-test",
      jobId: "job-1",
      compaction: compacted,
      updatedAt: compacted.updatedAt
    });

    const loaded = await store.loadCompaction("agent-compaction-store-test", "job-1", {
      organizationId: "org-agent-compaction-test",
      spaceId: "space-agent-compaction-test"
    });
    assert.equal(loaded?.summary?.resumeNodeId, "agent-plan:model");
    assert.equal(values.has(
      "org-agent-compaction-test:space-agent-compaction-test:agent-compaction-store-test:context-compaction:job-1"
    ), true);
  });
});
