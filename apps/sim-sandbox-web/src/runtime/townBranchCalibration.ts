import type { TownBranchHistoryEntry, TownRecommendationPreview } from "./townSimulationTypes";

export interface TownBranchCalibrationSummary {
  readonly averageError: number;
  readonly bias: "balanced" | "conservative" | "optimistic" | "unknown";
  readonly explanation: string;
  readonly maxAbsError: number;
  readonly nextAction: string;
  readonly sampleCount: number;
  readonly verdict: "calibrated" | "drifting" | "unknown";
  readonly worstEntryId?: string;
  readonly worstEntryTitle?: string;
  readonly worstError: number;
}

export function summarizeTownBranchCalibration(
  history: readonly TownBranchHistoryEntry[]
): TownBranchCalibrationSummary {
  const samples = history
    .filter((entry) => entry.previewStressDelta !== undefined)
    .map((entry) => ({
      entry,
      error: round(entry.stressDelta - entry.previewStressDelta!)
    }));

  if (!samples.length) {
    return {
      averageError: 0,
      bias: "unknown",
      explanation: "No dry-run stress samples yet.",
      maxAbsError: 0,
      nextAction: "Run a preview-backed action before trusting calibration.",
      sampleCount: 0,
      verdict: "unknown",
      worstError: 0
    };
  }

  const errors = samples.map((sample) => sample.error);
  const averageError = round(errors.reduce((sum, error) => sum + error, 0) / errors.length);
  const worstSample = [...samples].sort((left, right) => Math.abs(right.error) - Math.abs(left.error))[0]!;
  const maxAbsError = round(Math.abs(worstSample.error));
  const bias = biasFor(averageError);

  return {
    averageError,
    bias,
    explanation: explanationFor(maxAbsError, errors.length, bias),
    maxAbsError,
    nextAction: nextActionFor(maxAbsError, bias),
    sampleCount: errors.length,
    verdict: maxAbsError <= 0.08 ? "calibrated" : "drifting",
    worstEntryId: worstSample.entry.id,
    worstEntryTitle: worstSample.entry.actionTitle,
    worstError: worstSample.error
  };
}

export function calibratedPreviewScore(
  preview: TownRecommendationPreview,
  calibration: TownBranchCalibrationSummary
): number {
  if (calibration.bias === "optimistic") {
    return clampScore(preview.score - Math.min(0.25, calibration.maxAbsError));
  }
  if (calibration.bias === "conservative") {
    return clampScore(preview.score + Math.min(0.12, calibration.maxAbsError / 2));
  }
  return preview.score;
}

export function calibratedPreviewVerdict(
  preview: TownRecommendationPreview,
  calibration: TownBranchCalibrationSummary
): TownRecommendationPreview["verdict"] {
  const score = calibratedPreviewScore(preview, calibration);
  if (score >= 0.72) return "strong";
  if (score >= 0.42) return "balanced";
  return "weak";
}

function biasFor(averageError: number): TownBranchCalibrationSummary["bias"] {
  if (averageError > 0.02) return "optimistic";
  if (averageError < -0.02) return "conservative";
  return "balanced";
}

function nextActionFor(maxAbsError: number, bias: TownBranchCalibrationSummary["bias"]): string {
  if (bias === "optimistic") {
    return "Discount dry-run relief before executing another high-impact branch.";
  }
  if (bias === "conservative") {
    return "Dry-runs may be underselling relief; keep comparing before raising intensity.";
  }
  if (maxAbsError <= 0.08) {
    return "Continue comparing dry-runs against executed actions.";
  }
  return "Inspect the largest miss before executing another high-impact branch.";
}

function explanationFor(
  maxAbsError: number,
  sampleCount: number,
  bias: TownBranchCalibrationSummary["bias"]
): string {
  if (bias === "optimistic") {
    return `Dry-run stress relief is optimistic across ${sampleCount} sample${sampleCount === 1 ? "" : "s"}.`;
  }
  if (bias === "conservative") {
    return `Dry-run stress relief is conservative across ${sampleCount} sample${sampleCount === 1 ? "" : "s"}.`;
  }
  if (maxAbsError <= 0.08) {
    return `${sampleCount} preview sample${sampleCount === 1 ? "" : "s"} stayed within stress tolerance.`;
  }
  return `Largest stress miss is ${maxAbsError}, review recent assumptions.`;
}

function round(value: number): number {
  return Math.round(value * 1000) / 1000;
}

function clampScore(value: number): number {
  return round(Math.min(1, Math.max(0, value)));
}
