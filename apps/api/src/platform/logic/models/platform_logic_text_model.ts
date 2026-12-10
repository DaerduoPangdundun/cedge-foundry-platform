export type LogicLocalizedText = string | {
  default?: string;
  translations?: Record<string, string>;
};

export function defaultLogicText(value: LogicLocalizedText | null | undefined, fallback = ""): string {
  if (typeof value === "string") return value.trim() || fallback;
  return value?.default?.trim() || Object.values(value?.translations ?? {}).find((text) => text.trim()) || fallback;
}

export function firstTextValue(executionContext: Record<string, unknown>, input: Record<string, unknown>): string {
  for (const key of ["reportText", "query", "target"]) {
    const value = executionContext[key] ?? input[key];
    if (typeof value === "string" && value.trim()) return value.trim();
  }
  for (const value of [...Object.values(executionContext), ...Object.values(input)]) {
    if (typeof value === "string" && value.trim()) return value.trim();
  }
  return "";
}

export function stringValue(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}
