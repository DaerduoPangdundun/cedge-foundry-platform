import { ensureDirectConnectionForLocalModelEndpoint } from "#agent";
import { cleanOptionalString } from "../aip_control_model_normalization.js";
import { AipControlSettingsError } from "../aip_control_errors.js";
import type { AipSpeechProviderConfig, AipSpeechRequestOptions, AipSpeechResult } from "../contracts/aip_control_contracts.js";
import { normalizeSpeechResponseFormat, speechSpeed, audioAcceptHeader, speechStyleInstruction, audioContentType } from "../providers/aip_speech_format.js";
import { normalizedApiPath } from "../validation/aip_control_values.js";
import { applyAipApiKeyHeader, readAipResponseText, AIP_ERROR_MAX_RESPONSE_BYTES, AIP_SPEECH_JSON_MAX_RESPONSE_BYTES, readAipResponseBytes, AIP_SPEECH_AUDIO_MAX_RESPONSE_BYTES } from "./aip_provider_response.js";

export async function requestAipSpeech(
  config: AipSpeechProviderConfig,
  input: string,
  options: AipSpeechRequestOptions = {}
): Promise<AipSpeechResult> {
  const normalizedInput = cleanOptionalString(input);
  if (!normalizedInput) {
    throw new AipControlSettingsError("Speech input is required");
  }
  const responseFormat = normalizeSpeechResponseFormat(options.responseFormat ?? config.responseFormat);
  const voice = cleanOptionalString(options.voice) ?? config.defaultVoice;
  const speed = speechSpeed(options.speed ?? config.speed);
  const chatCompletionsSpeech = config.provider === "openai_mimo";
  const endpoint = `${config.apiBase.replace(/\/$/, "")}${normalizedApiPath(config.apiPath)}`;
  ensureDirectConnectionForLocalModelEndpoint(endpoint);
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    ...(!chatCompletionsSpeech ? { Accept: audioAcceptHeader(responseFormat) } : {})
  };
  applyAipApiKeyHeader(headers, config.apiKey, config.authMode);
  if (!config.apiKey && config.authMode !== "none") {
    throw new AipControlSettingsError(`Missing API key for ${config.provider}`, 409);
  }
  const controller = new AbortController();
  const abortFromCaller = () => controller.abort(options.signal?.reason);
  if (options.signal?.aborted) controller.abort(options.signal.reason);
  options.signal?.addEventListener("abort", abortFromCaller, { once: true });
  const timer = setTimeout(() => controller.abort(), config.timeoutMs);
  try {
    await config.authorizeRequest?.();
    const response = await fetch(endpoint, {
      method: "POST",
      headers,
      body: JSON.stringify(chatCompletionsSpeech
        ? {
            model: config.model,
            messages: [{
              role: "user",
              content: speechStyleInstruction(speed)
            }, {
              role: "assistant",
              content: normalizedInput
            }],
            audio: {
              format: responseFormat,
              voice
            }
          }
        : {
            model: config.model,
            input: normalizedInput,
            voice,
            speed,
            response_format: responseFormat
          }),
      redirect: "error",
      signal: controller.signal
    });
    if (!response.ok) {
      const errorBody = (await readAipResponseText(response, AIP_ERROR_MAX_RESPONSE_BYTES, "Speech provider error response")).slice(0, 500);
      throw new AipControlSettingsError(`Speech provider returned ${response.status}: ${errorBody}`, response.status);
    }
    if (chatCompletionsSpeech) {
      const payload = JSON.parse(await readAipResponseText(response, AIP_SPEECH_JSON_MAX_RESPONSE_BYTES, "Speech provider JSON response")) as unknown;
      const audio = chatCompletionSpeechAudio(payload);
      await config.authorizeRequest?.();
      return {
        audio,
        contentType: audioContentType(responseFormat),
        model: config.model,
        voice,
        responseFormat
      };
    }
    const audio = await readAipResponseBytes(response, AIP_SPEECH_AUDIO_MAX_RESPONSE_BYTES, "Speech provider audio response");
    await config.authorizeRequest?.();
    return {
      audio,
      contentType: response.headers.get("content-type")?.split(";")[0]?.trim() || audioContentType(responseFormat),
      model: config.model,
      voice,
      responseFormat
    };
  } finally {
    clearTimeout(timer);
    options.signal?.removeEventListener("abort", abortFromCaller);
  }
}

function chatCompletionSpeechAudio(payload: unknown): Uint8Array {
  const choices = payload && typeof payload === "object" && Array.isArray((payload as { choices?: unknown }).choices)
    ? (payload as { choices: unknown[] }).choices
    : [];
  const first = choices[0];
  const message = first && typeof first === "object" ? (first as { message?: unknown }).message : null;
  const audio = message && typeof message === "object" ? (message as { audio?: unknown }).audio : null;
  const data = audio && typeof audio === "object" ? (audio as { data?: unknown }).data : null;
  if (typeof data !== "string" || !data.trim()) {
    throw new AipControlSettingsError("Speech chat completion response must include choices[0].message.audio.data", 502);
  }
  const base64 = data.includes(",") && /^data:/i.test(data) ? data.slice(data.indexOf(",") + 1) : data;
  const decoded = Buffer.from(base64, "base64");
  if (!decoded.byteLength) {
    throw new AipControlSettingsError("Speech chat completion returned empty audio data", 502);
  }
  return new Uint8Array(decoded);
}
