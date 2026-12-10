import type {ResourceManagementProjectProjection} from "./resource_management_projection_contract.js";
import {aipUsageSummary, usageCostSummary} from "./platform_resource_management.js";
/** Preserve native list response envelopes while withholding non-project and control-plane dimensions. */
export function resourceManagementLegacyProjectResponse(projection: ResourceManagementProjectProjection, url: URL): unknown {
  const generatedAt = new Date().toISOString(), limit = Math.max(1, Math.min(500, Number(url.searchParams.get("limit")) || 200));
  const usage = projection.usage.filter(row => (!url.searchParams.get("resourceId") || row.resourceId === url.searchParams.get("resourceId")) && (!url.searchParams.get("metric") || row.metric === url.searchParams.get("metric")));
  const aip = projection.aipUsage.filter(row => (!url.searchParams.get("resourceId") || row.resourceId === url.searchParams.get("resourceId")) && (!url.searchParams.get("modelId") || row.modelId === url.searchParams.get("modelId")) && (!url.searchParams.get("userId") || row.userId === url.searchParams.get("userId")));
  const usageCost = usageCostSummary(usage, limit), aipUsage = aipUsageSummary(aip, limit);
  const budgets = {status: "connected", generatedAt, totalAmount: projection.budgets.reduce((sum, row) => sum + row.amount, 0), currentSpend: projection.budgets.reduce((sum, row) => sum + row.currentSpend, 0), budgetsAtRisk: projection.budgets.filter(row => row.status !== "ok").length, budgets: projection.budgets};
  const resourceQueues = {status: "connected", queues: projection.queues}, anomalyDetection = {status: "missing", generatedAt, activeDetectorCount: 0, recentAnomalyCount: 0, detectors: []};
  if (url.pathname.endsWith("/aip-usage")) return aipUsage;
  if (url.pathname.endsWith("/usage")) return usageCost;
  if (url.pathname.endsWith("/budgets")) return budgets;
  if (url.pathname.endsWith("/resource-queues")) return resourceQueues;
  if (url.pathname.endsWith("/anomaly-detectors")) return anomalyDetection;
  if (!url.pathname.endsWith("/summary")) throw Object.assign(new Error("resource management route not found"), {status: 404});
  return {ok: true, kind: "resource_management_summary", generatedAt,
    inventory: {projects: 1, resources: projection.inventory.resources, activeResources: projection.inventory.active, draftResources: projection.inventory.draft, archivedResources: projection.inventory.archived, files: projection.inventory.files},
    projectRecords: [], projects: [], resourceRows: [], usageAccounts: [], projectLabels: [], resourceTypes: [], aip: null, aipUsage, usageCost, budgets, resourceQueues, anomalyDetection,
    signals: [], coverage: projection.coverage, view: projection.view, projectionRevision: projection.revision};
}
