import assert from "node:assert/strict";
import test from "node:test";

import {
  DEFAULT_EVIDENCE_CLOCK_SKEW_TOLERANCE_MS,
  normalizeEvidenceAge
} from "./platform_time_evidence.mjs";

test("evidence age preserves past age and bounded future clock skew", () => {
  const observedAt = "2026-08-10T05:00:00.000Z";
  const past = normalizeEvidenceAge("2026-08-10T04:00:00.000Z", observedAt);
  assert.equal(past.ageMs, 60 * 60 * 1000);
  assert.equal(past.futureSkewMs, 0);
  assert.equal(past.clockSkewCompliant, true);

  const tolerated = normalizeEvidenceAge("2026-08-10T05:04:00.000Z", observedAt);
  assert.equal(tolerated.ageMs, 0);
  assert.equal(tolerated.futureSkewMs, 4 * 60 * 1000);
  assert.equal(tolerated.clockSkewCompliant, true);

  const future = normalizeEvidenceAge("2026-08-10T09:00:00.000Z", observedAt);
  assert.equal(future.rawAgeMs, -4 * 60 * 60 * 1000);
  assert.equal(future.futureSkewMs, 4 * 60 * 60 * 1000);
  assert.equal(future.clockSkewToleranceMs, DEFAULT_EVIDENCE_CLOCK_SKEW_TOLERANCE_MS);
  assert.equal(future.clockSkewCompliant, false);
});

test("invalid evidence timestamps fail closed", () => {
  const invalid = normalizeEvidenceAge("not-a-time", "2026-08-10T05:00:00.000Z");
  assert.equal(invalid.valid, false);
  assert.equal(invalid.clockSkewCompliant, false);
});
