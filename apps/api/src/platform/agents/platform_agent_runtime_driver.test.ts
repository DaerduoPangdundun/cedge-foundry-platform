import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  executePlatformAgentRuntimeWithHandle,
  PLATFORM_AGENT_DEFAULT_TOOL_LOOP_DRIVER_ID,
  type PlatformAgentRuntimeResumeState
} from "./platform_agent_runtime_driver.js";
import { createPlatformAgentRuntimeProfileRegistry } from "./platform_agent_runtime_profile.js";
import {
  PROJECT_ID,
  RESOURCE_ID,
  RESOURCE_TYPE,
  agentDraft
} from "./platform_agent_runtime.test_support.js";

const request = {
  input: "Summarize the project",
  actor: "driver-tester",
  projectId: PROJECT_ID,
  resourceId: RESOURCE_ID,
  resourceType: RESOURCE_TYPE,
  projectBinding: { projectId: PROJECT_ID, resourceId: RESOURCE_ID, resourceType: RESOURCE_TYPE }
} as const;

const resumeState: PlatformAgentRuntimeResumeState = {
  kind: "job_checkpoint",
  runtimeProfileId: "headless_job",
  sourceId: "job-driver-resume",
  resumedAt: "2026-08-24T02:00:00.000Z",
  checkpoint: {
    version: 1,
    updatedAt: "2026-08-24T01:59:59.000Z",
    sourceEventCount: 12,
    retainedEventCount: 7,
    completedNodeIds: ["agent-plan:validate"]
  }
};

describe("platform Agent default runtime driver", () => {
  it("executes the governed Tool Loop through a one-shot Handle", async () => {
    const result = await executePlatformAgentRuntimeWithHandle({
      draft: agentDraft({ status: "published", toolNames: [], toolBindings: [] }),
      input: request.input,
      request,
      options: {
        runtimeId: "platform-agent-driver-test",
        appRoot: process.cwd(),
        chatFactory: () => ({
          async completeWithTools() {
            return { content: "Driver completed.", finishReason: "stop", toolCalls: [] };
          }
        })
      },
      storage: { namespace: "platform-agent-driver-test" }
    });

    assert.equal(PLATFORM_AGENT_DEFAULT_TOOL_LOOP_DRIVER_ID, "foundry.default-tool-loop/v1");
    assert.equal(result.status, "completed");
    assert.equal(result.answer, "Driver completed.");
    assert.equal(result.runtimeSession?.events.at(-1)?.type, "session/end");
    assert.equal(result.trace.some((event) => event.type === "runtime_session"), true);
  });

  it("bridges upstream cancellation into the Handle-owned driver signal", async () => {
    const controller = new AbortController();
    let observedSignal: AbortSignal | undefined;
    let markStarted!: () => void;
    const started = new Promise<void>((resolve) => { markStarted = resolve; });
    const execution = executePlatformAgentRuntimeWithHandle({
      draft: agentDraft({ status: "published", toolNames: [], toolBindings: [] }),
      input: request.input,
      request,
      options: {
        runtimeId: "platform-agent-driver-cancel-test",
        appRoot: process.cwd(),
        chatFactory: () => ({
          completeWithTools: (_messages, options) => {
            assert.ok(options, "The runtime driver must pass model call options");
            observedSignal = options.signal;
            markStarted();
            return new Promise((_resolve, reject) => {
              options.signal?.addEventListener("abort", () => reject(options.signal?.reason), { once: true });
            });
          }
        })
      },
      storage: { namespace: "platform-agent-driver-cancel-test" },
      hooks: { signal: controller.signal }
    });
    const reason = new Error("job owner canceled");
    await started;
    controller.abort(reason);

    await assert.rejects(() => execution, /job owner canceled/);
    assert.equal(observedSignal?.aborted, true);
    assert.equal(observedSignal?.reason, reason);
  });

  it("opens the production Handle in resume mode and records checkpoint lineage in Session Events", async () => {
    const result = await executePlatformAgentRuntimeWithHandle({
      draft: agentDraft({ status: "published", toolNames: [], toolBindings: [] }),
      input: request.input,
      request,
      options: {
        runtimeId: "platform-agent-driver-resume-test",
        appRoot: process.cwd(),
        runtimeProfile: () => ({ id: "headless_job", plugins: [] }),
        chatFactory: () => ({
          async completeWithTools() {
            return { content: "Resumed driver completed.", finishReason: "stop", toolCalls: [] };
          }
        })
      },
      storage: { namespace: "platform-agent-driver-resume-test" },
      resumeState
    });

    const start = result.runtimeSession?.events[0];
    assert.equal(start?.type, "session/start");
    assert.deepEqual(start?.type === "session/start" ? start.payload.resume : undefined, resumeState);
    assert.equal(result.answer, "Resumed driver completed.");
  });

  it("fails closed when resume lineage mismatches or the registered Profile forbids resume", async () => {
    let modelCalls = 0;
    const base = {
      draft: agentDraft({ status: "published", toolNames: [], toolBindings: [] }),
      input: request.input,
      request,
      storage: { namespace: "platform-agent-driver-resume-policy-test" },
      resumeState,
      options: {
        runtimeId: "platform-agent-driver-resume-policy-test",
        appRoot: process.cwd(),
        chatFactory: () => ({
          async completeWithTools() {
            modelCalls += 1;
            return { content: "must not run", finishReason: "stop", toolCalls: [] };
          }
        })
      }
    };

    await assert.rejects(
      () => executePlatformAgentRuntimeWithHandle({
        ...base,
        options: { ...base.options, runtimeProfile: () => ({ id: "standard", plugins: [] }) }
      }),
      /resume profile headless_job does not match standard/
    );
    const registry = createPlatformAgentRuntimeProfileRegistry([{
      id: "no-resume",
      capabilities: {
        id: "no-resume",
        execution: "custom",
        interaction: "batch",
        durableSession: "required",
        resume: "unsupported",
        writeGovernance: "proposal_only"
      }
    }]);
    await assert.rejects(
      () => executePlatformAgentRuntimeWithHandle({
        ...base,
        resumeState: { ...resumeState, runtimeProfileId: "no-resume" },
        options: {
          ...base.options,
          runtimeProfileRegistry: registry,
          runtimeProfile: () => ({ id: "no-resume", plugins: [] })
        }
      }),
      /does not support resume/
    );
    assert.equal(modelCalls, 0);
  });
});
