import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  createPlatformAgentHandle,
  resumePlatformAgentHandle,
  type PlatformAgentDriver
} from "./platform_agent_handle.js";

interface Message { text: string }
interface Scope { agentId: string; projectId: string }
interface ResumeState { lastSeq: number }

describe("platform Agent Handle", () => {
  it("creates, sends immutable input, becomes idle, and disposes exactly once", async () => {
    const lifecycle: string[] = [];
    const driver: PlatformAgentDriver<Message, string, Scope> = {
      id: "test-driver",
      initialize: ({ mode, scope }) => {
        lifecycle.push(`initialize:${mode}:${scope.agentId}`);
      },
      send: async (message, context) => {
        assert.equal(Object.isFrozen(message), true);
        assert.equal(Object.isFrozen(context.scope), true);
        lifecycle.push(`send:${message.text}`);
        return message.text.toUpperCase();
      },
      dispose: () => {
        lifecycle.push("dispose");
      }
    };
    const handle = await createPlatformAgentHandle({
      scope: { agentId: "agent-handle", projectId: "project-handle" },
      driver
    });

    assert.equal(handle.state, "idle");
    assert.equal(await handle.send({ text: "hello" }), "HELLO");
    await handle.whenIdle();
    assert.equal(handle.state, "idle");
    await handle.dispose();
    await handle.dispose();
    assert.equal(handle.state, "disposed");
    assert.deepEqual(lifecycle, ["initialize:create:agent-handle", "send:hello", "dispose"]);
    await assert.rejects(() => handle.send({ text: "late" }), /disposed/);
  });

  it("resumes with immutable state and rejects concurrent sends", async () => {
    let release!: () => void;
    const gate = new Promise<void>((resolve) => { release = resolve; });
    const driver: PlatformAgentDriver<Message, string, Scope, ResumeState> = {
      id: "resume-driver",
      initialize: ({ mode, resumeState }) => {
        assert.equal(mode, "resume");
        assert.equal(resumeState?.lastSeq, 12);
        assert.equal(Object.isFrozen(resumeState), true);
      },
      send: async (message) => {
        await gate;
        return message.text;
      }
    };
    const handle = await resumePlatformAgentHandle({
      scope: { agentId: "agent-resume", projectId: "project-resume" },
      resumeState: { lastSeq: 12 },
      driver
    });
    const active = handle.send({ text: "first" });
    assert.equal(handle.state, "running");
    await assert.rejects(() => handle.send({ text: "second" }), /active send/);
    release();
    assert.equal(await active, "first");
    await handle.whenIdle();
  });

  it("propagates cancellation and waits for the driver to leave the active send", async () => {
    let observedReason: unknown;
    const driver: PlatformAgentDriver<Message, string, Scope> = {
      id: "cancel-driver",
      send: (_message, context) => new Promise<string>((_resolve, reject) => {
        context.signal.addEventListener("abort", () => {
          observedReason = context.signal.reason;
          reject(context.signal.reason);
        }, { once: true });
      })
    };
    const handle = await createPlatformAgentHandle({
      scope: { agentId: "agent-cancel", projectId: "project-cancel" },
      driver
    });
    const active = handle.send({ text: "wait" });
    const reason = new Error("operator canceled");
    assert.equal(handle.cancel(reason), true);
    assert.equal(handle.cancel(reason), false);
    await assert.rejects(() => active, /operator canceled/);
    await handle.whenIdle();
    assert.equal(observedReason, reason);
    assert.equal(handle.state, "idle");
  });
});
