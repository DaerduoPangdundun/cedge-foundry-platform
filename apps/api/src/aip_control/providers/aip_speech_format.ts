import type { AipSpeechModelOptions, AipSpeechResponseFormat } from "#shared/aip-control";
import { finiteNumber } from "../aip_control_model_normalization.js";
import { requiredString } from "../validation/aip_control_values.js";

const DEFAULT_SPEECH_RESPONSE_FORMAT: AipSpeechResponseFormat = "wav";

export function speechStyleInstruction(speed: number): string {
  return speed === 1
    ? "Read the supplied text naturally and clearly."
    : `Read the supplied text naturally and clearly at approximately ${speed}x speed.`;
}

export function normalizeSpeechResponseFormat(value: unknown): AipSpeechResponseFormat {
  switch (value) {
    case "mp3":
    case "opus":
    case "aac":
    case "flac":
    case "wav":
    case "pcm":
      return value;
    default:
      return DEFAULT_SPEECH_RESPONSE_FORMAT;
  }
}

export function normalizeSpeechModelOptions(value: unknown): AipSpeechModelOptions {
  const raw = value && typeof value === "object" ? value as Partial<AipSpeechModelOptions> : {};
  return {
    defaultVoice: requiredString(raw.defaultVoice, "speech.defaultVoice"),
    responseFormat: normalizeSpeechResponseFormat(raw.responseFormat),
    speed: speechSpeed(raw.speed)
  };
}

export function speechSpeed(value: unknown): number {
  const speed = finiteNumber(value);
  return speed !== undefined && speed >= 0.25 && speed <= 4 ? speed : 1;
}

export function audioContentType(format: AipSpeechResponseFormat): string {
  switch (format) {
    case "mp3": return "audio/mpeg";
    case "opus": return "audio/opus";
    case "aac": return "audio/aac";
    case "flac": return "audio/flac";
    case "pcm": return "audio/pcm";
    case "wav": return "audio/wav";
  }
}

export function audioAcceptHeader(format: AipSpeechResponseFormat): string {
  return `${audioContentType(format)}, application/octet-stream;q=0.8`;
}
