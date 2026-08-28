import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { LogicFunctionDefinition } from "#shared/logic";
import { executeLogicRun } from "./platform_logic_execution.js";
import type { LogicSpeechClient } from "./platform_logic_speech_model.js";

describe("platform Logic speech execution", () => {
  it("executes speech as an independent block and returns a durable media output", async () => {
    const speech: LogicSpeechClient = {
      synthesize: async () => ({
        kind: "audio",
        blobRef: "local://platform-blobs/test/aip-media/aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
        contentType: "audio/wav",
        sizeBytes: 12,
        sha256: "a".repeat(64),
        model: "cosyvoice-test",
        voice: "default",
        responseFormat: "wav"
      })
    };
    const definition = speechDefinition();
    const run = await executeLogicRun(definition, {
      functionId: definition.id,
      actor: "runner",
      input: { query: "欢迎使用 AIP" }
    }, "read_only", {
      functionsById: new Map([[definition.id, definition]]),
      speech,
      depth: 0
    });

    assert.equal(run.status, "completed");
    assert.equal((run.outputs.audio as { kind?: string }).kind, "audio");
    assert.equal((run.outputs.audio as { model?: string }).model, "cosyvoice-test");
  });
});

function speechDefinition(): LogicFunctionDefinition {
  return {
    id: "logic.speech-backed",
    title: { default: "Speech" },
    description: { default: "Synthesize speech." },
    version: "1.0.0",
    status: "beta",
    inputs: [{ id: "query", label: { default: "Query" }, type: "string", required: true }],
    outputs: [{ id: "audio", label: { default: "Audio" }, type: "media", required: false }],
    blocks: [{
      id: "audio",
      kind: "synthesize_speech",
      label: { default: "Synthesize speech" },
      outputKey: "audio",
      inputRefs: ["query"],
      speech: { modelId: "cosyvoice-test", voice: "default", responseFormat: "wav" }
    }],
    toolBindings: [],
    actionBindings: [],
    ontologyBinding: { objectTypeIds: [], readPolicy: "current_user" },
    execution: { defaultMode: "read_only", allowedModes: ["read_only"], reviewPolicy: "none", auditLevel: "summary" },
    evalSuiteIds: [],
    tags: [],
    updatedAt: "2026-07-17T00:00:00.000Z"
  };
}
