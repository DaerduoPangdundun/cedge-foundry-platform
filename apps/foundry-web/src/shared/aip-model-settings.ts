import type { AipControlSettingsResponse } from "./types";

export const PLATFORM_LLM_RUNTIME_DEFAULT_MODEL = "runtime-default";

export function effectivePlatformLlmModelOptions(modelOptions: readonly string[] | undefined): string[] {
  return [...new Set(modelOptions?.map((model) => model.trim()).filter(Boolean) ?? [])];
}

export function platformDefaultLlmModel(
  aipControl: AipControlSettingsResponse | null | undefined
): string {
  return aipControl?.effective.defaultChatModel?.trim() || "";
}

export function normalizePlatformLlmModel(
  model: string | undefined,
  modelOptions: readonly string[] = []
): string {
  const value = model?.trim();
  const options = effectivePlatformLlmModelOptions(modelOptions);
  return value && options.includes(value)
    ? value
    : options[0] ?? "";
}
