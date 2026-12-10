import type {
  PlatformApplicationDependency,
  PlatformApplicationDetail,
  PlatformApplicationReferenceKind,
  PlatformOperationalApplicationBootstrapResponse,
  PlatformOperationalApplicationDependency,
  PlatformOperationalApplicationDependencyResolverId,
  PlatformOperationalApplicationDependencyStatus,
  PlatformOperationalApplicationRuntimeManifest
} from "#shared/applications";
import type {
  PlatformActionService,
  PlatformApplicationRegistryService,
  PlatformFoundryConfigService,
  PlatformObjectService,
  PlatformObjectSetAccessRequest,
  PlatformOntologyService,
  PlatformToolService
} from "../../../core/runtime/platform_runtime_services.js";
import type { PlatformPersistenceService } from "../../../core/persistence/platform_persistence_service.js";
import { actionTypeForScope } from "../../../actions/registry/service.js";
import {
  findOntologyObjectType,
  scopeOntologyRegistryForProject
} from "../../../ontology/registry/registry_route_model.js";
import { buildOntologyCatalogRouteResponse } from "../../../ontology/registry/ontology_catalog_model.js";
import type { PlatformProjectContextFilters } from "../../projects/access/project_context_filtering.js";
import { operationalApplicationProjectObjectAccess } from "./platform_operational_application_access.js";
import { operationalApplicationActionRegistry } from "./platform_operational_application_action_registry.js";
import { mapWithConcurrency } from "../../../core/limits/platform_concurrency.js";

export interface PlatformOperationalApplicationDependencyResolverContext {
  application: PlatformApplicationDetail;
  scope: PlatformProjectContextFilters & { projectId: string };
}

export interface PlatformOperationalApplicationDependencyResolverResult {
  status: PlatformOperationalApplicationDependencyStatus;
  diagnostic?: string;
  version?: string;
}

export interface PlatformOperationalApplicationDependencyResolver {
  id: PlatformOperationalApplicationDependencyResolverId;
  supports(dependency: PlatformApplicationDependency): boolean;
  resolve(
    dependency: PlatformApplicationDependency,
    context: PlatformOperationalApplicationDependencyResolverContext
  ): Promise<PlatformOperationalApplicationDependencyResolverResult>;
}

export interface PlatformOperationalApplicationRuntimeOptions {
  ontology?: PlatformOntologyService;
  objects?: PlatformObjectService;
  actions?: PlatformActionService;
  foundryConfig?: PlatformFoundryConfigService;
  persistence?: PlatformPersistenceService;
  tools?: PlatformToolService;
  objectSetAccess?: PlatformObjectSetAccessRequest;
  capabilityAvailable?: (capabilityId: string) => boolean;
  resolvers?: PlatformOperationalApplicationDependencyResolver[];
  refreshIntervalMs?: number;
  sceneReadPolicy?: PlatformOperationalApplicationRuntimeManifest["sceneReadPolicy"];
}

const ASSET_DEPENDENCY_KINDS = new Set<PlatformApplicationReferenceKind>([
  "ontology_object_type",
  "saved_object_set",
  "action_type",
  "tool"
]);
const OPERATIONAL_APPLICATION_DEPENDENCY_CONCURRENCY = 8;

function nowIso(): string {
  return new Date().toISOString();
}

function runtimeManifest(
  application: PlatformApplicationDetail,
  scope: PlatformProjectContextFilters & { projectId: string },
  options?: PlatformOperationalApplicationRuntimeOptions
): PlatformOperationalApplicationRuntimeManifest {
  const refreshIntervalMs = Number(options?.refreshIntervalMs);
  return {
    schemaVersion: "platform.operational-application/v1",
    applicationId: application.applicationId,
    applicationVersion: application.version,
    producer: application.producer,
    producerAppId: application.producerAppId,
    scope: {
      projectId: scope.projectId,
      ...(scope.resourceId ? { resourceId: scope.resourceId } : {}),
      ...(scope.resourceType ? { resourceType: scope.resourceType } : {})
    },
    entrypoint: {
      capabilityId: application.source.capabilityId,
      route: application.source.route
    },
    assets: {
      ontologyObjectTypes: [...application.references.ontologyObjectTypes],
      savedObjectSets: [...application.references.savedObjectSets],
      actionTypes: [...application.references.actionTypes],
      tools: [...application.references.tools]
    },
    ...(Number.isFinite(refreshIntervalMs) && refreshIntervalMs > 0 ? {
      refreshPolicy: {
        mode: "poll" as const,
        intervalMs: Math.max(5000, Math.min(Math.floor(refreshIntervalMs), 300000)),
        pauseWhenHidden: true
      }
    } : {}),
    ...(options?.sceneReadPolicy ? { sceneReadPolicy: { ...options.sceneReadPolicy } } : {})
  };
}

function structuralDependency(
  dependency: PlatformApplicationDependency,
  options: PlatformOperationalApplicationRuntimeOptions | undefined
): PlatformOperationalApplicationDependency | null {
  const resolvedAt = nowIso();
  if (dependency.kind === "producer") {
    return {
      ...dependency,
      status: "available",
      resolution: { resolver: "platform.application-registry", resolvedAt }
    };
  }
  if (dependency.kind === "capability") {
    const available = options?.capabilityAvailable ? options.capabilityAvailable(dependency.id) : true;
    return {
      ...dependency,
      status: available ? "available" : "unavailable",
      ...(!available ? { diagnostic: `Runtime capability '${dependency.id}' is not installed.` } : {}),
      resolution: { resolver: "platform.application-registry", resolvedAt }
    };
  }
  if (dependency.kind === "route") {
    const available = Boolean(dependency.id.trim());
    return {
      ...dependency,
      status: available ? "available" : "unavailable",
      ...(!available ? { diagnostic: "The application producer did not publish a runtime route." } : {}),
      resolution: { resolver: "platform.application-registry", resolvedAt }
    };
  }
  return null;
}

export function createPlatformOperationalApplicationDependencyResolvers(
  options: PlatformOperationalApplicationRuntimeOptions
): PlatformOperationalApplicationDependencyResolver[] {
  let ontologyRegistryPromise: Promise<ReturnType<PlatformOntologyService["registry"]>> | undefined;
  let actionRegistryPromise: ReturnType<typeof actionTypeRegistry> | undefined;

  const ontologyResolver: PlatformOperationalApplicationDependencyResolver = {
    id: "core.ontology",
    supports: (dependency) => dependency.kind === "ontology_object_type",
    resolve: async (dependency, context) => {
      if (!options.ontology) {
        return { status: "unavailable", diagnostic: "core.ontology is not installed." };
      }
      ontologyRegistryPromise ??= projectOntologyRegistry(options.ontology, context.scope.projectId);
      const ontologyRegistry = await ontologyRegistryPromise;
      const objectType = findOntologyObjectType(ontologyRegistry, dependency.id, {
        projectId: context.scope.projectId
      });
      if (!objectType) {
        return {
          status: "unavailable",
          diagnostic: `Ontology object type '${dependency.id}' is not available in project '${context.scope.projectId}'.`,
          version: ontologyRegistry.version
        };
      }
      const blockingIssue = buildOntologyCatalogRouteResponse(ontologyRegistry).healthIssues.find((issue) =>
        issue.blocksPublication
        && issue.resourceKind === "object_type"
        && issue.resourceId === dependency.id
      );
      return blockingIssue
        ? {
            status: "unavailable",
            diagnostic: `Ontology object type '${dependency.id}' is blocked: ${blockingIssue.detail}`,
            version: ontologyRegistry.version
          }
        : { status: "available", version: ontologyRegistry.version };
    }
  };

  const objectSetResolver: PlatformOperationalApplicationDependencyResolver = {
    id: "core.objects",
    supports: (dependency) => dependency.kind === "saved_object_set",
    resolve: async (dependency, context) => {
      if (!options.objects?.getSavedObjectSet) {
        return { status: "unavailable", diagnostic: "core.objects saved ObjectSet lookup is not installed." };
      }
      const response = await options.objects.getSavedObjectSet(
        dependency.id,
        operationalApplicationProjectObjectAccess(
          options.objectSetAccess,
          context.scope.projectId
        ),
        { objectIdsLimit: 1 }
      );
      if (!response) {
        return {
          status: "unavailable",
          diagnostic: `Saved ObjectSet '${dependency.id}' was not found in project '${context.scope.projectId}'.`
        };
      }
      if (response.access && !response.access.ok) {
        return {
          status: "unavailable",
          diagnostic: response.access.reason ?? `Saved ObjectSet '${dependency.id}' access was denied.`
        };
      }
      const recordProjectId = response.objectSet.projectId ?? response.objectSet.query.projectId;
      if (recordProjectId !== context.scope.projectId) {
        return {
          status: "unavailable",
          diagnostic: `Saved ObjectSet '${dependency.id}' is outside project '${context.scope.projectId}'.`
        };
      }
      return { status: "available", version: response.objectSet.membershipVersion };
    }
  };

  const actionResolver: PlatformOperationalApplicationDependencyResolver = {
    id: "core.actions",
    supports: (dependency) => dependency.kind === "action_type",
    resolve: async (dependency, context) => {
      if (!options.actions) {
        return { status: "unavailable", diagnostic: "core.actions is not installed." };
      }
      actionRegistryPromise ??= actionTypeRegistry(options, context.scope.projectId);
      const registry = await actionRegistryPromise;
      if (!registry.ok) {
        return {
          status: "unavailable",
          diagnostic: "The project-scoped Action registry is not healthy.",
          version: registry.version
        };
      }
      const action = actionTypeForScope(
        registry,
        dependency.id,
        { projectId: context.scope.projectId, scope: "project" },
        options.objectSetAccess
      );
      return action
        ? { status: "available", version: action.version }
        : {
            status: "unavailable",
            diagnostic: `Action type '${dependency.id}' is not available in project '${context.scope.projectId}'.`,
            version: registry.version
          };
    }
  };

  const toolResolver: PlatformOperationalApplicationDependencyResolver = {
    id: "core.tools",
    supports: (dependency) => dependency.kind === "tool",
    resolve: async (dependency) => {
      if (!options.tools) {
        return { status: "unavailable", diagnostic: "core.tools is not installed." };
      }
      return options.tools.describe(dependency.id)
        ? { status: "available" }
        : { status: "unavailable", diagnostic: `Tool '${dependency.id}' is not registered.` };
    }
  };

  return [ontologyResolver, objectSetResolver, actionResolver, toolResolver];
}

async function projectOntologyRegistry(ontology: PlatformOntologyService, projectId: string) {
  return scopeOntologyRegistryForProject(
    ontology.registry({ projectId, scope: "project" }),
    projectId
  );
}

async function actionTypeRegistry(
  options: PlatformOperationalApplicationRuntimeOptions,
  projectId: string
) {
  return operationalApplicationActionRegistry({
    actions: options.actions!,
    projectId,
    foundryConfig: options.foundryConfig,
    persistence: options.persistence,
    objectSetAccess: options.objectSetAccess
  });
}

async function resolveApplicationDependency(
  dependency: PlatformApplicationDependency,
  context: PlatformOperationalApplicationDependencyResolverContext,
  options: PlatformOperationalApplicationRuntimeOptions | undefined,
  resolvers: PlatformOperationalApplicationDependencyResolver[]
): Promise<PlatformOperationalApplicationDependency> {
  const structural = structuralDependency(dependency, options);
  if (structural) return structural;
  if (!ASSET_DEPENDENCY_KINDS.has(dependency.kind as PlatformApplicationReferenceKind)) {
    return {
      ...dependency,
      status: "declared",
      diagnostic: `No operational dependency resolver is registered for '${dependency.kind}'.`
    };
  }
  const resolver = resolvers.find((candidate) => candidate.supports(dependency));
  if (!resolver) {
    return {
      ...dependency,
      status: "declared",
      diagnostic: "The published application declares this asset; live scoped resolution is not configured."
    };
  }
  const resolvedAt = nowIso();
  try {
    const result = await resolver.resolve(dependency, context);
    return {
      ...dependency,
      status: result.status,
      ...(result.diagnostic ? { diagnostic: result.diagnostic } : {}),
      resolution: {
        resolver: resolver.id,
        resolvedAt,
        ...(result.version ? { version: result.version } : {})
      }
    };
  } catch (error) {
    return {
      ...dependency,
      status: "unavailable",
      diagnostic: `${resolver.id} failed to resolve '${dependency.id}': ${error instanceof Error ? error.message : String(error)}`,
      resolution: { resolver: resolver.id, resolvedAt }
    };
  }
}

export async function buildOperationalApplicationBootstrap(
  applications: PlatformApplicationRegistryService,
  applicationId: string,
  filters: PlatformProjectContextFilters & { projectId: string },
  options?: PlatformOperationalApplicationRuntimeOptions
): Promise<PlatformOperationalApplicationBootstrapResponse> {
  const response = await applications.get(applicationId, filters);
  const context = response.app ? { application: response.app, scope: filters } : null;
  const resolvers = options
    ? [...(options.resolvers ?? []), ...createPlatformOperationalApplicationDependencyResolvers(options)]
    : [];
  const dependencies = context
    ? await mapWithConcurrency(
        response.app!.dependencies,
        OPERATIONAL_APPLICATION_DEPENDENCY_CONCURRENCY,
        (dependency) => resolveApplicationDependency(dependency, context, options, resolvers)
      )
    : [];
  const required = dependencies.filter((dependency) => dependency.required);
  const unavailable = required.filter((dependency) => dependency.status === "unavailable").length;
  const declared = required.filter((dependency) => dependency.status === "declared").length;
  const available = required.filter((dependency) => dependency.status === "available").length;
  const diagnostics = [...response.provenance.diagnostics];
  for (const dependency of required.filter((candidate) => candidate.status === "unavailable")) {
    diagnostics.push(
      `${dependency.kind} '${dependency.id}' is unavailable${dependency.diagnostic ? `: ${dependency.diagnostic}` : "."}`
    );
  }
  if (declared > 0) {
    diagnostics.push(`${declared} required application dependencies are declared but still require scoped live resolution.`);
  }
  const state = !response.app || response.app.status !== "published" || unavailable > 0
    ? "blocked"
    : declared > 0
      ? "degraded"
      : "ready";
  return {
    ok: true,
    kind: "platform_operational_application_bootstrap",
    generatedAt: nowIso(),
    application: response.app,
    scope: {
      projectId: filters.projectId,
      ...(filters.resourceId ? { resourceId: filters.resourceId } : {}),
      ...(filters.resourceType ? { resourceType: filters.resourceType } : {})
    },
    manifest: response.app ? runtimeManifest(response.app, filters, options) : null,
    readiness: {
      state,
      required: required.length,
      available,
      declared,
      unavailable
    },
    dependencies,
    diagnostics
  };
}
