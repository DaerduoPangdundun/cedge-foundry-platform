import type { AipControlSettings, AipRegisteredModelKind, AipRegisteredModel } from "#shared/aip-control";
import { cleanOptionalString } from "../aip_control_model_normalization.js";
import { AipControlSettingsError } from "../aip_control_errors.js";
import { providerConnectionForModel } from "../credentials/aip_credential_policy.js";
import { normalizedApiPath } from "../validation/aip_control_values.js";
import type { AipEmbeddingProviderConfig } from "../contracts/aip_control_contracts.js";

export function requiredRegisteredModelApiBase(
  settings: AipControlSettings,
  selectedModel: AipRegisteredModel,
  kind: AipRegisteredModelKind
): string {
  const apiBase = (cleanOptionalString(selectedModel.apiBase)
    ?? cleanOptionalString(providerConnectionForModel(settings, selectedModel)?.apiBase))?.replace(/\/$/, "");
  if (!apiBase) {
    throw new AipControlSettingsError(`AIP ${kind} model is missing API base: ${selectedModel.id}`, 409);
  }
  return requiredAbsoluteHttpApiBase(apiBase, `AIP ${kind} model API base: ${selectedModel.id}`, 409);
}

export function validateAipControlApiBases(settings: AipControlSettings): void {
  for (const [index, connection] of settings.providerConnections.entries()) {
    if (connection.apiBase) {
      requiredAbsoluteHttpApiBase(connection.apiBase, `providerConnections[${index}].apiBase`);
    }
  }
  for (const [index, model] of settings.registeredModels.entries()) {
    if (model.apiBase) {
      requiredAbsoluteHttpApiBase(model.apiBase, `registeredModels[${index}].apiBase`);
    }
  }
}

function requiredAbsoluteHttpApiBase(value: string, field: string, status = 400): string {
  const base = value.replace(/\/$/, "");
  try {
    const parsed = new URL(base);
    if ((parsed.protocol === "http:" || parsed.protocol === "https:") && parsed.hostname) {
      return base;
    }
  } catch {
    // Report the same governed validation error for malformed and relative URLs.
  }
  throw new AipControlSettingsError(`${field} must be an absolute HTTP(S) URL`, status);
}

export function registeredEmbeddingModelEndpoint(settings: AipControlSettings, model: AipRegisteredModel): string | undefined {
  if (model.kind !== "embedding") return undefined;
  return embeddingEndpoint({apiBase: requiredRegisteredModelApiBase(settings, model, "embedding"), apiPath: normalizedApiPath(model.apiPath)});
}

export function embeddingEndpoint(config: Pick<AipEmbeddingProviderConfig, "apiBase" | "apiPath">): string {
  const base = config.apiBase.replace(/\/$/, "");
  return `${base}${normalizedApiPath(config.apiPath)}`;
}
