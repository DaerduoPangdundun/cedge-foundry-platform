export function mapLogicDefinitionText(value: unknown, fallback: string): string {
  if (typeof value === "string" && value.trim()) return value.trim();
  if (value && typeof value === "object" && !Array.isArray(value)) {
    const localized = Object.values(value as Record<string, unknown>)
      .find((candidate) => typeof candidate === "string" && candidate.trim());
    if (typeof localized === "string") return localized.trim();
  }
  return fallback;
}
