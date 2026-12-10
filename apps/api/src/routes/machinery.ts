import type { IncomingMessage, ServerResponse } from "node:http";
import type {
  MachineryRuntimeAnalysisRequest,
  MachineryRuntimeMiningRequest,
  MachineryRuntimeExploreRequest,
  MachineryRuntimePreflightRequest,
  MachineryRuntimeProcessOutputRequest,
  MachineryProcessLogSetupInstallRequest,
  MachineryProcessLogSetupPreflightRequest,
} from "#shared/machinery";
import type {
  PlatformOntologyService,
  PlatformMarketplaceService,
  PlatformPipelineService,
  PlatformObjectService,
} from "../core/runtime/platform_runtime_services.js";
import { sendJson } from "../http/http.js";
import { readJsonBodyWithSchema, sendRouteError } from "../http/route_helpers.js";
import {
  analyzeMachineryRuntime,
  mineMachineryRuntime,
  exploreMachineryRuntime,
  preflightMachineryRuntime,
  queryMachineryRuntimeProcessOutput,
} from "../machinery/machinery_runtime_preflight.js";
import type { PlatformAuthService } from "../platform/identity/platform_auth.js";
import {
  projectContextFiltersFromUrl,
} from "../platform/projects/access/project_context_filtering.js";
import type { PlatformProjectService } from "../platform/projects/platform_project_contract.js";
import { requireRouteProjectAccess } from "./access/route_project_access.js";
import { resolveRouteOntologyProjectAccess } from "./ontology/ontology_project_access.js";
import {
  listMachineryProcessLogSetupOptions,
  preflightMachineryProcessLogSetup,
  type MachineryProcessLogSetupDependencies,
} from "../machinery/machinery_process_log_setup.js";
import { installManagedMachineryProcessLog } from "../machinery/machinery_process_log_marketplace.js";
import { initializeManagedMachineryProcessLog } from "../machinery/machinery_process_log_marketplace.js";
import { readMachineryRetainedHistory } from "../machinery/machinery_retained_history.js";
import { readMachineryObjectEditHistory } from "../machinery/machinery_object_edit_history.js";
import {
  machineryProcessLogSetupRequestBodySchema,
  machineryRetainedHistoryRequestBodySchema,
  machineryRuntimeAnalysisRequestBodySchema,
  machineryRuntimeExploreRequestBodySchema,
  machineryRuntimeMiningRequestBodySchema,
  machineryRuntimePreflightRequestBodySchema,
  machineryRuntimeProcessOutputRequestBodySchema
} from "./machinery/machinery_request_schemas.js";

interface MachineryRouteContext {
  objects: PlatformObjectService;
  ontology: PlatformOntologyService;
  marketplace: PlatformMarketplaceService;
  pipeline: PlatformPipelineService;
  projects: PlatformProjectService;
  objectIndex?: MachineryProcessLogSetupDependencies["objectIndex"];
  auth?: PlatformAuthService;
}

export async function handleMachineryRoutes(
  request: IncomingMessage,
  response: ServerResponse,
  url: URL,
  context: MachineryRouteContext,
): Promise<boolean> {
  if (!url.pathname.startsWith("/api/machinery")) return false;

  try {
    if (request.method === "POST" && ["/api/machinery/process-log/retained-history", "/api/machinery/process-log/object-edit-history"].includes(url.pathname)) {
      const scope = projectContextFiltersFromUrl(url);
      if (!scope.projectId) {
        sendJson(response, {error:"Retained process history requires projectId."}, 400);
        return true;
      }
      const access = await requireRouteProjectAccess(request, {
        auth:context.auth, projects:context.projects, scope, mode:"read", area:"machinery"
      });
      const body = await readJsonBodyWithSchema(request, machineryRetainedHistoryRequestBodySchema);
      const reader = url.pathname.endsWith("/object-edit-history") ? readMachineryObjectEditHistory : readMachineryRetainedHistory;
      sendJson(response, await reader(context, {
        projectId:scope.projectId, projectAccess:access.accessOptions,
        objectAccess:{mode:"read", scope:"project", projectId:scope.projectId, principal:access.principal,
          organizationId:access.organizationId, spaceId:access.spaceId}
      }, body));
      return true;
    }
    if (request.method === "GET" && url.pathname === "/api/machinery/process-log/setup/options") {
      const scope = projectContextFiltersFromUrl(url);
      if (!scope.projectId) {
        sendJson(response, { error: "Machinery Process Log setup options require projectId." }, 400);
        return true;
      }
      const access = await requireRouteProjectAccess(request, {
        auth: context.auth,
        projects: context.projects,
        scope,
        mode: "read",
        area: "machinery",
      });
      sendJson(response, await listMachineryProcessLogSetupOptions({
        projects: context.projects,
      }, {
        projectId: scope.projectId,
        projectAccess: access.accessOptions,
      }));
      return true;
    }
    if (request.method === "POST" && url.pathname === "/api/machinery/process-log/setup/preflight") {
      const scope = projectContextFiltersFromUrl(url);
      if (!scope.projectId) {
        sendJson(response, { error: "Machinery Process Log setup preflight requires projectId." }, 400);
        return true;
      }
      const access = await requireRouteProjectAccess(request, {
        auth: context.auth,
        projects: context.projects,
        scope,
        mode: "read",
        area: "machinery",
      });
      const body = await readJsonBodyWithSchema(request, machineryProcessLogSetupRequestBodySchema) as MachineryProcessLogSetupPreflightRequest;
      sendJson(response, await preflightMachineryProcessLogSetup({
        projects: context.projects,
        ontology: context.ontology,
        objectIndex: context.objectIndex,
      }, {
        projectId: scope.projectId,
        projectAccess: access.accessOptions,
      }, body));
      return true;
    }
    if (request.method === "POST" && url.pathname === "/api/machinery/process-log/setup/install") {
      const scope = projectContextFiltersFromUrl(url);
      if (!scope.projectId) {
        sendJson(response, { error: "Machinery Process Log installation requires projectId." }, 400);
        return true;
      }
      const ontologyAccess = await resolveRouteOntologyProjectAccess(request, {
        auth: context.auth,
        projects: context.projects,
        scope,
        area: "machinery",
      });
      const body = await readJsonBodyWithSchema(request, machineryProcessLogSetupRequestBodySchema) as MachineryProcessLogSetupInstallRequest;
      const access = ontologyAccess.access;
      sendJson(response, await installManagedMachineryProcessLog({
        projects: context.projects,
        ontology: context.ontology,
        marketplace: context.marketplace,
        pipeline: context.pipeline,
        objectIndex: context.objectIndex,
      }, {
        projectId: scope.projectId,
        projectAccess: access.accessOptions,
      }, body, access.actor!, {
        principalId: access.actor!,
        source: access.principalSource === "api_key" ? "api_key" : "verified_session",
        capabilities: {
          edit: ontologyAccess.capabilities.edit,
          review: ontologyAccess.capabilities.review,
          publish: ontologyAccess.capabilities.publish
        }
      }));
      return true;
    }
    if (request.method === "POST" && url.pathname === "/api/machinery/process-log/setup/initialize") {
      const scope = projectContextFiltersFromUrl(url);
      if (!scope.projectId) {
        sendJson(response, { error: "Machinery Process Log initialization requires projectId." }, 400);
        return true;
      }
      const ontologyAccess = await resolveRouteOntologyProjectAccess(request, {
        auth: context.auth,
        projects: context.projects,
        scope,
        area: "machinery",
      });
      const access = ontologyAccess.access;
      const body = await readJsonBodyWithSchema(request, machineryProcessLogSetupRequestBodySchema) as MachineryProcessLogSetupInstallRequest;
      sendJson(response, await initializeManagedMachineryProcessLog({
        projects: context.projects,
        ontology: context.ontology,
        pipeline: context.pipeline,
        marketplace: context.marketplace,
        objectIndex: context.objectIndex,
      }, {
        projectId: scope.projectId,
        projectAccess: access.accessOptions,
      }, body, access.actor!, {
        principalId: access.actor!,
        source: access.principalSource === "api_key" ? "api_key" : "verified_session",
        capabilities: {
          edit: ontologyAccess.capabilities.edit,
          review: ontologyAccess.capabilities.review,
          publish: ontologyAccess.capabilities.publish
        }
      }));
      return true;
    }
    if (request.method === "POST" && url.pathname === "/api/machinery/runtime/explore") {
      const scope = projectContextFiltersFromUrl(url);
      if (!scope.projectId || !scope.resourceId || scope.resourceType !== "runtime-machinery") {
        sendJson(response, {
          error: "Machinery runtime requires projectId, resourceId, and resourceType runtime-machinery.",
        }, 400);
        return true;
      }
      const access = await requireRouteProjectAccess(request, {
        auth: context.auth,
        projects: context.projects,
        scope,
        mode: "read",
        area: "machinery",
      });
      const body = await readJsonBodyWithSchema(request, machineryRuntimeExploreRequestBodySchema) as MachineryRuntimeExploreRequest;
      sendJson(response, await exploreMachineryRuntime({
        projects: context.projects,
        objects: context.objects,
      }, {
        projectId: scope.projectId,
        machineryResourceId: scope.resourceId,
        projectAccess: access.accessOptions,
        objectAccess: {
          mode: "read",
          principal: access.principal,
          organizationId: access.organizationId,
          spaceId: access.spaceId,
          projectId: scope.projectId,
          scope: "project",
        },
      }, body));
      return true;
    }
    if (request.method === "POST" && url.pathname === "/api/machinery/runtime/output") {
      const scope = projectContextFiltersFromUrl(url);
      if (!scope.projectId || !scope.resourceId || scope.resourceType !== "runtime-machinery") {
        sendJson(response, {
          error: "Machinery runtime requires projectId, resourceId, and resourceType runtime-machinery.",
        }, 400);
        return true;
      }
      const access = await requireRouteProjectAccess(request, {
        auth: context.auth,
        projects: context.projects,
        scope,
        mode: "read",
        area: "machinery",
      });
      const body = await readJsonBodyWithSchema(request, machineryRuntimeProcessOutputRequestBodySchema) as MachineryRuntimeProcessOutputRequest;
      sendJson(response, await queryMachineryRuntimeProcessOutput({
        projects: context.projects,
        objects: context.objects,
      }, {
        projectId: scope.projectId,
        machineryResourceId: scope.resourceId,
        projectAccess: access.accessOptions,
        objectAccess: {
          mode: "read",
          principal: access.principal,
          organizationId: access.organizationId,
          spaceId: access.spaceId,
          projectId: scope.projectId,
          scope: "project",
        },
      }, body));
      return true;
    }
    if (request.method === "POST" && url.pathname === "/api/machinery/runtime/analyze") {
      const scope = projectContextFiltersFromUrl(url);
      if (!scope.projectId || !scope.resourceId || scope.resourceType !== "runtime-machinery") {
        sendJson(response, {
          error: "Machinery runtime requires projectId, resourceId, and resourceType runtime-machinery.",
        }, 400);
        return true;
      }
      const access = await requireRouteProjectAccess(request, {
        auth: context.auth,
        projects: context.projects,
        scope,
        mode: "read",
        area: "machinery",
      });
      const body = await readJsonBodyWithSchema(request, machineryRuntimeAnalysisRequestBodySchema) as MachineryRuntimeAnalysisRequest;
      sendJson(response, await analyzeMachineryRuntime({
        projects: context.projects,
        objects: context.objects,
      }, {
        projectId: scope.projectId,
        machineryResourceId: scope.resourceId,
        projectAccess: access.accessOptions,
        objectAccess: {
          mode: "read",
          principal: access.principal,
          organizationId: access.organizationId,
          spaceId: access.spaceId,
          projectId: scope.projectId,
          scope: "project",
        },
      }, body));
      return true;
    }
    if (request.method === "POST" && url.pathname === "/api/machinery/runtime/mine") {
      const scope = projectContextFiltersFromUrl(url);
      if (!scope.projectId || !scope.resourceId || scope.resourceType !== "runtime-machinery") {
        sendJson(response, {
          error: "Machinery runtime requires projectId, resourceId, and resourceType runtime-machinery.",
        }, 400);
        return true;
      }
      const access = await requireRouteProjectAccess(request, {
        auth: context.auth,
        projects: context.projects,
        scope,
        mode: "read",
        area: "machinery",
      });
      const body = await readJsonBodyWithSchema(request, machineryRuntimeMiningRequestBodySchema) as MachineryRuntimeMiningRequest;
      sendJson(response, await mineMachineryRuntime({
        projects: context.projects,
        objects: context.objects,
      }, {
        projectId: scope.projectId,
        machineryResourceId: scope.resourceId,
        projectAccess: access.accessOptions,
        objectAccess: {
          mode: "read",
          principal: access.principal,
          organizationId: access.organizationId,
          spaceId: access.spaceId,
          projectId: scope.projectId,
          scope: "project",
        },
      }, body));
      return true;
    }
    if (request.method === "POST" && url.pathname === "/api/machinery/runtime/preflight") {
      const scope = projectContextFiltersFromUrl(url);
      if (!scope.projectId || !scope.resourceId || scope.resourceType !== "runtime-machinery") {
        sendJson(response, {
          error: "Machinery runtime requires projectId, resourceId, and resourceType runtime-machinery.",
        }, 400);
        return true;
      }
      const access = await requireRouteProjectAccess(request, {
        auth: context.auth,
        projects: context.projects,
        scope,
        mode: "read",
        area: "machinery",
      });
      const body = await readJsonBodyWithSchema(request, machineryRuntimePreflightRequestBodySchema) as MachineryRuntimePreflightRequest;
      sendJson(response, await preflightMachineryRuntime({
        projects: context.projects,
        objects: context.objects,
      }, {
        projectId: scope.projectId,
        machineryResourceId: scope.resourceId,
        projectAccess: access.accessOptions,
        objectAccess: {
          mode: "read",
          principal: access.principal,
          organizationId: access.organizationId,
          spaceId: access.spaceId,
          projectId: scope.projectId,
          scope: "project",
        },
      }, body));
      return true;
    }
    sendJson(response, { error: "Machinery route not found" }, 404);
    return true;
  } catch (error) {
    sendRouteError(response, error);
    return true;
  }
}
