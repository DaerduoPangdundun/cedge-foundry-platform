import { createHash } from "node:crypto";

export function simulationProfileParametersHash(parameters: Record<string, unknown>): string {
  const payload = JSON.stringify(stableValue(parameters));
  return `sha256:${createHash("sha256").update(payload).digest("hex")}`;
}

function stableValue(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(stableValue);
  if (!value || typeof value !== "object") return value;
  return Object.fromEntries(
    Object.entries(value as Record<string, unknown>)
      .sort(([left], [right]) => left.localeCompare(right))
      .map(([key, nested]) => [key, stableValue(nested)])
  );
}
