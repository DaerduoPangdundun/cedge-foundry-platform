export const DEFAULT_EVIDENCE_CLOCK_SKEW_TOLERANCE_MS = 5 * 60 * 1000;

function timestampMs(value) {
  if (value instanceof Date) return value.getTime();
  if (typeof value === "number") return value;
  return Date.parse(value ?? "");
}

export function normalizeEvidenceAge(evidenceAt, observedAt, options = {}) {
  const evidenceAtMs = timestampMs(evidenceAt);
  const observedAtMs = timestampMs(observedAt);
  const clockSkewToleranceMs = Number.isFinite(Number(options.clockSkewToleranceMs))
    ? Math.max(0, Number(options.clockSkewToleranceMs))
    : DEFAULT_EVIDENCE_CLOCK_SKEW_TOLERANCE_MS;
  if (!Number.isFinite(evidenceAtMs) || !Number.isFinite(observedAtMs)) {
    return {
      valid: false,
      clockSkewToleranceMs,
      clockSkewCompliant: false
    };
  }
  const rawAgeMs = observedAtMs - evidenceAtMs;
  const ageMs = Math.max(0, rawAgeMs);
  const futureSkewMs = Math.max(0, -rawAgeMs);
  return {
    valid: true,
    evidenceAt: new Date(evidenceAtMs).toISOString(),
    observedAt: new Date(observedAtMs).toISOString(),
    rawAgeMs,
    ageMs,
    futureSkewMs,
    clockSkewToleranceMs,
    clockSkewCompliant: futureSkewMs <= clockSkewToleranceMs
  };
}
