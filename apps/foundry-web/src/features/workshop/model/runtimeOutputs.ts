function isRuntimeRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function formatRuntimeValue(value: unknown): string {
  if (value === null || value === undefined) return "";
  if (typeof value === "string") return value;
  if (typeof value === "number" || typeof value === "boolean") return String(value);
  try {
    return JSON.stringify(value);
  } catch {
    return String(value);
  }
}

function humanizeRuntimeIdentifier(value: string): string {
  const spaced = value
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .replace(/[_-]+/g, " ")
    .trim();
  if (!spaced) return value;
  return spaced
    .split(/\s+/)
    .map((word) => word ? word[0].toLocaleUpperCase() + word.slice(1) : word)
    .join(" ");
}

export function addRuntimeProperty(target: Record<string, string>, key: string, value: string) {
  const label = humanizeRuntimeIdentifier(key);
  if (!value.trim()) return;
  if (!target[label]) {
    target[label] = value;
    return;
  }
  let suffix = 2;
  while (target[`${label} ${suffix}`]) suffix += 1;
  target[`${label} ${suffix}`] = value;
}

export function flattenRuntimeOutputs(
  value: unknown,
  target: Record<string, string>,
  prefix = ""
) {
  if (isRuntimeRecord(value)) {
    Object.entries(value).forEach(([key, child]) => {
      flattenRuntimeOutputs(child, target, prefix ? `${prefix} ${key}` : key);
    });
    return;
  }
  if (prefix) addRuntimeProperty(target, prefix, formatRuntimeValue(value));
}

export function safeVariableIdSegment(value: string): string {
  return value.replace(/[^a-z0-9]/gi, "-").replace(/^-+|-+$/g, "").toLowerCase() || "widget";
}
