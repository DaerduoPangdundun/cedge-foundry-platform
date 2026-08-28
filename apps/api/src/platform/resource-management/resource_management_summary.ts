import type {
  ResourceManagementAnomalyDetectionSummary,
  ResourceManagementAipLimitsSummary,
  ResourceManagementAipUsageSummary,
  ResourceManagementBudgetSummary,
  ResourceManagementInventoryTotals,
  ResourceManagementProjectLabelSummary,
  ResourceManagementProjectSummary,
  ResourceManagementResourceQueueSummary,
  ResourceManagementResourceTypeSummary,
  ResourceManagementSignal,
  ResourceManagementSummaryResponse,
  ResourceManagementUsageCostSummary,
  ResourceManagementUsageAccountSummary
} from "#shared/resource-management";
import type { AipRegisteredModel } from "#shared/aip-control";
import type { PlatformAipControlService } from "../../core/runtime/platform_runtime_services.js";
import type {
  PlatformProjectAccessOptions,
  PlatformProjectRecord,
  PlatformProjectResourceRecord,
  PlatformProjectService
} from "../projects/platform_project_contract.js";
import { projectAccessIsElevated } from "../projects/platform_project_access_elevation.js";
import type { PlatformResourceManagementService } from "./platform_resource_management.js";

export interface ResourceManagementSummaryOptions {
  aipControl?: PlatformAipControlService;
  generatedAt?: string;
  projects: PlatformProjectService;
  projectAccess: PlatformProjectAccessOptions;
  resourceManagement?: PlatformResourceManagementService;
}

type ResourceRow = {
  project: PlatformProjectRecord;
  resource: PlatformProjectResourceRecord;
};

type MutableProjectSummary = ResourceManagementProjectSummary;

type MutableResourceTypeSummary = ResourceManagementResourceTypeSummary;

const RESOURCE_MANAGEMENT_SUMMARY_RESOURCE_LIMIT_PER_PROJECT = 500;
const RESOURCE_MANAGEMENT_SUMMARY_MAX_RESOURCE_ROWS = 50000;
const RESOURCE_MANAGEMENT_SUMMARY_PROJECT_PAGE_LIMIT = 500;
const RESOURCE_MANAGEMENT_SUMMARY_MAX_PROJECTS = 10000;
const RESOURCE_MANAGEMENT_SUMMARY_MAX_PROJECT_PAGES = 1000;

export async function buildResourceManagementSummary(
  options: ResourceManagementSummaryOptions
): Promise<ResourceManagementSummaryResponse> {
  projectAccessIsElevated(options.projectAccess, "resource-management.read");
  const generatedAt = options.generatedAt ?? new Date().toISOString();
  const projectRecords = await listResourceManagementProjects(options.projects, options.projectAccess);
  const rows = await listResourceRows(options.projects, projectRecords, options.projectAccess);
  const inventory = summarizeInventory(projectRecords, rows);
  const aip = options.aipControl ? summarizeAipLimits(await options.aipControl.readSettings(options.projectAccess)) : null;
  const [aipUsage, usageCost, budgets, anomalyDetection, resourceQueues] = await Promise.all([
    options.resourceManagement?.listAipUsage(options.projectAccess) ?? missingAipUsage(generatedAt),
    options.resourceManagement?.listUsageCost(options.projectAccess) ?? missingUsageCost(generatedAt),
    options.resourceManagement?.listBudgets(options.projectAccess) ?? missingBudgets(generatedAt),
    options.resourceManagement?.listAnomalyDetectors(options.projectAccess) ?? missingAnomalyDetection(generatedAt),
    options.resourceManagement?.listResourceQueues(options.projectAccess) ?? missingResourceQueues()
  ]);
  return {
    ok: true,
    kind: "resource_management_summary",
    generatedAt,
    inventory,
    projectRecords,
    projects: summarizeProjects(projectRecords, rows),
    resourceRows: rows,
    usageAccounts: summarizeUsageAccounts(projectRecords, rows),
    projectLabels: summarizeProjectLabels(projectRecords, rows),
    resourceTypes: summarizeResourceTypes(rows),
    aip,
    aipUsage,
    usageCost,
    budgets,
    anomalyDetection,
    resourceQueues,
    signals: buildSignals(aip, aipUsage, usageCost, budgets, anomalyDetection, resourceQueues)
  };
}

async function listResourceManagementProjects(
  projects: PlatformProjectService,
  access: PlatformProjectAccessOptions
): Promise<PlatformProjectRecord[]> {
  const records: PlatformProjectRecord[] = [];
  const seenProjectIds = new Set<string>();
  const seenCursors = new Set<string>();
  let cursor: string | undefined;
  let pageCount = 0;
  do {
    pageCount += 1;
    if (pageCount > RESOURCE_MANAGEMENT_SUMMARY_MAX_PROJECT_PAGES) {
      throw new Error("resource management project pagination exceeded the page budget");
    }
    const page = await projects.listProjects({
      limit: RESOURCE_MANAGEMENT_SUMMARY_PROJECT_PAGE_LIMIT,
      status: null,
      ...(cursor ? { cursor } : {}),
      ...access
    });
    for (const project of page.items) {
      if (!seenProjectIds.has(project.projectId)) {
        if (records.length >= RESOURCE_MANAGEMENT_SUMMARY_MAX_PROJECTS) {
          throw new Error("resource management project inventory exceeds the summary budget");
        }
        seenProjectIds.add(project.projectId);
        records.push(project);
      }
    }
    const nextCursor = page.page.nextCursor;
    if (!nextCursor) {
      cursor = undefined;
    } else if (records.length >= RESOURCE_MANAGEMENT_SUMMARY_MAX_PROJECTS) {
      throw new Error("resource management project inventory exceeds the summary budget");
    } else if (seenCursors.has(nextCursor)) {
      throw new Error("resource management project pagination cursor did not advance");
    } else {
      seenCursors.add(nextCursor);
      cursor = nextCursor;
    }
  } while (cursor);
  return records;
}

export function resourceManagementSummaryForAccess(
  summary: ResourceManagementSummaryResponse,
  access: PlatformProjectAccessOptions
): ResourceManagementSummaryResponse {
  if (projectAccessIsElevated(access, "resource-management.read")) return summary;
  const projects = summary.projectRecords.filter((project) => summaryProjectVisibleToAccess(project, access));
  const projectsById = new Map(projects.map((project) => [project.projectId, project]));
  const rows = summary.resourceRows
    .filter((row) => projectsById.has(row.project.projectId))
    .map((row) => ({
      project: projectsById.get(row.project.projectId) ?? row.project,
      resource: row.resource
    }));
  return {
    ...summary,
    inventory: summarizeInventory(projects, rows),
    projectRecords: projects,
    projects: summarizeProjects(projects, rows),
    resourceRows: rows,
    usageAccounts: summarizeUsageAccounts(projects, rows),
    projectLabels: summarizeProjectLabels(projects, rows),
    resourceTypes: summarizeResourceTypes(rows)
  };
}

async function listResourceRows(
  projects: PlatformProjectService,
  projectRecords: PlatformProjectRecord[],
  access: PlatformProjectAccessOptions
): Promise<ResourceRow[]> {
  if (!projectRecords.length) return [];
  if (!projects.searchResources) {
    throw new Error("project resource projection search is required for Resource Management summary");
  }
  return listResourceRowsFromSearchProjection(projects.searchResources, projectRecords, access);
}

async function listResourceRowsFromSearchProjection(
  searchResources: NonNullable<PlatformProjectService["searchResources"]>,
  projectRecords: PlatformProjectRecord[],
  access: PlatformProjectAccessOptions
): Promise<ResourceRow[]> {
  const projectIds = projectRecords.map((project) => project.projectId);
  const limit = Math.min(
    RESOURCE_MANAGEMENT_SUMMARY_MAX_RESOURCE_ROWS,
    projectIds.length * RESOURCE_MANAGEMENT_SUMMARY_RESOURCE_LIMIT_PER_PROJECT
  );
  const [current, archived] = await Promise.all([
    searchResources({
      limit,
      limitPerProject: RESOURCE_MANAGEMENT_SUMMARY_RESOURCE_LIMIT_PER_PROJECT,
      projectIds,
      status: null,
      ...access
    }),
    searchResources({
      limit,
      limitPerProject: RESOURCE_MANAGEMENT_SUMMARY_RESOURCE_LIMIT_PER_PROJECT,
      projectIds,
      status: "archived",
      ...access
    })
  ]);
  const projectById = new Map(projectRecords.map((project) => [project.projectId, project]));
  const byKey = new Map<string, ResourceRow>();
  for (const resource of [...current.items, ...archived.items]) {
    const project = projectById.get(resource.projectId);
    if (!project) continue;
    byKey.set(`${resource.projectId}:${resource.resourceId}`, { project, resource });
  }
  return [...byKey.values()];
}

function summaryProjectVisibleToAccess(
  project: PlatformProjectRecord,
  access: PlatformProjectAccessOptions
): boolean {
  if (project.metadata?.source === "platform-project-definition" && project.metadata.kind !== "system") return true;
  const actor = normalizedPrincipal(access.actor);
  const groups = (access.actorGroups ?? []).map(normalizedPrincipal).filter((value): value is string => Boolean(value));
  if (!actor && !groups.length) return true;
  const principals = new Set([actor, ...groups].filter((value): value is string => Boolean(value)));
  return project.members.some((member) => principals.has(normalizedPrincipal(member.principalId) ?? ""));
}

function normalizedPrincipal(value: string | undefined): string | undefined {
  const text = value?.trim().toLowerCase();
  return text || undefined;
}

function summarizeInventory(
  projects: PlatformProjectRecord[],
  rows: ResourceRow[]
): ResourceManagementInventoryTotals {
  const totals: ResourceManagementInventoryTotals = {
    projects: projects.length,
    resources: rows.length,
    activeResources: 0,
    draftResources: 0,
    archivedResources: 0,
    files: 0
  };
  rows.forEach(({ resource }) => {
    totals[resourceStatusBucket(resource)] += 1;
    totals.files += resourceFileCount(resource);
  });
  return totals;
}

function summarizeProjects(
  projects: PlatformProjectRecord[],
  rows: ResourceRow[]
): ResourceManagementProjectSummary[] {
  const byProject = new Map<string, MutableProjectSummary>();
  projects.forEach((project) => {
    byProject.set(project.projectId, {
      projectId: project.projectId,
      name: project.name,
      portfolio: project.portfolio,
      status: project.status,
      tags: project.tags,
      resourceCount: 0,
      activeResources: 0,
      draftResources: 0,
      archivedResources: 0,
      fileCount: 0,
      updatedAt: project.updatedAt
    });
  });
  rows.forEach(({ project, resource }) => {
    const summary = byProject.get(project.projectId);
    if (!summary) return;
    summary.resourceCount += 1;
    summary[resourceStatusBucket(resource)] += 1;
    summary.fileCount += resourceFileCount(resource);
    if (resource.updatedAt.localeCompare(summary.updatedAt) > 0) summary.updatedAt = resource.updatedAt;
  });
  return Array.from(byProject.values()).sort((left, right) => right.updatedAt.localeCompare(left.updatedAt));
}

function summarizeUsageAccounts(
  projects: PlatformProjectRecord[],
  rows: ResourceRow[]
): ResourceManagementUsageAccountSummary[] {
  const accounts = new Map<string, ResourceManagementUsageAccountSummary>();
  projects.forEach((project) => {
    const name = project.portfolio || "Default usage account";
    const account = ensureUsageAccount(accounts, name);
    account.projectCount += 1;
  });
  rows.forEach(({ project, resource }) => {
    const account = ensureUsageAccount(accounts, project.portfolio || "Default usage account");
    account.resourceCount += 1;
    account.fileCount += resourceFileCount(resource);
  });
  return Array.from(accounts.values()).sort((left, right) => right.resourceCount - left.resourceCount || left.name.localeCompare(right.name));
}

function summarizeProjectLabels(
  projects: PlatformProjectRecord[],
  rows: ResourceRow[]
): ResourceManagementProjectLabelSummary[] {
  const labels = new Map<string, ResourceManagementProjectLabelSummary>();
  projects.forEach((project) => {
    project.tags.forEach((label) => {
      const summary = ensureProjectLabel(labels, label);
      summary.projectCount += 1;
    });
  });
  rows.forEach(({ project }) => {
    project.tags.forEach((label) => {
      ensureProjectLabel(labels, label).resourceCount += 1;
    });
  });
  return Array.from(labels.values()).sort((left, right) => right.resourceCount - left.resourceCount || left.label.localeCompare(right.label));
}

function summarizeResourceTypes(rows: ResourceRow[]): ResourceManagementResourceTypeSummary[] {
  const byType = new Map<string, MutableResourceTypeSummary>();
  rows.forEach(({ resource }) => {
    if (resource.status === "deleted") return;
    const key = `${resource.resourceType}:${resource.kind}`;
    const summary = byType.get(key) ?? {
      resourceType: resource.resourceType,
      kind: resource.kind,
      count: 0,
      active: 0,
      draft: 0,
      archived: 0,
      fileCount: 0
    };
    summary.count += 1;
    summary[resource.status] += 1;
    summary.fileCount += resourceFileCount(resource);
    byType.set(key, summary);
  });
  return Array.from(byType.values()).sort((left, right) => right.count - left.count || left.resourceType.localeCompare(right.resourceType));
}

function summarizeAipLimits(settings: Awaited<ReturnType<PlatformAipControlService["readSettings"]>>): ResourceManagementAipLimitsSummary {
  return {
    aipEnabled: settings.aipEnabled,
    autoscalingConnected: false,
    registeredModelCount: settings.registeredModels.length,
    enabledModelCount: settings.registeredModels.filter((model) => model.status === "enabled").length,
    models: settings.registeredModels.map(aipModelLimitSummary)
  };
}

function aipModelLimitSummary(model: AipRegisteredModel): ResourceManagementAipLimitsSummary["models"][number] {
  return {
    id: model.id,
    displayName: model.displayName,
    provider: model.provider,
    model: model.model,
    kind: model.kind,
    status: model.status,
    ...(model.contextWindow === undefined ? {} : { contextWindow: model.contextWindow }),
    ...(model.maxOutputTokens === undefined ? {} : { maxOutputTokens: model.maxOutputTokens }),
    ...(model.rateLimits === undefined ? {} : { rateLimits: model.rateLimits })
  };
}

function buildSignals(
  aip: ResourceManagementAipLimitsSummary | null,
  aipUsage: ResourceManagementAipUsageSummary,
  usageCost: ResourceManagementUsageCostSummary,
  budgets: ResourceManagementBudgetSummary,
  anomalyDetection: ResourceManagementAnomalyDetectionSummary,
  resourceQueues: ResourceManagementResourceQueueSummary
): ResourceManagementSignal[] {
  return [
    {
      id: "resource_inventory",
      status: "connected",
      source: "projects",
      description: "Project and resource inventory is loaded from PlatformProjectService."
    },
    {
      id: "usage_accounts",
      status: "connected",
      source: "project.portfolio",
      description: "Usage accounts are derived from project portfolio grouping until a dedicated usage-account store exists."
    },
    {
      id: "project_labels",
      status: "connected",
      source: "project.tags",
      description: "Project labels are derived from project tags."
    },
    {
      id: "aip_model_limits",
      status: aip ? "connected" : "missing",
      source: aip ? "aipControl.settings.registeredModels" : undefined,
      description: aip
        ? "Registered model rate-limit configuration is loaded from AIP Control."
        : "AIP Control is not available in this runtime."
    },
    {
      id: "usage_cost_billing",
      status: usageCost.status,
      source: usageCost.status === "connected" ? "resourceManagement.usageCost" : undefined,
      description: usageCost.status === "connected"
        ? "Compute seconds, storage GB-months, usage-account attribution, and spend records are loaded from Resource Management."
        : "Compute usage, storage usage, spend, and billing records are not connected."
    },
    {
      id: "budgets",
      status: budgets.status,
      source: budgets.status === "connected" ? "resourceManagement.budgets" : undefined,
      description: budgets.status === "connected"
        ? "Budget windows, spend thresholds, subscribers, and current usage ratios are loaded from Resource Management."
        : "Budget windows, spend thresholds, subscribers, and usage ratio alerts are not connected."
    },
    {
      id: "anomaly_detection",
      status: anomalyDetection.status,
      source: anomalyDetection.status === "connected" ? "resourceManagement.anomalyDetection" : undefined,
      description: anomalyDetection.status === "connected"
        ? "Moving-average and zero-usage anomaly detector configuration is loaded from Resource Management."
        : "Usage anomaly detection configuration and alert subscribers are not connected."
    },
    {
      id: "resource_queues",
      status: resourceQueues.status,
      source: resourceQueues.status === "connected" ? "resourceManagement.resourceQueues" : undefined,
      description: resourceQueues.status === "connected"
        ? "vCPU/vGPU resource queue configuration is loaded from Resource Management."
        : "vCPU/vGPU queues, compute groups, project queue membership, and utilization history are not connected."
    },
    {
      id: "aip_usage_telemetry",
      status: aipUsage.status,
      source: aipUsage.status === "connected" ? "resourceManagement.aipUsage" : undefined,
      description: aipUsage.status === "connected"
        ? "LLM token volume, request volume, project/resource attribution, and rate-limit hit telemetry are loaded from Resource Management."
        : "LLM token volume, request volume, user/resource attribution, and rate-limit hit telemetry are not connected."
    }
  ];
}

function missingAipUsage(generatedAt: string): ResourceManagementAipUsageSummary {
  return {
    status: "missing",
    generatedAt,
    totals: {
      requests: 0,
      promptTokens: 0,
      completionTokens: 0,
      totalTokens: 0,
      rateLimitHits: 0,
      projectCount: 0,
      resourceCount: 0,
      userCount: 0,
      modelCount: 0
    },
    byModel: [],
    byProject: [],
    records: []
  };
}

function missingUsageCost(generatedAt: string): ResourceManagementUsageCostSummary {
  return {
    status: "missing",
    generatedAt,
    totals: {
      computeSeconds: 0,
      storageGbMonths: 0,
      ontologyGbMonths: 0,
      spendUsd: 0,
      recordCount: 0,
      projectCount: 0,
      usageAccountCount: 0,
      resourceCount: 0
    },
    byMetric: [],
    byProject: [],
    byUsageAccount: [],
    records: []
  };
}

function missingBudgets(generatedAt: string): ResourceManagementBudgetSummary {
  return {
    status: "missing",
    generatedAt,
    totalAmount: 0,
    currentSpend: 0,
    budgetsAtRisk: 0,
    budgets: []
  };
}

function missingAnomalyDetection(generatedAt: string): ResourceManagementAnomalyDetectionSummary {
  return {
    status: "missing",
    generatedAt,
    activeDetectorCount: 0,
    recentAnomalyCount: 0,
    detectors: []
  };
}

function missingResourceQueues(): ResourceManagementResourceQueueSummary {
  return {
    status: "missing",
    queues: []
  };
}

function ensureUsageAccount(
  accounts: Map<string, ResourceManagementUsageAccountSummary>,
  name: string
): ResourceManagementUsageAccountSummary {
  const accountId = slugId(name);
  const existing = accounts.get(accountId);
  if (existing) return existing;
  const account = {
    accountId,
    name,
    projectCount: 0,
    resourceCount: 0,
    fileCount: 0
  };
  accounts.set(accountId, account);
  return account;
}

function ensureProjectLabel(
  labels: Map<string, ResourceManagementProjectLabelSummary>,
  label: string
): ResourceManagementProjectLabelSummary {
  const existing = labels.get(label);
  if (existing) return existing;
  const summary = {
    label,
    projectCount: 0,
    resourceCount: 0
  };
  labels.set(label, summary);
  return summary;
}

function resourceFileCount(resource: PlatformProjectResourceRecord): number {
  if (typeof resource.fileCount === "number") return resource.fileCount;
  if (resource.files?.length) return resource.files.length;
  return resource.fileNames?.length ?? 0;
}

function resourceStatusBucket(resource: PlatformProjectResourceRecord): "activeResources" | "draftResources" | "archivedResources" {
  if (resource.status === "draft") return "draftResources";
  if (resource.status === "archived") return "archivedResources";
  return "activeResources";
}

function slugId(value: string): string {
  const normalized = value.trim().toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
  return normalized || "default";
}
