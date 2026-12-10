import type {
  AipRegisteredModel,
  AipControlSettings
} from "#shared/aip-control";
import type {
  PlatformAgentDraftRecord,
  PlatformAgentVoiceModeReadinessCheck,
  PlatformAgentVoiceModeReadinessRequest,
  PlatformAgentVoiceModeReadinessResponse
} from "#shared/agents";
import {
  createAipLlmProviderConfig,
  createAipSpeechProviderConfig,
  readAipControlSettings,
  selectAipRegisteredModel
} from "../../../aip_control/aip_control.js";
import type {AipModelAccessContext} from "../../../aip_control/aip_control.js";
import type { PlatformPersistenceService } from "../../../core/persistence/platform_persistence_service.js";
import type { PlatformStorageOptions } from "../../../core/persistence/platform_storage.js";
import type { PlatformModelResourceRegistryService } from "../../model-resources/platform_model_resource_registry.js";

interface PlatformAgentVoiceModeReadinessOptions {
  appRoot: string;
  storage: PlatformStorageOptions;
  persistence?: PlatformPersistenceService;
  modelResources?: PlatformModelResourceRegistryService;
  modelAccess?: AipModelAccessContext;
}

export async function platformAgentVoiceModeReadiness(
  draft: PlatformAgentDraftRecord,
  request: PlatformAgentVoiceModeReadinessRequest,
  options: PlatformAgentVoiceModeReadinessOptions
): Promise<PlatformAgentVoiceModeReadinessResponse> {
  const settings = await readAipControlSettings(
    options.appRoot,
    options.storage,
    options.persistence,
    options.modelResources,
    {
      organizationId: request.organizationId,
      spaceId: request.spaceId
    }
  );
  const [omni, tts] = await Promise.all([
    omniReadiness(draft, request, settings, options),
    ttsReadiness(draft, request, settings, options)
  ]);
  return {
    ok: true,
    kind: "agent_voice_mode_readiness",
    generatedAt: new Date().toISOString(),
    agentId: draft.agentId,
    ready: omni.ready && tts.ready,
    checks: { omni, tts }
  };
}

async function omniReadiness(
  draft: PlatformAgentDraftRecord,
  request: PlatformAgentVoiceModeReadinessRequest,
  settings: AipControlSettings,
  options: PlatformAgentVoiceModeReadinessOptions
): Promise<PlatformAgentVoiceModeReadinessCheck> {
  const selected = selectAipRegisteredModel(settings, draft.model, "chat");
  if (!selected) return unavailableCheck(draft.model, "omni_not_registered", "当前对话模型未注册。", null);
  if (selected.kind !== "omni") {
    return unavailableCheck(selected.id, "chat_model_not_omni", "当前对话模型不是 Omni 模型。", selected);
  }
  if (!selected.capabilities.includes("audio_input")) {
    return unavailableCheck(selected.id, "omni_audio_input_missing", "当前 Omni 模型未声明音频输入能力。", selected);
  }
  try {
    await createAipLlmProviderConfig({
      appRoot: options.appRoot,
      storage: options.storage,
      persistence: options.persistence,
      modelResources: options.modelResources,
      settingsOverride: settings,
      modelId: selected.id,
      actor: request.credentialActor,
      modelAccess: options.modelAccess,
      tenant: {
        organizationId: request.organizationId,
        spaceId: request.spaceId
      },
      enforceAccess: true
    });
    return readyCheck(selected);
  } catch (error) {
    return unavailableCheck(selected.id, "omni_unavailable", errorMessage(error, "Omni 模型当前不可用。"), selected);
  }
}

async function ttsReadiness(
  draft: PlatformAgentDraftRecord,
  request: PlatformAgentVoiceModeReadinessRequest,
  settings: AipControlSettings,
  options: PlatformAgentVoiceModeReadinessOptions
): Promise<PlatformAgentVoiceModeReadinessCheck> {
  if (!draft.speechModel) return unavailableCheck(null, "tts_not_selected", "请先为智能体选择 TTS 模型。", null);
  const selected = selectAipRegisteredModel(settings, draft.speechModel, "speech");
  if (!selected) return unavailableCheck(draft.speechModel, "tts_not_registered", "所选 TTS 模型未注册。", null);
  if (!selected.capabilities.includes("speech_synthesis")) {
    return unavailableCheck(selected.id, "tts_capability_missing", "所选模型未声明语音合成能力。", selected);
  }
  try {
    await createAipSpeechProviderConfig({
      appRoot: options.appRoot,
      storage: options.storage,
      persistence: options.persistence,
      modelResources: options.modelResources,
      settingsOverride: settings,
      modelId: selected.id,
      actor: request.credentialActor,
      modelAccess: options.modelAccess,
      tenant: {
        organizationId: request.organizationId,
        spaceId: request.spaceId
      },
      enforceAccess: true
    });
    return readyCheck(selected);
  } catch (error) {
    return unavailableCheck(selected.id, "tts_unavailable", errorMessage(error, "TTS 模型当前不可用。"), selected);
  }
}

function readyCheck(model: AipRegisteredModel): PlatformAgentVoiceModeReadinessCheck {
  return {
    ready: true,
    modelId: model.id,
    modelKind: model.kind,
    displayName: model.displayName,
    capabilities: [...model.capabilities]
  };
}

function unavailableCheck(
  modelId: string | null,
  reasonCode: string,
  message: string,
  model: AipRegisteredModel | null
): PlatformAgentVoiceModeReadinessCheck {
  return {
    ready: false,
    modelId,
    modelKind: model?.kind ?? null,
    displayName: model?.displayName ?? null,
    capabilities: model ? [...model.capabilities] : [],
    reasonCode,
    message
  };
}

function errorMessage(error: unknown, fallback: string): string {
  return error instanceof Error && error.message.trim() ? error.message : fallback;
}
