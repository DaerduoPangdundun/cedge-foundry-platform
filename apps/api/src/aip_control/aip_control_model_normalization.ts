import type {
  AipModelCapability,
  AipRegisteredModel,
  AipRegisteredModelKind,
  AipRegisteredModelStatus
} from "#shared/aip-control";

export const AIP_MODEL_ID_RE = /^[A-Za-z0-9_.:-]+$/;

export function normalizeModelStatus(status: unknown): AipRegisteredModelStatus {
  return status === "disabled" ? "disabled" : "enabled";
}

export function normalizeCapabilities(capabilities: unknown, kind: AipRegisteredModelKind): AipModelCapability[] {
  const allowed = new Set<AipModelCapability>([
    "chat",
    "tools",
    "vision",
    "audio_input",
    "audio_output",
    "video",
    "speech_synthesis",
    "reasoning",
    "embeddings"
  ]);
  const values = normalizeStringList(capabilities).filter((item): item is AipModelCapability =>
    allowed.has(item as AipModelCapability)
  );
  if (kind === "embedding") return ["embeddings"];
  if (kind === "speech") return ["speech_synthesis"];
  const withRequired: AipModelCapability[] = values.includes("chat") ? values : ["chat", ...values];
  return [...new Set(withRequired.filter((capability) => capability !== "embeddings"))];
}

export function normalizeModelPricing(value: unknown): AipRegisteredModel["pricing"] | undefined {
  if (!value || typeof value !== "object") return undefined;
  const raw = value as Partial<NonNullable<AipRegisteredModel["pricing"]>>;
  const inputUsdPerMillionTokens = positiveFiniteNumber(raw.inputUsdPerMillionTokens);
  const outputUsdPerMillionTokens = positiveFiniteNumber(raw.outputUsdPerMillionTokens);
  if (inputUsdPerMillionTokens === undefined && outputUsdPerMillionTokens === undefined) return undefined;
  return {
    currency: "USD",
    ...(inputUsdPerMillionTokens !== undefined ? { inputUsdPerMillionTokens } : {}),
    ...(outputUsdPerMillionTokens !== undefined ? { outputUsdPerMillionTokens } : {})
  };
}

export function normalizeModelRateLimits(value: unknown): AipRegisteredModel["rateLimits"] | undefined {
  if (!value || typeof value !== "object") return undefined;
  const raw = value as Partial<NonNullable<AipRegisteredModel["rateLimits"]>>;
  const requestsPerMinute = positiveInteger(raw.requestsPerMinute);
  const tokensPerMinute = positiveInteger(raw.tokensPerMinute);
  const concurrentRequests = positiveInteger(raw.concurrentRequests);
  const estimatedCostUsdPerHour = positiveFiniteNumber(raw.estimatedCostUsdPerHour);
  const estimatedCostUsdPerDay = positiveFiniteNumber(raw.estimatedCostUsdPerDay);
  const estimatedCostUsdPerMonth = positiveFiniteNumber(raw.estimatedCostUsdPerMonth);
  const userEstimatedCostUsdPerDay = positiveFiniteNumber(raw.userEstimatedCostUsdPerDay);
  const userEstimatedCostUsdPerMonth = positiveFiniteNumber(raw.userEstimatedCostUsdPerMonth);
  const teamEstimatedCostUsdPerDay = positiveFiniteNumber(raw.teamEstimatedCostUsdPerDay);
  const teamEstimatedCostUsdPerMonth = positiveFiniteNumber(raw.teamEstimatedCostUsdPerMonth);
  const organizationEstimatedCostUsdPerDay = positiveFiniteNumber(raw.organizationEstimatedCostUsdPerDay);
  const organizationEstimatedCostUsdPerMonth = positiveFiniteNumber(raw.organizationEstimatedCostUsdPerMonth);
  if ([
    requestsPerMinute,
    tokensPerMinute,
    concurrentRequests,
    estimatedCostUsdPerHour,
    estimatedCostUsdPerDay,
    estimatedCostUsdPerMonth,
    userEstimatedCostUsdPerDay,
    userEstimatedCostUsdPerMonth,
    teamEstimatedCostUsdPerDay,
    teamEstimatedCostUsdPerMonth,
    organizationEstimatedCostUsdPerDay,
    organizationEstimatedCostUsdPerMonth
  ].every((item) => item === undefined)) return undefined;
  return {
    ...(requestsPerMinute !== undefined ? { requestsPerMinute } : {}),
    ...(tokensPerMinute !== undefined ? { tokensPerMinute } : {}),
    ...(concurrentRequests !== undefined ? { concurrentRequests } : {}),
    ...(estimatedCostUsdPerHour !== undefined ? { estimatedCostUsdPerHour } : {}),
    ...(estimatedCostUsdPerDay !== undefined ? { estimatedCostUsdPerDay } : {}),
    ...(estimatedCostUsdPerMonth !== undefined ? { estimatedCostUsdPerMonth } : {}),
    ...(userEstimatedCostUsdPerDay !== undefined ? { userEstimatedCostUsdPerDay } : {}),
    ...(userEstimatedCostUsdPerMonth !== undefined ? { userEstimatedCostUsdPerMonth } : {}),
    ...(teamEstimatedCostUsdPerDay !== undefined ? { teamEstimatedCostUsdPerDay } : {}),
    ...(teamEstimatedCostUsdPerMonth !== undefined ? { teamEstimatedCostUsdPerMonth } : {}),
    ...(organizationEstimatedCostUsdPerDay !== undefined ? { organizationEstimatedCostUsdPerDay } : {}),
    ...(organizationEstimatedCostUsdPerMonth !== undefined ? { organizationEstimatedCostUsdPerMonth } : {})
  };
}

export function normalizeStringList(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return [...new Set(value.map((item) => cleanOptionalString(item)).filter((item): item is string => Boolean(item)))];
}

export function normalizeModelId(id: string | undefined, model: string): string {
  const candidate = cleanOptionalString(id) ?? model;
  if (AIP_MODEL_ID_RE.test(candidate)) return candidate;
  const fallback = candidate.replace(/[^A-Za-z0-9_.:-]+/g, "-").replace(/^-+|-+$/g, "");
  return fallback || `model-${Date.now()}`;
}

export function displayNameFromModel(model: string): string {
  return model
    .split(/[-_.:]+/g)
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(" ");
}

export function cleanOptionalString(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
}

export function positiveInteger(value: unknown): number | undefined {
  const number = Number(value);
  return Number.isInteger(number) && number > 0 ? number : undefined;
}

export function finiteNumber(value: unknown): number | undefined {
  const number = Number(value);
  return Number.isFinite(number) ? number : undefined;
}

function positiveFiniteNumber(value: unknown): number | undefined {
  const number = finiteNumber(value);
  return number !== undefined && number > 0 ? number : undefined;
}

export function numberFromEnv(name: string, fallback: number): number {
  const raw = process.env[name];
  if (!raw) return fallback;
  const value = Number(raw);
  return Number.isFinite(value) ? value : fallback;
}
