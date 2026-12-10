import type {
  PlatformApplicationAssetReference,
  PlatformApplicationDependency,
  PlatformApplicationDetail,
  PlatformApplicationProducer,
  PlatformApplicationResponse,
  PlatformApplicationsResponse,
  PlatformApplicationSummary,
  PlatformApplicationTemporalResolution,
  PlatformApplicationVersionRef,
  PlatformApplicationWorkbenchBinding,
  PlatformApplicationWorkbenchRecord
} from "#shared/applications";
import type { PlatformAgentPublishedAppSummary } from "#shared/agents";
import type { WorkshopPublishedAppDetail, WorkshopPublishedAppSummary } from "#shared/workshop";
import type { WorkshopPublishedAppRecord, WorkshopPublishedAppVersion } from "#shared/workshop";
import type { PlatformAgentStudioService } from "../agents/platform_agent_contract.js";
import type {
  PlatformApplicationRegistryService,
  PlatformWorkshopService
} from "../../core/runtime/platform_runtime_services.js";
import {
  platformDatasetKernelApplicationStorageMetadata as platformApplicationStorageMetadata
} from "#shared/platform-dataset-kernel";
import { projectContextFilters, projectContextMatches, type PlatformProjectContextFilters } from "../projects/access/project_context_filtering.js";
import { propagatedProjectAccessElevation } from "../projects/access/platform_project_access_elevation.js";
import type { PlatformProjectAccessOptions } from "../projects/platform_project_contract.js";
import { platformTenantScope, type PlatformTenantScope } from "../tenancy/platform_tenant_scope.js";
import { buildWorkshopPublishedAppResponse, buildWorkshopPublishedAppsResponse } from "../../workshop/workshop_apps.js";
import type { PlatformApplicationWorkbenchService } from "./workbench/platform_application_workbench.js";

export interface PlatformApplicationProducerAdapter {
  producer: PlatformApplicationProducer;
  capabilityId: PlatformApplicationSummary["source"]["capabilityId"];
  route: string;
  unavailableMessage: string;
  list(limit: number, filters?: PlatformProjectContextFilters & PlatformTenantScope & PlatformProjectAccessOptions): Promise<PlatformApplicationSummary[]>;
  get(producerAppId: string, filters?: PlatformProjectContextFilters & PlatformTenantScope & PlatformProjectAccessOptions): Promise<PlatformApplicationDetail | null>;
  getAt?(producerAppId: string, at: string, filters?: PlatformProjectContextFilters & PlatformTenantScope & PlatformProjectAccessOptions): Promise<PlatformApplicationDetail | null>;
}

export interface PlatformApplicationRegistryOptions {
  workshop?: PlatformWorkshopService;
  agents?: PlatformAgentStudioService;
  workbench?: PlatformApplicationWorkbenchService;
  producers?: PlatformApplicationProducerAdapter[];
}

const APPLICATION_PRODUCERS: readonly PlatformApplicationProducer[] = ["workshop", "agent", "workbench"];

export class PlatformApplicationRegistryQueryError extends Error {
  constructor(message: string, readonly status = 400) {
    super(message);
  }
}

function nowIso(): string {
  return new Date().toISOString();
}

function boundedLimit(value: unknown): number {
  const numberValue = typeof value === "number" ? value : Number(value);
  return Math.max(1, Math.min(Number.isFinite(numberValue) ? Math.floor(numberValue) : 100, 500));
}

function unique(values: string[]): string[] {
  return [...new Set(values.filter(Boolean))];
}

function uniqueDependencies(dependencies: PlatformApplicationDependency[]): PlatformApplicationDependency[] {
  const seen = new Set<string>();
  return dependencies.filter((dependency) => {
    const key = `${dependency.source}:${dependency.kind}:${dependency.id}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

function globalApplicationId(producer: PlatformApplicationProducer, producerAppId: string): string {
  return `${producer}:${producerAppId}`;
}

function isPlatformApplicationProducer(value: string): value is PlatformApplicationProducer {
  return APPLICATION_PRODUCERS.includes(value as PlatformApplicationProducer);
}

function normalizeProducer(value: unknown): PlatformApplicationProducer | undefined {
  if (typeof value !== "string" || !value) return undefined;
  return isPlatformApplicationProducer(value) ? value : undefined;
}

function producerQueryValue(value: unknown): string | undefined {
  if (typeof value !== "string" || !value) return undefined;
  return value;
}

function producerLabel(producer: PlatformApplicationProducer): string {
  if (producer === "workshop") return "Workshop";
  if (producer === "agent") return "Agent Studio";
  return "Application Workbench";
}

function normalizeApplicationId(applicationId: string): { producer: PlatformApplicationProducer; producerAppId: string } | null {
  const decoded = decodeURIComponent(applicationId);
  const separator = decoded.indexOf(":");
  if (separator <= 0) return null;
  const producer = decoded.slice(0, separator);
  const producerAppId = decoded.slice(separator + 1);
  if (!isPlatformApplicationProducer(producer) || !producerAppId) return null;
  return { producer, producerAppId };
}

function applicationScope(
  filters: PlatformProjectContextFilters & PlatformTenantScope & PlatformProjectAccessOptions = {}
) {
  return {
    ...projectContextFilters(filters),
    ...platformTenantScope(filters),
    ...(filters.actor ? { actor: filters.actor } : {}),
    ...(filters.actorGroups?.length ? { actorGroups: filters.actorGroups } : {}),
    ...(filters.actorPermissions?.length ? { actorPermissions: filters.actorPermissions } : {}),
    ...(filters.actorMarkingIds?.length ? { actorMarkingIds: filters.actorMarkingIds } : {}),
    ...propagatedProjectAccessElevation(filters)
  };
}

function workshopAssetReferences(app: WorkshopPublishedAppSummary): PlatformApplicationAssetReference[] {
  return app.assetReferences.map((reference) => ({
    kind: reference.kind,
    id: reference.id,
    ...(reference.label ? { label: reference.label } : {}),
    source: "workshop.published",
    sourceId: app.draftId,
    ...(reference.variableId || reference.widgetId ? { bindingId: reference.variableId ?? reference.widgetId } : {}),
    ...(reference.operationalRole ? { operationalRole: reference.operationalRole } : {})
  }));
}

function agentAssetReferences(app: PlatformAgentPublishedAppSummary): PlatformApplicationAssetReference[] {
  return app.assetReferences.map((reference) => ({
    kind: reference.kind,
    id: reference.id,
    ...(reference.label ? { label: reference.label } : {}),
    source: "agent.published",
    sourceId: app.agentId
  }));
}

function workbenchAssetReferences(app: PlatformApplicationWorkbenchRecord): PlatformApplicationAssetReference[] {
  return app.bindings.map((binding) => ({
    kind: binding.kind,
    id: binding.id,
    ...(binding.label ? { label: binding.label } : {}),
    source: "workbench.published",
    sourceId: app.applicationId,
    ...(binding.operationalRole ? { operationalRole: binding.operationalRole } : {})
  }));
}

function applicationDependencies(app: PlatformApplicationSummary): PlatformApplicationDependency[] {
  return uniqueDependencies([
    {
      kind: "producer",
      id: app.producer,
      label: producerLabel(app.producer),
      required: true,
      source: "platform.application-registry"
    },
    {
      kind: "capability",
      id: app.source.capabilityId,
      label: app.source.capabilityId,
      required: true,
      source: "platform.application-registry"
    },
    {
      kind: "route",
      id: app.source.route,
      label: "Producer detail route",
      required: true,
      source: "platform.application-registry"
    },
    ...app.assetReferences.map((reference) => ({
      kind: reference.kind,
      id: reference.id,
      ...(reference.label ? { label: reference.label } : {}),
      required: true,
      source: reference.source
    }))
  ]);
}

function applicationVersionHistory(app: PlatformApplicationSummary): PlatformApplicationVersionRef[] {
  return app.versionHistory?.length ? app.versionHistory : [
    {
      version: app.version,
      publishedAt: app.publishedAt,
      publishedBy: app.publishedBy,
      producerVersion: app.version
    }
  ];
}

export function platformApplicationDetail(app: PlatformApplicationSummary): PlatformApplicationDetail {
  return {
    ...app,
    dependencies: applicationDependencies(app),
    versionHistory: applicationVersionHistory(app),
    producerDetailRoute: app.source.route
  };
}

export function workshopApplicationSummary(app: WorkshopPublishedAppSummary): PlatformApplicationSummary {
  return {
    applicationId: globalApplicationId("workshop", app.draftId),
    producer: "workshop",
    producerAppId: app.draftId,
    selectionType: "platformApplication",
    title: app.title,
    description: app.purpose,
    projectId: app.projectId,
    ...(app.resourceId ? {
      resourceId: app.resourceId,
      ...(app.resourceType ? { resourceType: app.resourceType } : {}),
      ...(app.projectBinding ? { projectBinding: app.projectBinding } : {})
    } : {}),
    status: app.status,
    publishedAt: app.publishedAt,
    publishedBy: app.publishedBy,
    version: app.version,
    access: app.sharePolicy,
    audit: app.audit,
    versionHistory: app.versionHistory,
    references: {
      ontologyObjectTypes: app.references.ontologyObjectTypes,
      savedObjectSets: app.references.savedObjectSets,
      actionTypes: app.references.actionTypes,
      tools: []
    },
    assetReferences: workshopAssetReferences(app),
    counts: {
      objectTypes: app.counts.objectTypes,
      savedObjectSets: app.counts.savedObjectSets,
      actionTypes: app.counts.actions,
      tools: app.counts.tools,
      variables: app.counts.variables,
      widgets: app.counts.widgets
    },
    source: {
      kind: "workshop_published_app",
      route: app.links.detail,
      capabilityId: "core.workshop"
    }
  };
}

export function workshopApplicationDetail(app: WorkshopPublishedAppDetail): PlatformApplicationDetail {
  return {
    ...platformApplicationDetail(workshopApplicationSummary(app)),
    auditTrail: app.auditTrail
  };
}

export function agentApplicationSummary(app: PlatformAgentPublishedAppSummary): PlatformApplicationSummary {
  const scopeQuery = new URLSearchParams({
    projectId: app.projectId,
    resourceId: app.resourceId,
    resourceType: app.resourceType
  }).toString();
  return {
    applicationId: globalApplicationId("agent", app.agentId),
    producer: "agent",
    producerAppId: app.agentId,
    selectionType: "platformApplication",
    title: app.title,
    description: app.description,
    projectId: app.projectId,
    resourceId: app.resourceId,
    resourceType: app.resourceType,
    projectBinding: app.projectBinding,
    status: app.status,
    publishedAt: app.publishedAt,
    publishedBy: app.publishedBy,
    version: app.version,
    updatedAt: app.updatedAt,
    updatedBy: app.updatedBy,
    references: {
      ontologyObjectTypes: app.references.ontologyObjectTypes,
      savedObjectSets: app.references.savedObjectSets,
      actionTypes: [],
      tools: app.references.tools
    },
    assetReferences: agentAssetReferences(app),
    counts: {
      objectTypes: app.references.ontologyObjectTypes.length,
      savedObjectSets: app.references.savedObjectSets.length,
      actionTypes: 0,
      tools: app.counts.tools,
      variables: app.counts.variables,
      widgets: 0
    },
    ...(app.publishSettings?.conversation
      ? { agentConversation: app.publishSettings.conversation }
      : {}),
    source: {
      kind: "agent_published_app",
      route: `/api/agents/apps/${encodeURIComponent(app.agentId)}?${scopeQuery}`,
      capabilityId: "core.agents"
    }
  };
}

export function workbenchApplicationSummary(app: PlatformApplicationWorkbenchRecord): PlatformApplicationSummary {
  return {
    applicationId: globalApplicationId("workbench", app.applicationId),
    producer: "workbench",
    producerAppId: app.applicationId,
    selectionType: "platformApplication",
    title: app.title,
    description: app.description,
    projectId: app.projectId,
    status: app.status,
    publishedAt: app.publishedAt ?? app.updatedAt,
    publishedBy: app.publishedBy ?? app.updatedBy,
    version: app.version,
    updatedAt: app.updatedAt,
    updatedBy: app.updatedBy,
    references: app.references,
    assetReferences: workbenchAssetReferences(app),
    counts: {
      objectTypes: app.references.ontologyObjectTypes.length,
      savedObjectSets: app.references.savedObjectSets.length,
      actionTypes: app.references.actionTypes.length,
      tools: app.references.tools.length,
      variables: 0,
      widgets: 0
    },
    source: {
      kind: "workbench_app",
      route: app.routePath,
      capabilityId: "core.applications"
    }
  };
}

function workbenchApplicationDetail(app: PlatformApplicationWorkbenchRecord): PlatformApplicationDetail {
  const summary = workbenchApplicationSummary(app);
  const requiredByBinding = new Map<string, PlatformApplicationWorkbenchBinding>(
    app.bindings.map((binding) => [`${binding.kind}:${binding.id}`, binding])
  );
  return {
    ...platformApplicationDetail(summary),
    dependencies: applicationDependencies(summary).map((dependency) => {
      const binding = requiredByBinding.get(`${dependency.kind}:${dependency.id}`);
      return binding ? { ...dependency, required: binding.required } : dependency;
    })
  };
}

function sortApplications(apps: PlatformApplicationSummary[]): PlatformApplicationSummary[] {
  return [...apps].sort((left, right) => right.publishedAt.localeCompare(left.publishedAt));
}

function responseFor(apps: PlatformApplicationSummary[], producers: PlatformApplicationProducer[], diagnostics: string[]): PlatformApplicationsResponse {
  const generatedAt = nowIso();
  return {
    ok: true,
    kind: "platform_applications",
    generatedAt,
    total: apps.length,
    apps,
    summary: {
      apps: apps.length,
      workshop: apps.filter((app) => app.producer === "workshop").length,
      agents: apps.filter((app) => app.producer === "agent").length,
      workbench: apps.filter((app) => app.producer === "workbench").length,
      objectTypes: unique(apps.flatMap((app) => app.references.ontologyObjectTypes)).length,
      savedObjectSets: unique(apps.flatMap((app) => app.references.savedObjectSets)).length,
      actionTypes: unique(apps.flatMap((app) => app.references.actionTypes)).length,
      tools: unique(apps.flatMap((app) => app.references.tools)).length
    },
    provenance: {
      source: "platform.application-registry",
      producers,
      diagnostics
    },
    storage: platformApplicationStorageMetadata({
      source: "platform_applications_catalog",
      generatedAt
    })
  };
}

function detailResponse(
  app: PlatformApplicationDetail | null,
  producer: PlatformApplicationProducer | undefined,
  diagnostics: string[],
  temporal?: PlatformApplicationTemporalResolution
): PlatformApplicationResponse {
  const generatedAt = nowIso();
  return {
    ok: true,
    kind: "platform_application",
    generatedAt,
    app,
    provenance: {
      source: "platform.application-registry",
      ...(producer ? { producer } : {}),
      diagnostics
    },
    ...(temporal ? { temporal } : {}),
    storage: platformApplicationStorageMetadata({
      source: "platform_application_detail",
      generatedAt
    })
  };
}

function historicalWorkshopRecord(
  record: WorkshopPublishedAppRecord,
  at: string
): WorkshopPublishedAppRecord | null {
  const snapshots: WorkshopPublishedAppVersion[] = record.versionHistory?.length
    ? record.versionHistory
    : [{
        version: record.version,
        draftVersion: record.draftVersion,
        title: record.title,
        purpose: record.purpose,
        payload: record.payload,
        publishedAt: record.publishedAt,
        publishedBy: record.publishedBy,
        notes: record.notes,
        ...(record.validation ? { validation: record.validation } : {})
      }];
  const snapshot = [...snapshots]
    .filter((candidate) => Date.parse(candidate.publishedAt) <= Date.parse(at))
    .sort((left, right) => Date.parse(right.publishedAt) - Date.parse(left.publishedAt) || right.version - left.version)[0];
  if (!snapshot) return null;
  const retainedHistory = snapshots
    .filter((candidate) => Date.parse(candidate.publishedAt) <= Date.parse(at))
    .sort((left, right) => left.version - right.version);
  return {
    draftId: record.draftId,
    appId: record.appId,
    projectId: record.projectId,
    ...(record.resourceId ? { resourceId: record.resourceId } : {}),
    ...(record.resourceType ? { resourceType: record.resourceType } : {}),
    ...(record.projectBinding ? { projectBinding: record.projectBinding } : {}),
    title: snapshot.title,
    purpose: snapshot.purpose,
    payload: snapshot.payload,
    publishedAt: snapshot.publishedAt,
    publishedBy: snapshot.publishedBy,
    draftVersion: snapshot.draftVersion,
    version: snapshot.version,
    notes: snapshot.notes,
    ...(record.auditTrail ? { auditTrail: record.auditTrail.filter((event) => Date.parse(event.at) <= Date.parse(at)) } : {}),
    versionHistory: retainedHistory,
    ...(snapshot.validation ? { validation: snapshot.validation } : {})
  };
}

function createWorkshopApplicationProducerAdapter(workshop: PlatformWorkshopService): PlatformApplicationProducerAdapter {
  return {
    producer: "workshop",
    capabilityId: "core.workshop",
    route: "/api/workshop/apps",
    unavailableMessage: "Workshop application producer is unavailable.",
    list: async (_limit, filters = {}) => buildWorkshopPublishedAppsResponse(await workshop.listPublishedApps(filters)).apps
      .map(workshopApplicationSummary),
    get: async (producerAppId, filters = {}) => {
      const response = buildWorkshopPublishedAppResponse(await workshop.getPublishedApp(producerAppId, filters));
      return response.app ? workshopApplicationDetail(response.app) : null;
    },
    getAt: async (producerAppId, at, filters = {}) => {
      const current = await workshop.getPublishedApp(producerAppId, filters);
      const historical = current ? historicalWorkshopRecord(current, at) : null;
      const response = buildWorkshopPublishedAppResponse(historical);
      return response.app ? workshopApplicationDetail(response.app) : null;
    }
  };
}

function createAgentApplicationProducerAdapter(agents: PlatformAgentStudioService): PlatformApplicationProducerAdapter {
  return {
    producer: "agent",
    capabilityId: "core.agents",
    route: "/api/agents/apps",
    unavailableMessage: "Agent Studio application producer is unavailable.",
    list: async (limit, filters = {}) => (await agents.listPublishedApps(limit, filters)).apps.map(agentApplicationSummary),
    get: async (producerAppId, filters = {}) => {
      const response = await agents.getPublishedApp(producerAppId, filters);
      return response.app ? platformApplicationDetail(agentApplicationSummary(response.app)) : null;
    },
    getAt: async () => null
  };
}

function createWorkbenchApplicationProducerAdapter(workbench: PlatformApplicationWorkbenchService): PlatformApplicationProducerAdapter {
  return {
    producer: "workbench",
    capabilityId: "core.applications",
    route: "/api/apps?producer=workbench",
    unavailableMessage: "Application Workbench producer is unavailable.",
    list: async (limit, filters = {}) => (await workbench.listApplications({
      limit,
      publishedOnly: true,
      ...(filters.projectId ? { projectId: filters.projectId } : {}),
      ...platformTenantScope(filters)
    })).map(workbenchApplicationSummary),
    get: async (producerAppId, filters = {}) => {
      const app = await workbench.getApplication(producerAppId, platformTenantScope(filters));
      return app?.status === "published" ? workbenchApplicationDetail(app) : null;
    },
    getAt: async (producerAppId, at, filters = {}) => {
      const app = await workbench.getApplicationAt(producerAppId, at, platformTenantScope(filters));
      return app ? workbenchApplicationDetail(app) : null;
    }
  };
}

function configuredProducerAdapters(options: PlatformApplicationRegistryOptions): PlatformApplicationProducerAdapter[] {
  const adapters = [
    ...(options.producers ?? []),
    ...(options.workshop ? [createWorkshopApplicationProducerAdapter(options.workshop)] : []),
    ...(options.agents ? [createAgentApplicationProducerAdapter(options.agents)] : []),
    ...(options.workbench ? [createWorkbenchApplicationProducerAdapter(options.workbench)] : [])
  ];
  const uniqueAdapters = new Map<PlatformApplicationProducer, PlatformApplicationProducerAdapter>();
  for (const adapter of adapters) {
    if (!uniqueAdapters.has(adapter.producer)) {
      uniqueAdapters.set(adapter.producer, adapter);
    }
  }
  return [...uniqueAdapters.values()];
}

function unavailableProducerDiagnostics(
  adapterMap: Map<PlatformApplicationProducer, PlatformApplicationProducerAdapter>,
  requestedProducer?: PlatformApplicationProducer
): string[] {
  const expected = requestedProducer ? [requestedProducer] : APPLICATION_PRODUCERS;
  return expected
    .filter((producer) => !adapterMap.has(producer))
    .map((producer) => `${producerLabel(producer)} application producer is unavailable.`);
}

function adapterErrorDiagnostic(adapter: PlatformApplicationProducerAdapter, error: unknown): string {
  const message = error instanceof Error ? error.message : String(error);
  return `${producerLabel(adapter.producer)} application producer failed: ${message}`;
}

export function createPlatformApplicationRegistryService(
  options: PlatformApplicationRegistryOptions
): PlatformApplicationRegistryService {
  const adapters = configuredProducerAdapters(options);
  const adapterMap = new Map(adapters.map((adapter) => [adapter.producer, adapter]));

  return {
    list: async (request = {}) => {
      const limit = boundedLimit(request.limit);
      const producerValue = producerQueryValue(request.producer);
      const requestedProducer = normalizeProducer(request.producer);
      const projectFilters = applicationScope(request);
      if (producerValue && !requestedProducer) {
        return responseFor([], [], [`Unknown application producer '${producerValue}'.`]);
      }

      const selectedAdapters = adapters.filter((adapter) => !requestedProducer || adapter.producer === requestedProducer);
      const diagnostics = unavailableProducerDiagnostics(adapterMap, requestedProducer);
      const results = await Promise.all(selectedAdapters.map(async (adapter) => {
        try {
          return await adapter.list(limit, projectFilters);
        } catch (error) {
          diagnostics.push(adapterErrorDiagnostic(adapter, error));
          return [];
        }
      }));
      const apps = sortApplications(results.flat())
        .filter((app) => projectContextMatches(app, projectFilters))
        .slice(0, limit);
      return responseFor(
        apps,
        selectedAdapters.map((adapter) => adapter.producer),
        diagnostics
      );
    },
    get: async (applicationId, filters = {}) => {
      const normalized = normalizeApplicationId(applicationId);
      const projectFilters = applicationScope(filters);
      if (!normalized) {
        return detailResponse(null, undefined, [`Invalid application id '${applicationId}'. Expected '<producer>:<producerAppId>'.`]);
      }

      const adapter = adapterMap.get(normalized.producer);
      if (!adapter) {
        return detailResponse(null, normalized.producer, unavailableProducerDiagnostics(adapterMap, normalized.producer));
      }
      if (
        normalized.producer === "workshop" &&
        (!projectFilters.projectId || !projectFilters.resourceId || projectFilters.resourceType !== "runtime-workshop")
      ) {
        return detailResponse(
          null,
          normalized.producer,
          [`Workshop application '${normalized.producerAppId}' requires projectId, resourceId, and resourceType runtime-workshop.`]
        );
      }
      if (normalized.producer === "workbench" && !projectFilters.projectId) {
        return detailResponse(
          null,
          normalized.producer,
          [`Application Workbench app '${normalized.producerAppId}' requires projectId.`]
        );
      }

      let app: PlatformApplicationDetail | null = null;
      const diagnostics: string[] = [];
      try {
        app = await adapter.get(normalized.producerAppId, projectFilters);
      } catch (error) {
        diagnostics.push(adapterErrorDiagnostic(adapter, error));
      }
      if (app && !projectContextMatches(app, projectFilters)) {
        return detailResponse(
          null,
          normalized.producer,
          [`Application '${normalized.producerAppId}' does not belong to project '${projectFilters.projectId}'.`]
        );
      }
      if (
        app?.producer === "agent" &&
        (!projectFilters.projectId || !projectFilters.resourceId || projectFilters.resourceType !== "runtime-agent")
      ) {
        return detailResponse(
          null,
          normalized.producer,
          [`Agent application '${normalized.producerAppId}' requires projectId, resourceId, and resourceType runtime-agent.`]
        );
      }
      return detailResponse(
        app,
        normalized.producer,
        app ? diagnostics : [...diagnostics, `Application '${normalized.producerAppId}' was not found in ${producerLabel(normalized.producer)}.`]
      );
    },
    getAt: async (applicationId, at, filters = {}) => {
      const requestedAt = new Date(at);
      if (!Number.isFinite(requestedAt.getTime())) {
        throw new PlatformApplicationRegistryQueryError("at must be an ISO-8601 timestamp");
      }
      const normalizedAt = requestedAt.toISOString();
      const normalized = normalizeApplicationId(applicationId);
      const projectFilters = applicationScope(filters);
      if (!normalized) {
        const diagnostic = `Invalid application id '${applicationId}'. Expected '<producer>:<producerAppId>'.`;
        return detailResponse(null, undefined, [diagnostic], {
          mode: "historical", requestedAt: normalizedAt, coverage: "unavailable", source: "unavailable", diagnostics: [diagnostic]
        });
      }
      if (normalized.producer === "agent" && (!projectFilters.projectId || !projectFilters.resourceId || projectFilters.resourceType !== "runtime-agent")) {
        const diagnostics = [`Agent application '${normalized.producerAppId}' requires projectId, resourceId, and resourceType runtime-agent.`];
        return detailResponse(null, normalized.producer, diagnostics, {
          mode: "historical", requestedAt: normalizedAt, coverage: "unavailable", source: "unavailable", diagnostics
        });
      }
      const adapter = adapterMap.get(normalized.producer);
      if (!adapter) {
        const diagnostics = unavailableProducerDiagnostics(adapterMap, normalized.producer);
        return detailResponse(null, normalized.producer, diagnostics, {
          mode: "historical", requestedAt: normalizedAt, coverage: "unavailable", source: "unavailable", diagnostics
        });
      }
      if (normalized.producer === "workshop" && (!projectFilters.projectId || !projectFilters.resourceId || projectFilters.resourceType !== "runtime-workshop")) {
        const diagnostics = [`Workshop application '${normalized.producerAppId}' requires projectId, resourceId, and resourceType runtime-workshop.`];
        return detailResponse(null, normalized.producer, diagnostics, {
          mode: "historical", requestedAt: normalizedAt, coverage: "unavailable", source: "unavailable", diagnostics
        });
      }
      if (normalized.producer === "workbench" && !projectFilters.projectId) {
        const diagnostics = [`Application Workbench app '${normalized.producerAppId}' requires projectId.`];
        return detailResponse(null, normalized.producer, diagnostics, {
          mode: "historical", requestedAt: normalizedAt, coverage: "unavailable", source: "unavailable", diagnostics
        });
      }
      if (!adapter.getAt) {
        const diagnostics = [`${producerLabel(normalized.producer)} does not retain immutable application publication snapshots; current application state was not used for historical replay.`];
        return detailResponse(null, normalized.producer, diagnostics, {
          mode: "historical", requestedAt: normalizedAt, coverage: "unavailable", source: "unavailable", diagnostics
        });
      }
      const diagnostics: string[] = [];
      let app: PlatformApplicationDetail | null = null;
      try {
        app = await adapter.getAt(normalized.producerAppId, normalizedAt, projectFilters);
      } catch (error) {
        diagnostics.push(adapterErrorDiagnostic(adapter, error));
      }
      if (app && !projectContextMatches(app, projectFilters)) {
        diagnostics.push(`Application '${normalized.producerAppId}' does not belong to project '${projectFilters.projectId}'.`);
        app = null;
      }
      if (!app && !diagnostics.length) {
        diagnostics.push(`Application '${normalized.producerAppId}' has no retained publication snapshot at or before '${normalizedAt}'.`);
      }
      const temporalDiagnostics = [...diagnostics];
      const source = app
        ? normalized.producer === "workshop" ? "workshop_version_history" as const : "resource_kernel_versions" as const
        : "unavailable" as const;
      return detailResponse(app, normalized.producer, diagnostics, {
        mode: "historical",
        requestedAt: normalizedAt,
        coverage: app ? "available" : "unavailable",
        source,
        ...(app ? { resolvedAt: app.publishedAt, resolvedVersion: app.version } : {}),
        diagnostics: temporalDiagnostics
      });
    }
  };
}
