// Public AIP control API; implementation modules depend on concrete responsibility owners.
export { AipControlSettingsError } from "./aip_control_errors.js";
export type { AipModelAccessContext } from "./aip_model_access.js";
export type { AipLlmProviderConfigResolution, AipEmbeddingProviderConfig, AipEmbeddingProviderConfigResolution, AipSpeechProviderConfig, AipSpeechProviderConfigResolution, AipSpeechRequestOptions, AipSpeechResult, AipLlmProviderConfigOptions, AipLlmConfiguredOptions, AipCredentialActor, AipModelCredentialWriteResult, AipProviderCredentialWriteResult, AipProviderCredentialWriteOptions, AipControlSettingsWriteOptions, PreparedAipControlSettingsWrite, AipModelCredentialListOptions } from "./contracts/aip_control_contracts.js";
export { createAipControlService } from "./service/aip_control_service.js";
export { defaultAipControlSettings, normalizeAipControlSettings } from "./settings/aip_control_normalization.js";
export { readAipControlSettings, writeAipControlSettings, prepareAipControlSettingsWrite } from "./settings/aip_control_settings.js";
export { writeAipModelCredential, writeAipProviderCredential, listAipModelCredentials, deleteAipModelCredential } from "./credentials/aip_control_credentials.js";
export { buildEffectiveAipControlSettings, selectAipRegisteredModel } from "./models/aip_model_selection.js";
export { resolveAipDefaultModelId, resolveAipDefaultEmbeddingModelId, resolveAipDefaultSpeechModelId } from "./models/aip_model_registry.js";
export { createAipLlmProviderConfig, isAipLlmConfigured, createAipEmbeddingProviderConfig, createAipSpeechProviderConfig } from "./providers/aip_provider_config.js";
export { registeredEmbeddingModelEndpoint } from "./providers/aip_provider_endpoints.js";
export { testAipLlmConnection } from "./probes/aip_connection_probes.js";
export { AIP_EMBEDDING_MAX_RESPONSE_BYTES, AIP_SPEECH_AUDIO_MAX_RESPONSE_BYTES, AIP_SPEECH_JSON_MAX_RESPONSE_BYTES } from "./transport/aip_provider_response.js";
export { requestAipEmbedding } from "./transport/aip_embedding_request.js";
export { requestAipSpeech } from "./transport/aip_speech_request.js";
