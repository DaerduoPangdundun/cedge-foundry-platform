import type { MachineryConformanceAvailability } from "#shared/machinery";

export type MachineryDataClass = "licensed" | "public" | "synthetic" | "mixed" | "unknown";

/**
 * Mirrors the platform contract: conformance filtering is opt-in, but it is
 * unavailable when the server reports that the governed Process Log exceeds
 * the supported interactive limit.
 */
export function effectiveMachineryConformanceFiltering(
  requested: boolean,
  conformance: Pick<MachineryConformanceAvailability, "enabled"> | null | undefined,
): boolean {
  return requested && (conformance?.enabled ?? true);
}

/** Read the authoritative data classification attached to the Machinery resource. */
export function machineryDataClassFromMetadata(metadata: unknown): MachineryDataClass {
  if (!metadata || typeof metadata !== "object" || Array.isArray(metadata)) return "unknown";
  const value = (metadata as Record<string, unknown>).dataClass;
  return value === "licensed" || value === "public" || value === "synthetic" || value === "mixed"
    ? value
    : "unknown";
}
