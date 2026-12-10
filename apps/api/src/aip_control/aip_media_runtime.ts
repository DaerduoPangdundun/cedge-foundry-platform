import type { ChatMessageContentPart } from "#agent";
import type {
  AipChatContentPart,
  AipMediaArtifact,
  AipModelCapability,
  AipSpeechSynthesisRequest
} from "#shared/aip-control";
import type { PlatformPersistenceService } from "../core/persistence/platform_persistence_service.js";
import { createPlatformBlobStore, type PlatformBlobStore } from "../core/persistence/platform_blob_store.js";
import type { PlatformStorageOptions } from "../core/persistence/platform_storage.js";
import type { PlatformModelResourceRegistryService } from "../platform/model-resources/platform_model_resource_registry.js";
import type { PlatformTenantScope } from "../platform/tenancy/platform_tenant_scope.js";
import {
  createAipSpeechProviderConfig,
  requestAipSpeech,
  type AipCredentialActor,
  type AipModelAccessContext
} from "./aip_control.js";

const MAX_CONTENT_PARTS = 32;
const MAX_TEXT_LENGTH = 200_000;
const MAX_URL_LENGTH = 16_384;
const MAX_IMAGE_DATA_URL_LENGTH = 6 * 1024 * 1024;
const MAX_AUDIO_BASE64_LENGTH = 28_000_000;
const MAX_VIDEO_DATA_URL_LENGTH = 28_000_032;

export class AipMediaRuntimeError extends Error {
  constructor(message: string, readonly status = 400) {
    super(message);
  }
}

export function validatedAipChatContentParts(
  parts: AipChatContentPart[] | undefined,
  capabilities: readonly AipModelCapability[] = []
): ChatMessageContentPart[] {
  if (!parts?.length) return [];
  if (parts.length > MAX_CONTENT_PARTS) {
    throw new AipMediaRuntimeError(`chat contentParts exceeds the ${MAX_CONTENT_PARTS}-part limit`);
  }
  return parts.map((part, index) => {
    switch (part.type) {
      case "text":
        if (typeof part.text !== "string" || !part.text.trim()) throw new AipMediaRuntimeError(`contentParts[${index}].text is required`);
        if (part.text.length > MAX_TEXT_LENGTH) throw new AipMediaRuntimeError(`contentParts[${index}].text is too large`, 413);
        return part;
      case "image_url":
        requireCapability(capabilities, "vision", index);
        if (!part.image_url || typeof part.image_url.url !== "string") throw new AipMediaRuntimeError(`contentParts[${index}].image_url.url is required`);
        validateUrl(part.image_url.url, index, /^data:image\//i.test(part.image_url.url) ? MAX_IMAGE_DATA_URL_LENGTH : MAX_URL_LENGTH);
        return part;
      case "input_audio":
        requireCapability(capabilities, "audio_input", index);
        if (!part.input_audio || typeof part.input_audio.data !== "string" || typeof part.input_audio.format !== "string" || !part.input_audio.data.trim()) throw new AipMediaRuntimeError(`contentParts[${index}].input_audio.data and format are required`);
        if (part.input_audio.data.length > MAX_AUDIO_BASE64_LENGTH) throw new AipMediaRuntimeError(`contentParts[${index}] audio is too large`, 413);
        if (!/^[A-Za-z0-9.+_-]+$/.test(part.input_audio.format)) throw new AipMediaRuntimeError(`contentParts[${index}].input_audio.format is invalid`);
        return part;
      case "audio_url":
        requireCapability(capabilities, "audio_input", index);
        if (!part.audio_url || typeof part.audio_url.url !== "string") throw new AipMediaRuntimeError(`contentParts[${index}].audio_url.url is required`);
        validateUrl(part.audio_url.url, index);
        return part;
      case "video_url":
        requireCapability(capabilities, "video", index);
        if (!part.video_url || typeof part.video_url.url !== "string") throw new AipMediaRuntimeError(`contentParts[${index}].video_url.url is required`);
        validateVideoUrl(part.video_url.url, index);
        return part;
      default:
        throw new AipMediaRuntimeError(`contentParts[${index}] has an unsupported type`);
    }
  });
}

export interface AipSpeechRuntimeOptions {
  appRoot: string;
  storage?: PlatformStorageOptions;
  persistence?: PlatformPersistenceService;
  modelResources?: Pick<PlatformModelResourceRegistryService,"registry">;
  actor?: AipCredentialActor;
  modelAccess?: AipModelAccessContext;
  tenant: PlatformTenantScope;
  blobStore?: PlatformBlobStore;
  signal?: AbortSignal;
  metadata?: Record<string, unknown>;
  /** Native owner adds current source/lease policy; never supplied by request JSON. */
  authorizeArtifact?: () => Promise<void>;
  /** Called only after the provider returned a verified complete audio response, before storage. */
  onProviderSettled?: () => Promise<void>;
}

export async function synthesizeAipSpeechArtifact(
  input: string,
  request: AipSpeechSynthesisRequest,
  options: AipSpeechRuntimeOptions
): Promise<AipMediaArtifact> {
  const resolution = await createAipSpeechProviderConfig({
    appRoot: options.appRoot,
    storage: options.storage,
    persistence: options.persistence,
    modelResources: options.modelResources,
    modelId: request.modelId,
    actor: options.actor,
    modelAccess: options.modelAccess,
    tenant: options.tenant,
    enforceAccess: true
  });
  const blobStore = options.blobStore ?? createPlatformBlobStore(options.appRoot,options.storage);
  if (!blobStore.writeStream) throw new AipMediaRuntimeError("Speech requires atomic streamed artifact publication.",501);
  const authorize = async () => {
    options.signal?.throwIfAborted();
    await resolution.config.authorizeRequest?.();
    await options.authorizeArtifact?.();
    options.signal?.throwIfAborted();
  };
  await authorize();
  const result = await requestAipSpeech(resolution.config, input, {
    voice: request.voice,
    responseFormat: request.responseFormat,
    speed: request.speed,
    signal: options.signal
  });
  await options.onProviderSettled?.();
  await authorize();
  const stored = await blobStore.writeStream({
    collection: "aip-media",
    content: (async function* () {yield Buffer.from(result.audio);})(),
    validateBeforePublish: authorize,
    fileName: `speech.${result.responseFormat}`,
    mediaType: result.contentType,
    metadata: {
      kind: "audio",
      model: result.model,
      voice: result.voice,
      responseFormat: result.responseFormat,
      ...(options.metadata ?? {})
    }
  });
  await authorize();
  return {
    kind: "audio",
    blobRef: stored.blobRef,
    contentType: result.contentType,
    sizeBytes: stored.sizeBytes,
    sha256: stored.sha256,
    model: result.model,
    voice: result.voice,
    responseFormat: result.responseFormat
  };
}

function requireCapability(capabilities: readonly AipModelCapability[], capability: AipModelCapability, index: number): void {
  if (capabilities.includes(capability)) return;
  throw new AipMediaRuntimeError(`contentParts[${index}] requires the selected LLM capability: ${capability}`, 409);
}

function validateUrl(value: string, index: number, maxLength = MAX_URL_LENGTH): void {
  if (!value.trim()) throw new AipMediaRuntimeError(`contentParts[${index}] URL is required`);
  if (value.length > maxLength) throw new AipMediaRuntimeError(`contentParts[${index}] URL is too large`, 413);
  if (!/^(https?:|data:)/i.test(value)) throw new AipMediaRuntimeError(`contentParts[${index}] URL must use http, https, or data`);
}

function validateVideoUrl(value: string, index: number): void {
  if (!value.trim()) throw new AipMediaRuntimeError(`contentParts[${index}] URL is required`);
  if (/^data:/i.test(value)) {
    if (!/^data:video\/[a-z0-9.+-]+;base64,/i.test(value)) {
      throw new AipMediaRuntimeError(`contentParts[${index}] video data URL is invalid`);
    }
    if (value.length > MAX_VIDEO_DATA_URL_LENGTH) {
      throw new AipMediaRuntimeError(`contentParts[${index}] video is too large`, 413);
    }
    return;
  }
  validateUrl(value, index);
}
