import {handleFreeApplicationNativeOperationRoutes,nativeApplicationRouteAccess} from "./free-applications/free_application_native_operations.js";
import {handleFreeApplicationBoundReadRoutes} from "./free-applications/free_application_bound_read_operations.js";
import {handleFreeApplicationLogicRoutes} from "./free-applications/free_application_logic_operations.js";
import {freeApplicationLogicSelections} from "../platform/applications/access/free_application_logic_policy.js";
import {handleFreeApplicationConnectorReadRoutes} from "./free-applications/free_application_connector_read_operations.js";
import {freeApplicationReadSelectionSchema} from "../platform/applications/access/free_application_read_policy.js";
import {freeApplicationConnectorReadSelectionSchema} from "../platform/applications/access/free_application_connector_read_policy.js";
import {platformOperationAuthorityDigest as nativeBindingDigest} from "../platform/operations/platform_operation_project_authority.js";
import type { IncomingMessage, ServerResponse } from "node:http";
import { z } from "zod";
import {
  PLATFORM_FREE_APPLICATION_RESOURCE_TYPE,
  FREE_APPLICATION_SOURCE_LIMITS,
  type PlatformApplicationLaunchResponse,
  type PlatformFreeApplicationArtifactResponse,
  type PlatformFreeApplicationBridgePolicy,
  type PlatformFreeApplicationPublishRequest,
  type PlatformFreeApplicationPublishResponse,
  type PlatformFreeApplicationSourceResponse
} from "#shared/applications";
import type { PlatformProjectResourceRecord } from "#shared/projects";
import { projectPrincipalRole } from "../platform/projects/model/platform_project_model.js";
import { sendJson } from "../http/http.js";
import { HttpRouteError, matchRoutePath, readJsonBodyWithLimitAndSchema } from "../http/route_helpers.js";
import { requestIdSchema, requestJsonObjectSchema, requestStrictObject } from "../http/request_schema.js";
import { buildFreeApplicationHtml, freeApplicationDigest, freeApplicationFrameContentSecurityPolicy, freeApplicationSourcePath } from "../platform/applications/publication/free_application_build.js";
import { FREE_APPLICATION_SLUG_PATTERN, freeApplicationPublication, resolveFreeApplicationBridge } from "../platform/applications/publication/free_application_publication.js";
import { readFreeApplicationSources, saveFreeApplicationSources } from "../platform/applications/publication/free_application_source.js";
import { requireRouteProjectAccess } from "./access/route_project_access.js";
import { handleFreeApplicationTextExportRoutes } from "./free-applications/free_application_text_exports.js";
import { handleFreeApplicationHistoryRoutes } from "./free-applications/free_application_history.js";
import { handleFreeApplicationJobRoutes } from "./free-applications/free_application_jobs.js";
import {handleFreeApplicationStateRoutes} from "./free-applications/free_application_state.js";
import {handleFreeApplicationDrawingDocumentIndexRoutes} from "./free-applications/free_application_drawing_document_indices.js";
import {handleFreeApplicationResultRoutes} from "./free_application_results.js";
import type { FreeApplicationContext as FreeApplicationRouteContext } from "../platform/applications/runtime/free_application_context.js";
export type { FreeApplicationContext as FreeApplicationRouteContext } from "../platform/applications/runtime/free_application_context.js";

const sourceRequestSchema = requestStrictObject({
  expectedUpdatedAt: requestIdSchema.optional(),
  files: z.array(requestStrictObject({ path: z.string().min(1).max(FREE_APPLICATION_SOURCE_LIMITS.maxPathLength), content: z.string().min(1).max(FREE_APPLICATION_SOURCE_LIMITS.maxBytes) })).min(1).max(FREE_APPLICATION_SOURCE_LIMITS.maxFiles)
});
const nativeSelectionSchema=requestStrictObject({alias:z.string().regex(/^[a-zA-Z][a-zA-Z0-9_-]{0,63}$/u),operation:requestStrictObject({operationId:requestIdSchema,apiName:requestIdSchema,version:requestIdSchema,contractDigest:z.string().regex(/^[a-f0-9]{64}$/u),owner:requestStrictObject({kind:z.literal("platform"),id:requestIdSchema,version:requestIdSchema})}),
 target:requestStrictObject({kind:z.literal("project_resource"),resourceId:requestIdSchema,resourceType:z.literal("upload-files")}),branchName:requestIdSchema.optional()});
const bridgeSchema = requestStrictObject({
  nativeOperations:z.array(nativeSelectionSchema).max(16).optional(),
  readOperations:z.array(freeApplicationReadSelectionSchema).max(16).optional(),
  connectorReadOperations:z.array(freeApplicationConnectorReadSelectionSchema).max(16).optional(),
  tools: z.array(requestIdSchema).max(16),
  resourceIds: z.array(requestIdSchema).max(100),
  uploadResourceId: requestIdSchema.optional(),
  agent: requestStrictObject({ agentId: requestIdSchema, resourceId: requestIdSchema, version: z.number().int().positive(),
    updatePolicy: z.enum(["compatible_cad_tools"]).optional() }).optional(),
  publicConfiguration: requestJsonObjectSchema.optional(),
  // Accepted for compatibility; canonical configurations are always derived server-side.
  toolConfigurations: z.record(z.string(), requestJsonObjectSchema).optional()
});
const publishRequestSchema = requestStrictObject({
  slug: z.string().min(1).max(80).regex(FREE_APPLICATION_SLUG_PATTERN),
  title: z.string().trim().min(1).max(200),
  description: z.string().max(2000),
  maturity: z.enum(["controlled_trial", "production"]).optional(),
  entryPoint: z.string().min(1).max(256).optional(),
  expectedUpdatedAt: requestIdSchema.optional(),
  bridge: bridgeSchema.optional()
});
const publicationLocks = new Map<string, Promise<unknown>>();

export async function handleFreeApplicationRoutes(request: IncomingMessage, response: ServerResponse, url: URL, context: FreeApplicationRouteContext): Promise<boolean> {
  if (!url.pathname.startsWith("/api/free-apps/")) return false;
  if (await handleFreeApplicationBoundReadRoutes(request,response,url,context)) return true;
  if (await handleFreeApplicationLogicRoutes(request,response,url,context)) return true;
  if (await handleFreeApplicationConnectorReadRoutes(request,response,url,context)) return true;
  if (await handleFreeApplicationNativeOperationRoutes(request,response,url,context)) return true;
  if (await handleFreeApplicationDrawingDocumentIndexRoutes(request,response,url,context)) return true;
  if (await handleFreeApplicationStateRoutes(request,response,url,context)) return true;
  if (await handleFreeApplicationResultRoutes(request,response,url,context)) return true;
  if (await handleFreeApplicationJobRoutes(request, response, url, context)) return true;
  if (await handleFreeApplicationHistoryRoutes(request, response, url, context)) return true;
  if (await handleFreeApplicationTextExportRoutes(request, response, url, context)) return true;
  const sourceRoute = matchRoutePath(url, "/api/free-apps/:resourceId/source");
  const publishRoute = matchRoutePath(url, "/api/free-apps/:resourceId/publish");
  const artifactRoute = matchRoutePath(url, "/api/free-apps/:resourceId/artifact");
  const launchRoute = matchRoutePath(url, "/api/free-apps/:resourceId/launch");
  const route = sourceRoute ?? publishRoute ?? artifactRoute ?? launchRoute;
  if (!route) throw new HttpRouteError("free application endpoint not found", 404);
  if (launchRoute) {
    response.setHeader("Cache-Control", "private, no-store");
    if (request.method !== "GET") throw new HttpRouteError("application launch revalidation method not allowed", 405);
  }
  const projectId = url.searchParams.get("projectId")?.trim();
  const write = request.method === "PUT" || request.method === "POST";
  const access = await requireRouteProjectAccess(request, {
    ...context,
    scope: { ...(projectId ? { projectId } : {}), resourceId: route.resourceId, resourceType: PLATFORM_FREE_APPLICATION_RESOURCE_TYPE },
    mode: write ? "write" : "read",
    area: "free application"
  });
  const projects = context.projects!;
  const resource = access.resource!;
  if (launchRoute) {
    // Initial slug discovery and ambiguity checks remain in the directory.
    // A bound frame revalidates only its exact project/resource on every call.
    if (!access.project || access.project.projectId !== projectId || access.project.status !== "active" || access.project.metadata?.directoryVisibility === "internal"
      || resource.projectId !== projectId || resource.resourceId !== launchRoute.resourceId || resource.status !== "active") {
      throw new HttpRouteError("application is unavailable or access is forbidden", 404);
    }
    const publication = freeApplicationPublication(resource);
    if (!publication) throw new HttpRouteError("application publication is unavailable", 409);
    await resolveFreeApplicationBridge({ projects, agents: context.agents, projectId: resource.projectId, access: access.accessOptions, bridge: publication.bridge });
    const result: PlatformApplicationLaunchResponse = {
      ok: true,
      kind: "platform_application_launch",
      generatedAt: new Date().toISOString(),
      application: {
        slug: publication.slug, title: publication.title, description: publication.description, experience: "react",
        maturity: publication.maturity, publicationStatus: "published", availability: "available", launchPath: `/apps/${publication.slug}`
      },
      binding: {
        applicationId: `free:${resource.resourceId}`, applicationVersion: publication.version, producer: "free-application",
        producerAppId: resource.resourceId, projectId: resource.projectId, resourceId: resource.resourceId, resourceType: PLATFORM_FREE_APPLICATION_RESOURCE_TYPE
      },
      artifact: {
        ...publication.artifact,
        loadPath: `/api/free-apps/${encodeURIComponent(resource.resourceId)}/artifact?${new URLSearchParams({ projectId: resource.projectId, version: String(publication.version) }).toString()}`
      },
      bridge: publication.bridge,
      provenance: { source: "platform.application-directory" }
    };
    sendJson(response, result);
    return true;
  }
  if (sourceRoute && request.method === "GET") {
    if (url.searchParams.get("revisionOnly") === "true") {
      sendJson(response, { projectId: resource.projectId, resourceId: resource.resourceId, resourceUpdatedAt: resource.updatedAt });
      return true;
    }
    sendJson(response, sourceResponse(resource, await readFreeApplicationSources(projects, resource, access.accessOptions)));
    return true;
  }
  if (sourceRoute && request.method === "PUT") {
    if (resource.projectId !== projectId || resource.resourceId !== sourceRoute.resourceId) {
      throw new HttpRouteError("free application write access is forbidden", 403);
    }
    const body = await readJsonBodyWithLimitAndSchema(request, FREE_APPLICATION_SOURCE_LIMITS.maxRequestBytes, sourceRequestSchema.extend({ draft: publishRequestSchema.nullable().optional() }));
    if (body.expectedUpdatedAt && body.expectedUpdatedAt !== resource.updatedAt) throw new HttpRouteError("application source changed; reload before saving", 409);
    const paths = new Set<string>();
    let bytes = 0;
    const files = body.files.map(file => {
      const path = freeApplicationSourcePath(file.path);
      if (paths.has(path)) throw new HttpRouteError("application source contains duplicate paths", 400);
      paths.add(path);
      if (Buffer.byteLength(file.content) > FREE_APPLICATION_SOURCE_LIMITS.maxFileBytes) throw new HttpRouteError("application source file exceeds 2 MiB", 413);
      bytes += Buffer.byteLength(file.content);
      return { fileName: path, mimeType: path.endsWith(".css") ? "text/css" : "text/plain", content: Buffer.from(file.content) };
    });
    if (bytes > FREE_APPLICATION_SOURCE_LIMITS.maxBytes) throw new HttpRouteError("application source exceeds 4 MiB", 413);
    const saved = await saveFreeApplicationSources(projects, resource, access.accessOptions, files, body.draft);
    sendJson(response, sourceResponse(saved.resource, saved.source));
    return true;
  }
  if (publishRoute && request.method === "POST") {
    if (!access.unrestricted && projectPrincipalRole(access.project!, { actor: access.actor, groups: access.actorGroups }) !== "owner") {
      throw new HttpRouteError("application publishing requires project owner or project.manage permission", 403);
    }
    const body = await readJsonBodyWithLimitAndSchema(request, 128 * 1024, publishRequestSchema);
    const key = `${access.organizationId}:${access.spaceId}:${resource.projectId}:${resource.resourceId}`;
    const result = await withPublicationLock(key, async () => {
      const current = (await projects.getResource!(resource.projectId, resource.resourceId, access.accessOptions)).resource;
      if (!current) throw new HttpRouteError("application resource is unavailable", 404);
      if (body.expectedUpdatedAt && body.expectedUpdatedAt !== current.updatedAt) throw new HttpRouteError("application source changed; reload before publishing", 409);
      if (!projects.commitFreeApplicationPublication || !projects.readResourceFileAtTransaction) throw new HttpRouteError("immutable application publication storage is unavailable", 503);
      const expectedUpdatedAt = current.updatedAt;
      const previous = freeApplicationPublication(current);
      const source = await readFreeApplicationSources(projects, current, access.accessOptions);
      if (!source.sourceTransactionId || !source.sourceTransactionCommittedAt || !source.files.length) {
        throw new HttpRouteError("application requires a committed source-file snapshot", 409);
      }
      const bridge = await resolveFreeApplicationBridge({
        projects,
        agents: context.agents,
        projectId: current.projectId,
        access: access.accessOptions,
        bridge: (body.bridge ?? { tools: [], resourceIds: [] }) as PlatformFreeApplicationBridgePolicy
      });
      const nativeSelections=body.bridge?.nativeOperations??[];
      const readSelections=body.bridge?.readOperations??[];
      const connectorSelections=body.bridge?.connectorReadOperations??[];
      const logicSelections=freeApplicationLogicSelections(bridge);
      if(logicSelections.length&&!context.logicConsumer)throw new HttpRouteError("Application calculation publishing is unavailable",503);
      if(nativeSelections.length&&!context.nativeConsumer)throw new HttpRouteError("Native application publishing is unavailable",503);
      if(readSelections.length&&!context.readConsumer)throw new HttpRouteError("Application read publishing is unavailable",503);
      if(connectorSelections.length&&!context.connectorReadConsumer)throw new HttpRouteError("Application connector read publishing is unavailable",503);
      const publicationAccess=nativeSelections.length||readSelections.length||connectorSelections.length||logicSelections.length?await nativeApplicationRouteAccess(request,context,access,current.projectId,current.resourceId,true):undefined;
      const logicAccess=logicSelections.length?publicationAccess:undefined;
      const preparedLogic=logicAccess?await context.logicConsumer!.prepareSelections(logicAccess,logicSelections):[];
      const nativeAccess=nativeSelections.length?publicationAccess:undefined;
      const prepared=nativeAccess?await context.nativeConsumer!.prepareSelections(nativeAccess,nativeSelections):[];
      const readAccess=readSelections.length?publicationAccess:undefined;
      const preparedReads=readAccess?await context.readConsumer!.prepareSelections(readAccess,readSelections):[];
      const connectorAccess=connectorSelections.length?publicationAccess:undefined;
      const preparedConnectors=connectorAccess?await context.connectorReadConsumer!.prepareSelections(connectorAccess,connectorSelections):[];
      const entryPoint = body.entryPoint ?? "App.tsx";
      const artifact = await buildFreeApplicationHtml({ files: source.files, entryPoint, title: body.title });
      const version = (previous?.version ?? 0) + 1;
      if(nativeAccess){
        const currentBindings=await context.nativeConsumer!.prepareSelections(nativeAccess,nativeSelections);
        if(nativeBindingDigest(prepared)!==nativeBindingDigest(currentBindings))throw new HttpRouteError("Native application source changed during build",409);
        bridge.nativeOperationBindings=context.nativeConsumer!.sealBindings(currentBindings,{organizationId:access.organizationId,spaceId:access.spaceId,projectId:current.projectId,applicationResourceId:current.resourceId,version,artifactSha256:artifact.sha256,sourceTransactionId:source.sourceTransactionId});
      }
      if(readAccess){
        const currentBindings=await context.readConsumer!.prepareSelections(readAccess,readSelections);
        if(nativeBindingDigest(preparedReads)!==nativeBindingDigest(currentBindings))throw new HttpRouteError("Application read source changed during build",409);
        bridge.readOperationBindings=context.readConsumer!.sealBindings(currentBindings,{organizationId:access.organizationId,spaceId:access.spaceId,projectId:current.projectId,applicationResourceId:current.resourceId,version,artifactSha256:artifact.sha256,sourceTransactionId:source.sourceTransactionId});
      }
      if(connectorAccess){
        const currentBindings=await context.connectorReadConsumer!.prepareSelections(connectorAccess,connectorSelections);
        if(nativeBindingDigest(preparedConnectors)!==nativeBindingDigest(currentBindings))throw new HttpRouteError("Application connector source changed during build",409);
        bridge.connectorReadOperationBindings=context.connectorReadConsumer!.sealBindings(currentBindings,{organizationId:access.organizationId,spaceId:access.spaceId,projectId:current.projectId,applicationResourceId:current.resourceId,version,artifactSha256:artifact.sha256,sourceTransactionId:source.sourceTransactionId});
      }
      if(logicAccess){const currentBindings=await context.logicConsumer!.prepareSelections(logicAccess,logicSelections);if(nativeBindingDigest(preparedLogic)!==nativeBindingDigest(currentBindings))throw new HttpRouteError("Application calculation changed during build",409);bridge.logicOperationBindings=context.logicConsumer!.sealBindings(currentBindings,{organizationId:access.organizationId,spaceId:access.spaceId,projectId:current.projectId,applicationResourceId:current.resourceId,version,artifactSha256:artifact.sha256,sourceTransactionId:source.sourceTransactionId});}
      const publication = await projects.commitFreeApplicationPublication(current.projectId, current.resourceId, {
        ...access.accessOptions,
        expectedUpdatedAt,
        sourceTransactionCommittedAt: source.sourceTransactionCommittedAt,
        artifact: { html: artifact.html, sha256: artifact.sha256 },
        publication: {
          schemaVersion: 1,
          version,
          slug: body.slug,
          title: body.title,
          description: body.description,
          maturity: body.maturity ?? "controlled_trial",
          entryPoint,
          sourceTransactionId: source.sourceTransactionId,
          sourceFiles: source.files.map(({ fileId, path, sha256 }) => ({ fileId, path, sha256 })),
          bridge
        }
      });
      const result: PlatformFreeApplicationPublishResponse = { ok: true, kind: "platform_free_application_publication", generatedAt: publication.publishedAt, projectId: current.projectId, resourceId: current.resourceId, publication, launchPath: `/apps/${publication.slug}` };
      return result;
    });
    sendJson(response, result, 201);
    return true;
  }
  if (artifactRoute && request.method === "GET") {
    const publication = freeApplicationPublication(resource);
    const version = Number(url.searchParams.get("version"));
    if (!publication || !Number.isSafeInteger(version) || publication.version !== version) throw new HttpRouteError("application publication changed or is unavailable", 409);
    const format = url.searchParams.get("format") ?? "json";
    if (format !== "json" && format !== "html") throw new HttpRouteError("unsupported application artifact format", 400);
    if (format === "html") {
      const expectedSha256 = url.searchParams.get("sha256");
      if (!expectedSha256 || !/^[a-f0-9]{64}$/u.test(expectedSha256)) throw new HttpRouteError("application frame requires its published artifact seal", 400);
      if (expectedSha256 !== publication.artifact.sha256) throw new HttpRouteError("application publication changed", 409);
    }
    await resolveFreeApplicationBridge({ projects, agents: context.agents, projectId: resource.projectId, access: access.accessOptions, bridge: publication.bridge });
    if (!projects.readResourceFileAtTransaction) throw new HttpRouteError("immutable application artifact storage is unavailable", 503);
    const artifact = await projects.readResourceFileAtTransaction(resource.projectId, resource.resourceId, publication.artifact.transactionId, publication.artifact.fileId, access.accessOptions);
    if (artifact.file.sha256 !== publication.artifact.sha256 || freeApplicationDigest(artifact.content) !== publication.artifact.sha256) throw new HttpRouteError("application artifact integrity check failed", 409);
    response.setHeader("Cache-Control", "private, no-store");
    if (format === "html") {
      response.setHeader("Content-Security-Policy", freeApplicationFrameContentSecurityPolicy(artifact.content.toString("utf8")));
      response.setHeader("X-Frame-Options", "SAMEORIGIN");
      response.setHeader("Content-Type", "text/html; charset=utf-8");
      response.setHeader("X-Content-Type-Options", "nosniff");
      response.setHeader("X-Content-Sha256", publication.artifact.sha256);
      response.statusCode = 200;
      response.end(artifact.content);
      return true;
    }
    const result: PlatformFreeApplicationArtifactResponse = { ok: true, kind: "platform_free_application_artifact", generatedAt: new Date().toISOString(), version: publication.version, sha256: publication.artifact.sha256, html: artifact.content.toString("utf8") };
    sendJson(response, result);
    return true;
  }
  throw new HttpRouteError("free application endpoint not found", 404);
}

function sourceResponse(resource: PlatformProjectResourceRecord, source: Pick<PlatformFreeApplicationSourceResponse, "files" | "sourceTransactionId">): PlatformFreeApplicationSourceResponse {
  return {
    ok: true,
    kind: "platform_free_application_source",
    generatedAt: new Date().toISOString(),
    projectId: resource.projectId,
    resourceId: resource.resourceId,
    resourceName: resource.name,
    resourceUpdatedAt: resource.updatedAt,
    sourceTransactionId: source.sourceTransactionId,
    files: source.files,
    publication: freeApplicationPublication(resource),
    draft: resource.metadata?.freeApplicationDraft && typeof resource.metadata.freeApplicationDraft === "object" ? resource.metadata.freeApplicationDraft as unknown as PlatformFreeApplicationPublishRequest : null
  };
}

async function withPublicationLock<T>(key: string, task: () => Promise<T>): Promise<T> {
  const previous = publicationLocks.get(key);
  const work = (async () => { if (previous) await previous.catch(() => undefined); return task(); })();
  publicationLocks.set(key, work);
  try { return await work; } finally { if (publicationLocks.get(key) === work) publicationLocks.delete(key); }
}
