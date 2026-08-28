import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it } from "node:test";
import type { PlatformAgentDraftRecord } from "#shared/agents";
import { writeAipControlSettings } from "../../aip_control/aip_control.js";
import { createMemoryPlatformPersistence } from "../../core/persistence/platform_persistence_memory.test_support.js";
import { platformAgentVoiceModeReadiness } from "./platform_agent_voice_mode.js";

describe("platform agent voice mode readiness", () => {
  it("requires an Omni chat model and the TTS selected on the agent", async () => {
    const appRoot = await mkdtemp(join(tmpdir(), "agent-voice-readiness-"));
    const persistence = createMemoryPlatformPersistence();
    try {
      await writeAipControlSettings(appRoot, {
        actor: "admin",
        providerConnections: [{
          id: "omni-provider",
          kind: "omni",
          provider: "openai_compatible",
          displayName: "Omni",
          status: "enabled",
          authMode: "none",
          apiBase: "http://127.0.0.1:9100/v1",
          updatedAt: new Date(0).toISOString()
        }, {
          id: "tts-provider",
          kind: "speech",
          provider: "openai_compatible",
          displayName: "CosyVoice",
          status: "enabled",
          authMode: "none",
          apiBase: "http://127.0.0.1:9101/v1",
          updatedAt: new Date(0).toISOString()
        }],
        registeredModels: [{
          id: "omni-test",
          kind: "omni",
          displayName: "Omni test",
          provider: "openai_compatible",
          providerConnectionId: "omni-provider",
          model: "omni-test",
          status: "enabled",
          capabilities: ["chat", "audio_input"],
          updatedAt: new Date(0).toISOString()
        }, {
          id: "cosyvoice-test",
          kind: "speech",
          displayName: "CosyVoice test",
          provider: "openai_compatible",
          providerConnectionId: "tts-provider",
          model: "cosyvoice-test",
          status: "enabled",
          capabilities: ["speech_synthesis"],
          speech: {
            defaultVoice: "voice-test",
            responseFormat: "wav",
            speed: 1
          },
          updatedAt: new Date(0).toISOString()
        }]
      }, {}, persistence, undefined, {
        tenant: {
          organizationId: "org-agent-voice-test",
          spaceId: "space-agent-voice-test"
        }
      });

      const missingTts = await platformAgentVoiceModeReadiness(agentDraft({ speechModel: "" }), request(), {
        appRoot,
        storage: {},
        persistence
      });
      assert.equal(missingTts.ready, false);
      assert.equal(missingTts.checks.omni.ready, true);
      assert.equal(missingTts.checks.tts.reasonCode, "tts_not_selected");

      const ready = await platformAgentVoiceModeReadiness(agentDraft({ speechModel: "cosyvoice-test" }), request(), {
        appRoot,
        storage: {},
        persistence
      });
      assert.equal(ready.ready, true);
      assert.equal(ready.checks.omni.modelKind, "omni");
      assert.equal(ready.checks.tts.modelId, "cosyvoice-test");
    } finally {
      await rm(appRoot, { recursive: true, force: true });
    }
  });
});

function request() {
  return {
    organizationId: "org-agent-voice-test",
    spaceId: "space-agent-voice-test",
    projectId: "project-test",
    resourceId: "agent-resource-test",
    resourceType: "runtime-agent" as const,
    projectBinding: {
      projectId: "project-test",
      resourceId: "agent-resource-test",
      resourceType: "runtime-agent" as const
    },
    credentialActor: { userId: "admin", username: "admin" }
  };
}

function agentDraft(overrides: Partial<PlatformAgentDraftRecord> = {}): PlatformAgentDraftRecord {
  return {
    agentId: "agent-test",
    name: "Voice agent",
    description: "",
    agentType: "standard",
    status: "draft",
    projectId: "project-test",
    resourceId: "agent-resource-test",
    resourceType: "runtime-agent",
    projectBinding: {
      projectId: "project-test",
      resourceId: "agent-resource-test",
      resourceType: "runtime-agent"
    },
    locationPath: "/agents",
    createdAt: new Date(0).toISOString(),
    updatedAt: new Date(0).toISOString(),
    createdBy: "admin",
    updatedBy: "admin",
    version: 1,
    model: "omni-test",
    speechModel: "",
    temperature: 0,
    instructions: "Answer clearly.",
    variables: [],
    toolNames: [],
    objectSetIds: [],
    governance: {
      citationsRequired: false,
      approvalRequiredForWrites: false,
      feedbackEnabled: false
    },
    ...overrides
  };
}
