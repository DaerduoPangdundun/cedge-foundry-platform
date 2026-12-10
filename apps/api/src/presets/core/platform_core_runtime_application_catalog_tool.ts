import type { PlatformApplicationProducer, PlatformApplicationSummary } from "#shared/applications";
import type { PlatformToolRun } from "../../core/runtime/platform_runtime_services.js";
import { verifiedPlatformObjectAccess } from "../../platform/identity/access/platform_verified_object_access.js";
import { mapPlatformCoreCatalogFanout } from "./platform_core_runtime_concurrency.js";
import { PLATFORM_AGENT_LIST_APPLICATIONS_TOOL } from "./platform_core_runtime_seed.js";
import type {
  PlatformCoreApplicationRegistryOperations,
  PlatformCoreToolRunOptions,
  PlatformCoreToolServiceDependencies
} from "./platform_core_runtime_tool_types.js";
import {
  firstStringValue,
  numberLimit,
  projectAccessFromAgentInput,
  projectIdFromAgentInput,
  projectIdsFromAgentInput,
  recordValue,
  resourceTypeFromAgentInput,
  stringValue,
  throwIfAborted,
  toolCall,
  uniqueById
} from "./platform_core_runtime_tool_helpers.js";

function applicationProducerValue(value: unknown): PlatformApplicationProducer | undefined {
  const producer = stringValue(value);
  return producer === "workshop" || producer === "agent" || producer === "workbench" ? producer : undefined;
}

function applicationCatalogRecordSummary(app: PlatformApplicationSummary) {
  return {
    applicationId: app.applicationId,
    title: app.title,
    description: app.description,
    producer: app.producer,
    producerAppId: app.producerAppId,
    projectId: app.projectId,
    ...(app.resourceId ? { resourceId: app.resourceId } : {}),
    ...(app.resourceType ? { resourceType: app.resourceType } : {}),
    ...(app.projectBinding ? { projectBinding: app.projectBinding } : {}),
    status: app.status,
    version: app.version,
    publishedAt: app.publishedAt,
    publishedBy: app.publishedBy,
    ...(app.updatedAt ? { updatedAt: app.updatedAt } : {}),
    ...(app.updatedBy ? { updatedBy: app.updatedBy } : {}),
    source: app.source,
    counts: app.counts,
    references: app.references,
    assetReferences: app.assetReferences.slice(0, 20),
    ...(app.access ? {
      access: {
        mode: app.access.mode,
        inheritedProjectAccess: app.access.inheritedProjectAccess,
        memberCount: app.access.members.length
      }
    } : {}),
    ...(app.audit ? { audit: app.audit } : {})
  };
}

function applicationCatalogSummary(
  responses: Array<Awaited<ReturnType<PlatformCoreApplicationRegistryOperations["list"]>>>,
  projectIds: string[],
  maxItems: number
) {
  const apps = uniqueById(responses.flatMap((response) => response.apps ?? []), (app) => app.applicationId)
    .sort((left, right) =>
      right.publishedAt.localeCompare(left.publishedAt) ||
      left.title.localeCompare(right.title) ||
      left.applicationId.localeCompare(right.applicationId)
    )
    .slice(0, maxItems);
  const producers = Array.from(new Set([
    ...responses.flatMap((response) => response.provenance.producers),
    ...apps.map((app) => app.producer)
  ]));
  const diagnostics = Array.from(new Set(responses.flatMap((response) => response.provenance.diagnostics)));
  const uniqueReferenceCount = (selector: (app: PlatformApplicationSummary) => string[]) =>
    new Set(apps.flatMap(selector)).size;
  return {
    ok: true,
    kind: "application_catalog",
    projectIds,
    total: responses.reduce((total, response) => total + response.total, 0),
    applicationCount: apps.length,
    summary: {
      applications: apps.length,
      workshop: apps.filter((app) => app.producer === "workshop").length,
      agents: apps.filter((app) => app.producer === "agent").length,
      workbench: apps.filter((app) => app.producer === "workbench").length,
      objectTypes: uniqueReferenceCount((app) => app.references.ontologyObjectTypes),
      savedObjectSets: uniqueReferenceCount((app) => app.references.savedObjectSets),
      actionTypes: uniqueReferenceCount((app) => app.references.actionTypes),
      tools: uniqueReferenceCount((app) => app.references.tools),
      variables: apps.reduce((total, app) => total + app.counts.variables, 0),
      widgets: apps.reduce((total, app) => total + app.counts.widgets, 0),
      assetReferences: apps.reduce((total, app) => total + app.assetReferences.length, 0)
    },
    provenance: {
      source: "platform.application-registry",
      producers,
      diagnostics
    },
    applications: apps.map(applicationCatalogRecordSummary)
  };
}

export async function createListApplicationsToolRun(
  input: unknown,
  dependencies: PlatformCoreToolServiceDependencies,
  runOptions: PlatformCoreToolRunOptions = {}
): Promise<PlatformToolRun> {
  throwIfAborted(runOptions.signal);
  const record = recordValue(input);
  const applications = dependencies.applications?.();
  const projects = dependencies.projects?.();
  const requestedScope = stringValue(record.scope);
  const requestedProjectId = projectIdFromAgentInput(input);
  const accountScope = requestedScope === "account" || requestedScope === "all" || requestedScope === "cross_project" || !requestedProjectId;
  const scopeLabel = accountScope ? "account" : "current_project";
  const resourceId = firstStringValue(record.resourceId, recordValue(record.projectBinding).resourceId);
  const resourceType = resourceTypeFromAgentInput(input);
  const producer = applicationProducerValue(record.producer);
  const limit = numberLimit(record.limit, 20, 100);
  const projectLimit = numberLimit(record.projectLimit, accountScope ? 8 : 1, 20);
  const access = projectAccessFromAgentInput(input);
  const verifiedProjectId = verifiedPlatformObjectAccess(input)?.projectId?.trim();
  const scopedProjectId = verifiedProjectId ?? (!accountScope ? requestedProjectId : undefined);
  const requestedProjectIds = scopedProjectId ? [scopedProjectId] : projectIdsFromAgentInput(input);

  if (!applications) {
    return {
      tool: PLATFORM_AGENT_LIST_APPLICATIONS_TOOL,
      call: toolCall(PLATFORM_AGENT_LIST_APPLICATIONS_TOOL, input, "Platform application catalog is unavailable for this runtime."),
      result: {
        ok: false,
        scope: scopeLabel,
        projectId: requestedProjectId,
        error: "core.applications unavailable"
      }
    };
  }

  try {
    if (!projects) throw new Error("core.projects access is unavailable");
    const projectIds = requestedProjectIds.length
      ? await mapPlatformCoreCatalogFanout(requestedProjectIds.slice(0, projectLimit), async (projectId) => {
          throwIfAborted(runOptions.signal);
          const { project } = await projects.getProject(projectId, access);
          if (project?.projectId !== projectId) throw new Error("Application catalog project is unavailable to this actor");
          return projectId;
        })
      : (await projects.listProjects({ limit: projectLimit, status: "active", ...access })).items
        .slice(0, projectLimit).map((project) => project.projectId);
    if (!accountScope && requestedProjectId && resourceId) {
      const resource = (await projects.getResource?.(requestedProjectId, resourceId, access))?.resource;
      if (!resource || (resourceType && resource.resourceType !== resourceType)) {
        throw new Error("Application catalog resource is unavailable to this actor");
      }
    }
    const responses = await mapPlatformCoreCatalogFanout(projectIds, (projectId) => {
      throwIfAborted(runOptions.signal);
      return applications.list({
        ...access,
        limit,
        projectId,
        ...(producer ? { producer } : {}),
        ...(!accountScope && resourceId ? { resourceId } : {}),
        ...(!accountScope && resourceType ? { resourceType } : {})
      });
    });
    throwIfAborted(runOptions.signal);
    const summary = applicationCatalogSummary(responses, projectIds, limit);
    return {
      tool: PLATFORM_AGENT_LIST_APPLICATIONS_TOOL,
      call: toolCall(
        PLATFORM_AGENT_LIST_APPLICATIONS_TOOL,
        input,
        `Listed ${summary.applicationCount} visible platform application(s) from ${summary.provenance.producers.length} producer(s).`
      ),
      result: {
        ...summary,
        scope: scopeLabel,
        ...(requestedProjectId ? { projectId: requestedProjectId } : {}),
        ...(accountScope && projectIds.length ? { projectIds } : {}),
        ...(resourceId && !accountScope ? { resourceId } : {}),
        ...(resourceType && !accountScope ? { resourceType } : {}),
        ...(producer ? { producer } : {})
      }
    };
  } catch (error) {
    if (runOptions.signal?.aborted) throw error;
    const message = error instanceof Error ? error.message : String(error);
    return {
      tool: PLATFORM_AGENT_LIST_APPLICATIONS_TOOL,
      call: toolCall(PLATFORM_AGENT_LIST_APPLICATIONS_TOOL, input, `Platform application catalog failed: ${message}`),
      result: {
        ok: false,
        scope: scopeLabel,
        projectId: requestedProjectId,
        error: message
      }
    };
  }
}
