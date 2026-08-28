export type GothamStatusIntent = "none" | "success" | "warning" | "danger";

const DANGER_STATUSES = new Set(["failed", "failure", "rejected", "blocked", "error", "unavailable"]);
const SUCCESS_STATUSES = new Set(["success", "succeeded", "completed", "complete", "executed", "approved", "ready", "available"]);
const WARNING_STATUSES = new Set(["pending", "draft", "in_review", "degraded", "declared", "queued", "running"]);

export function gothamOperationalStatusIntent(status: string): GothamStatusIntent {
  const normalizedStatus = normalizeStatus(status);
  if (DANGER_STATUSES.has(normalizedStatus)) return "danger";
  if (SUCCESS_STATUSES.has(normalizedStatus)) return "success";
  if (WARNING_STATUSES.has(normalizedStatus)) return "warning";
  return "none";
}

export function gothamRiskIntent(risk: string): GothamStatusIntent {
  const normalizedRisk = normalizeStatus(risk);
  if (normalizedRisk === "high" || normalizedRisk === "critical") return "danger";
  if (normalizedRisk === "medium") return "warning";
  return "none";
}

function normalizeStatus(value: string): string {
  return value.trim().toLowerCase().replace(/[\s-]+/g, "_");
}
