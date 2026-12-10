import {readAipControlSettings} from "../../aip_control/aip_control.js";
import {createAipModelAccessAuthority} from "../../aip_control/aip_model_access.js";
import {readPlatformModelAccessContext} from "../model-resources/platform_model_access_context.js";
import {platformOperationAuthorityDigest as hash, resolvePlatformOperationProjectAuthority} from "../operations/platform_operation_project_authority.js";
import {PlatformOperationError, type PlatformOperationContext} from "../operations/platform_operation_registry.js";
import type {MediaModelInput, PlatformMediaServiceOptions, PublicSpeechModel} from "./platform_media_contract.js";

export const mediaError = (message = "Media or its current authority is unavailable.", status = 403): never => {
  throw new PlatformOperationError("media_unavailable", message, status);
};
export async function mediaProjectAuthority(options: PlatformMediaServiceOptions, context: PlatformOperationContext, write = false) {
  context.signal?.throwIfAborted();
  if (context.access.resourceId || context.access.resourceType || write && (context.access.mode !== "use" || context.access.principal?.source !== "verified_session")) return mediaError();
  return resolvePlatformOperationProjectAuthority(options, context, {mode: write ? "write" : "read",
    allowedPrincipalSources: write ? ["verified_session"] : ["verified_session", "api_key", "mcp_oauth"]});
}
export async function mediaModels(options: PlatformMediaServiceOptions, context: PlatformOperationContext) {
  await mediaProjectAuthority(options, context);
  const modelAccess = readPlatformModelAccessContext(context.access);
  if (!modelAccess) return mediaError("Verified original model credential is required.");
  const settings = await readAipControlSettings(options.appRoot, options.storage, options.persistence, options.modelResources?.(), context);
  const authority = createAipModelAccessAuthority(context, modelAccess), items: PublicSpeechModel[] = [];
  if (settings.registeredModels.length > 1024) return mediaError("The model catalog exceeds its bounded native limit.", 503);
  for (const model of settings.registeredModels) {
    if (model.kind !== "speech" || model.status !== "enabled") continue;
    const provider = settings.providerConnections.find(provider => provider.id === model.providerConnectionId);
    try {await authority.validate({settings, model, provider}, model.id, "speech");}
    catch (error) {if ([403,409,503].includes((error as {status?: number}).status ?? 0)) continue; throw error;}
    const modelRevision = hash({model, provider, aipEnabled: settings.aipEnabled, policy: settings.registeredModelAccess});
    if(items.length>=100||model.id.length>128||model.displayName.length>200)return mediaError("The visible speech catalog exceeds its bounded public contract.",503);
    items.push({modelId: model.id, modelRevision, displayName: model.displayName, kind: "speech", formats: ["mp3","opus","aac","flac","wav","pcm"]});
  }
  await mediaProjectAuthority(options, context);
  return {items, catalogSha256: hash(items)};
}
export async function mediaModel(options: PlatformMediaServiceOptions, input: MediaModelInput, context: PlatformOperationContext): Promise<PublicSpeechModel> {
  const model = (await mediaModels(options, context)).items.find(model => model.modelId === input.modelId);
  if (!model) return mediaError("The selected speech model is unavailable.", 404);
  if (input.modelRevision !== undefined && input.modelRevision !== model.modelRevision) return mediaError("The speech model changed; refresh its current revision.", 409);
  return model;
}
