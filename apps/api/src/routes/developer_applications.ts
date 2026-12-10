import {bodylessMutationRequestSchema} from "../http/bodyless_mutation_request_schema.js";
import {readJsonBodyWithLimitAndSchema} from "../http/route_helpers.js";
import type { IncomingMessage, ServerResponse } from "node:http";
import type {
  DeveloperApplicationArchiveRequest,
  DeveloperApplicationBindingCreateRequest,
  DeveloperApplicationBindingResponse,
  DeveloperApplicationBindingsResponse,
  DeveloperApplicationCreateRequest,
  DeveloperApplicationLongLivedTokenCreateRequest,
  DeveloperApplicationLongLivedTokenCredentialApiResponse,
  DeveloperApplicationLongLivedTokenResponse,
  DeveloperApplicationLongLivedTokensResponse,
  DeveloperApplicationMarketplaceInstallRequest,
  DeveloperApplicationMarketplaceInstallResponse,
  DeveloperApplicationHostingAssetResponse,
  DeveloperApplicationHostingAssetsResponse,
  DeveloperApplicationResourceSelectionRequest,
  DeveloperApplicationTokenIssueRequest,
  DeveloperApplicationTokenResponse,
  DeveloperApplicationsResponse,
  DeveloperApplicationResponse,
  DeveloperApplicationUpdateRequest,
  DeveloperApplicationValidationResponse,
  DeveloperApplicationUsageResponse,
  OsdkCompatibilityAuditResponse,
  OsdkCompatibilityAuditsResponse,
  OsdkGenerationRequest,
  OsdkGenerationResponse,
  OsdkVersionResponse,
  OsdkVersionsResponse
} from "#shared/developer-applications";
import { sendJson } from "../http/http.js";
import { resolveDeveloperApplicationRuntimeBinding } from "./developer-applications/developer_application_runtime_binding.js";
import { requireMultipartFile } from "../http/multipart.js";
import {
  HttpRouteError,
  matchRoutePath,
  readJsonBodyWithSchema,
  readPositiveIntegerQueryParam,
  sendRouteError
} from "../http/route_helpers.js";
import type {
  DeveloperApplicationAccessContext,
  DeveloperApplicationService
} from "../platform/developer-applications/developer_application_service.js";
import { requireRouteProjectAccess } from "./access/route_project_access.js";
import {requireRouteSessionUser} from "./route_auth.js";
import {bindVerifiedPlatformObjectAccess} from "../platform/identity/access/platform_verified_object_access.js";
import {bindToolRouteModelAccess} from "./capabilities/tool_model_access.js";
import type {PlatformObjectSetAccessRequest} from "#shared/objects";
import {
  handleDeveloperApplicationAuthorizationClientRoutes,
  type DeveloperApplicationRouteAccessContext
} from "./developer-applications/developer_application_authorization_client_routes.js";
import {
  developerApplicationArchiveRequestBodySchema,
  developerApplicationBindingCreateRequestBodySchema,
  developerApplicationCreateRequestBodySchema,
  developerApplicationLongLivedTokenCreateRequestBodySchema,
  developerApplicationMarketplaceInstallRequestBodySchema,
  developerApplicationResourceSelectionRequestBodySchema,
  developerApplicationTokenIssueRequestBodySchema,
  developerApplicationUpdateRequestBodySchema,
  osdkGenerationRequestBodySchema
} from "./developer-applications/developer_application_request_schemas.js";

const DEVELOPER_APPLICATION_HOSTING_ASSET_MAX_BYTES = 64 * 1024 * 1024;

interface DeveloperApplicationRouteContext extends DeveloperApplicationRouteAccessContext {
  developerApplications: DeveloperApplicationService;
}

export async function handleDeveloperApplicationRoutes(
  request: IncomingMessage,
  response: ServerResponse,
  url: URL,
  context: DeveloperApplicationRouteContext
): Promise<boolean> {
  if (!url.pathname.startsWith("/api/developer-applications")) return false;

  try {
    const runtimeBinding = matchRoutePath(url, "/api/developer-applications/:applicationId/runtime-binding");
    if (runtimeBinding && request.method === "GET") {
      for (const key of url.searchParams.keys()) {
        if (key !== "semver") throw new HttpRouteError("unsupported runtime binding query", 400);
      }
      if (url.searchParams.has("semver") && !url.searchParams.get("semver")?.trim())
        throw new HttpRouteError("semver must not be empty", 400);
      const binding = await resolveDeveloperApplicationRuntimeBinding(request, runtimeBinding.applicationId,
        url.searchParams.get("semver"), context, projectId => routeAccess(request, projectId, "read", context));
      response.setHeader("Cache-Control", "private, no-store");
      sendJson(response, binding);
      return true;
    }
    if (url.pathname === "/api/developer-applications" && request.method === "GET") {
      const projectId = requiredProjectId(url.searchParams.get("projectId"));
      const access = await routeAccess(request, projectId, "read", context);
      const applications = await context.developerApplications.list(
        projectId,
        readPositiveIntegerQueryParam(url, "limit", 100),
        access
      );
      const body: DeveloperApplicationsResponse = {
        ok: true,
        kind: "developer_applications",
        generatedAt: new Date().toISOString(),
        total: applications.length,
        applications
      };
      sendJson(response, body);
      return true;
    }

    if (url.pathname === "/api/developer-applications" && request.method === "POST") {
      const body = await readJsonBodyWithSchema(request, developerApplicationCreateRequestBodySchema) as DeveloperApplicationCreateRequest;
      const access = await routeAccess(request, requiredProjectId(body.projectId), "write", context);
      sendJson(response, applicationResponse(await context.developerApplications.create(body, access)), 201);
      return true;
    }

    if (url.pathname === "/api/developer-applications/marketplace/install" && request.method === "POST") {
      const body = await readJsonBodyWithSchema(request, developerApplicationMarketplaceInstallRequestBodySchema) as DeveloperApplicationMarketplaceInstallRequest;
      const access = await routeAccess(request, requiredProjectId(body.projectId), "write", context);
      const installed: DeveloperApplicationMarketplaceInstallResponse = await context.developerApplications.installMarketplacePackage(body, access);
      sendJson(response, installed, 201);
      return true;
    }

    if (await handleDeveloperApplicationAuthorizationClientRoutes(request, response, url, context, {
      routeAccess
    })) return true;

    const applicationId = applicationRouteId(url);
    const projectId = requiredProjectId(url.searchParams.get("projectId"));

    const resourceRoute = matchRoutePath(url, "/api/developer-applications/:applicationId/resources");
    if (resourceRoute && request.method === "PUT") {
      const access = await routeAccess(request, projectId, "write", context);
      const body = await readJsonBodyWithSchema(request, developerApplicationResourceSelectionRequestBodySchema) as DeveloperApplicationResourceSelectionRequest;
      sendJson(response, applicationResponse(await context.developerApplications.replaceResources(
        resourceRoute.applicationId,
        body,
        access
      )));
      return true;
    }

    const validationRoute = matchRoutePath(url, "/api/developer-applications/:applicationId/validate");
    if (validationRoute && request.method === "POST") {
      const access = await routeAccess(request, projectId, "write", context);
      await readJsonBodyWithLimitAndSchema(request, 1024, bodylessMutationRequestSchema);
      const validation = await context.developerApplications.validate(validationRoute.applicationId, access);
      const body: DeveloperApplicationValidationResponse = {
        ok: true,
        kind: "developer_application_validation",
        generatedAt: new Date().toISOString(),
        validation
      };
      sendJson(response, body, validation.ok ? 200 : 422);
      return true;
    }

    const archiveRoute = matchRoutePath(url, "/api/developer-applications/:applicationId/archive");
    if (archiveRoute && request.method === "POST") {
      const access = await routeAccess(request, projectId, "write", context);
      const body = await readJsonBodyWithSchema(request, developerApplicationArchiveRequestBodySchema) as DeveloperApplicationArchiveRequest;
      sendJson(response, applicationResponse(await context.developerApplications.archive(archiveRoute.applicationId, body, access)));
      return true;
    }

    const generationCollectionRoute = matchRoutePath(url, "/api/developer-applications/:applicationId/sdk-generations");
    if (generationCollectionRoute && request.method === "POST") {
      const access = await routeAccess(request, projectId, "write", context);
      const body = await readJsonBodyWithSchema(request, osdkGenerationRequestBodySchema) as OsdkGenerationRequest;
      const generation = await context.developerApplications.generate(generationCollectionRoute.applicationId, body, access);
      sendJson(response, generationResponse(generation), 202);
      return true;
    }

    const tokenRoute = matchRoutePath(url, "/api/developer-applications/:applicationId/tokens");
    if (tokenRoute && request.method === "POST") {
      const access = await routeAccess(request, projectId, "write", context);
      const token = await context.developerApplications.issueToken(
        tokenRoute.applicationId,
        await readJsonBodyWithSchema(request, developerApplicationTokenIssueRequestBodySchema) as DeveloperApplicationTokenIssueRequest,
        access
      );
      const body: DeveloperApplicationTokenResponse = {
        ok: true,
        kind: "developer_application_token",
        generatedAt: new Date().toISOString(),
        token
      };
      sendJson(response, body, 201);
      return true;
    }

    const longLivedTokenCollectionRoute = matchRoutePath(
      url,
      "/api/developer-applications/:applicationId/long-lived-tokens"
    );
    if (longLivedTokenCollectionRoute && request.method === "GET") {
      const access = await routeAccess(request, projectId, "read", context);
      const tokens = await context.developerApplications.listLongLivedTokens(
        longLivedTokenCollectionRoute.applicationId,
        readPositiveIntegerQueryParam(url, "limit", 100),
        access
      );
      const body: DeveloperApplicationLongLivedTokensResponse = {
        ok: true,
        kind: "developer_application_long_lived_tokens",
        generatedAt: new Date().toISOString(),
        total: tokens.length,
        tokens
      };
      sendJson(response, body);
      return true;
    }
    if (longLivedTokenCollectionRoute && request.method === "POST") {
      const access = await routeAccess(request, projectId, "write", context);
      const credential = await context.developerApplications.createLongLivedToken(
        longLivedTokenCollectionRoute.applicationId,
        await readJsonBodyWithSchema(request, developerApplicationLongLivedTokenCreateRequestBodySchema) as DeveloperApplicationLongLivedTokenCreateRequest,
        access
      );
      const body: DeveloperApplicationLongLivedTokenCredentialApiResponse = {
        ok: true,
        kind: "developer_application_long_lived_token_credential",
        generatedAt: new Date().toISOString(),
        credential
      };
      sendJson(response, body, 201);
      return true;
    }

    const longLivedTokenRoute = matchRoutePath(
      url,
      "/api/developer-applications/:applicationId/long-lived-tokens/:tokenId"
    );
    if (longLivedTokenRoute && request.method === "DELETE") {
      const access = await routeAccess(request, projectId, "write", context);
      await readJsonBodyWithLimitAndSchema(request, 1024, bodylessMutationRequestSchema);
      const token = await context.developerApplications.revokeLongLivedToken(
        longLivedTokenRoute.applicationId,
        longLivedTokenRoute.tokenId,
        access
      );
      const body: DeveloperApplicationLongLivedTokenResponse = {
        ok: true,
        kind: "developer_application_long_lived_token",
        generatedAt: new Date().toISOString(),
        token
      };
      sendJson(response, body);
      return true;
    }

    const hostingAssetCollectionRoute = matchRoutePath(
      url,
      "/api/developer-applications/:applicationId/hosting-assets"
    );
    const marketplacePackageRoute = matchRoutePath(
      url,
      "/api/developer-applications/:applicationId/marketplace-package"
    );
    if (marketplacePackageRoute && request.method === "GET") {
      const access = await routeAccess(request, projectId, "read", context);
      sendJson(response, await context.developerApplications.exportMarketplacePackage(marketplacePackageRoute.applicationId, access));
      return true;
    }
    if (hostingAssetCollectionRoute && request.method === "GET") {
      const access = await routeAccess(request, projectId, "read", context);
      const assets = await context.developerApplications.listHostingAssets(
        hostingAssetCollectionRoute.applicationId,
        readPositiveIntegerQueryParam(url, "limit", 100),
        access
      );
      const body: DeveloperApplicationHostingAssetsResponse = {
        ok: true,
        kind: "developer_application_hosting_assets",
        generatedAt: new Date().toISOString(),
        total: assets.length,
        assets
      };
      sendJson(response, body);
      return true;
    }
    if (hostingAssetCollectionRoute && request.method === "POST") {
      const access = await routeAccess(request, projectId, "write", context);
      const upload = requireMultipartFile(request, DEVELOPER_APPLICATION_HOSTING_ASSET_MAX_BYTES, "website asset");
      const asset = await context.developerApplications.uploadHostingAsset(
        hostingAssetCollectionRoute.applicationId,
        {
          content: await upload.readBuffer(DEVELOPER_APPLICATION_HOSTING_ASSET_MAX_BYTES),
          fileName: upload.fileName,
          mediaType: upload.mimeType
        },
        access
      );
      const body: DeveloperApplicationHostingAssetResponse = {
        ok: true,
        kind: "developer_application_hosting_asset",
        generatedAt: new Date().toISOString(),
        asset
      };
      sendJson(response, body, 201);
      return true;
    }

    const hostingDeployRoute = matchRoutePath(
      url,
      "/api/developer-applications/:applicationId/hosting-assets/:assetId/deploy"
    );
    if (hostingDeployRoute && request.method === "POST") {
      const access = await routeAccess(request, projectId, "write", context);
      await readJsonBodyWithLimitAndSchema(request, 1024, bodylessMutationRequestSchema);
      const asset = await context.developerApplications.deployHostingAsset(
        hostingDeployRoute.applicationId,
        hostingDeployRoute.assetId,
        access
      );
      const body: DeveloperApplicationHostingAssetResponse = {
        ok: true,
        kind: "developer_application_hosting_asset",
        generatedAt: new Date().toISOString(),
        asset
      };
      sendJson(response, body);
      return true;
    }

    const hostingDomainApprovalRoute = matchRoutePath(
      url,
      "/api/developer-applications/:applicationId/hosting-domain/approve"
    );
    if (hostingDomainApprovalRoute && request.method === "POST") {
      const access = await routeAccess(request, projectId, "write", context);
      await readJsonBodyWithLimitAndSchema(request, 1024, bodylessMutationRequestSchema);
      sendJson(response, applicationResponse(await context.developerApplications.approveHostingDomain(
        hostingDomainApprovalRoute.applicationId,
        access
      )));
      return true;
    }

    const hostingFileRoute = matchRoutePath(
      url,
      "/api/developer-applications/:applicationId/hosting-assets/:assetId/files"
    );
    if (hostingFileRoute && request.method === "GET") {
      const access = await routeAccess(request, projectId, "read", context);
      const file = await context.developerApplications.readHostingAssetFile(
        hostingFileRoute.applicationId,
        hostingFileRoute.assetId,
        url.searchParams.get("path") ?? "index.html",
        access
      );
      response.writeHead(200, {
        "Cache-Control": hostingFileRoute.assetId === "production" ? "private, max-age=300" : "private, no-store",
        "Content-Length": file.content.length,
        "Content-Type": file.mediaType,
        "Content-Security-Policy": hostingContentSecurityPolicy(file.contentSecurityPolicy),
        "X-Content-Type-Options": "nosniff"
      });
      response.end(file.content);
      return true;
    }

    const generationRoute = matchRoutePath(url, "/api/developer-applications/:applicationId/sdk-generations/:generationId");
    if (generationRoute && request.method === "GET") {
      const access = await routeAccess(request, projectId, "read", context);
      const generation = await context.developerApplications.getGeneration(generationRoute.generationId, access);
      if (!generation || generation.applicationId !== generationRoute.applicationId) {
        throw new HttpRouteError("OSDK generation not found", 404);
      }
      sendJson(response, generationResponse(generation));
      return true;
    }

    const bindingCollectionRoute = matchRoutePath(url, "/api/developer-applications/:applicationId/bindings");
    if (bindingCollectionRoute && request.method === "GET") {
      const access = await routeAccess(request, projectId, "read", context);
      const bindings = await context.developerApplications.listBindings(
        bindingCollectionRoute.applicationId,
        readPositiveIntegerQueryParam(url, "limit", 100),
        access
      );
      const body: DeveloperApplicationBindingsResponse = {
        ok: true,
        kind: "developer_application_bindings",
        generatedAt: new Date().toISOString(),
        total: bindings.length,
        bindings
      };
      sendJson(response, body);
      return true;
    }
    if (bindingCollectionRoute && request.method === "POST") {
      const access = await routeAccess(request, projectId, "write", context);
      const binding = await context.developerApplications.createBinding(
        bindingCollectionRoute.applicationId,
        await readJsonBodyWithSchema(request, developerApplicationBindingCreateRequestBodySchema) as DeveloperApplicationBindingCreateRequest,
        access
      );
      const body: DeveloperApplicationBindingResponse = {
        ok: true,
        kind: "developer_application_binding",
        generatedAt: new Date().toISOString(),
        binding
      };
      sendJson(response, body, 201);
      return true;
    }

    const bindingRoute = matchRoutePath(url, "/api/developer-applications/:applicationId/bindings/:bindingId");
    if (bindingRoute && request.method === "DELETE") {
      const access = await routeAccess(request, projectId, "write", context);
      await readJsonBodyWithLimitAndSchema(request, 1024, bodylessMutationRequestSchema);
      const binding = await context.developerApplications.removeBinding(
        bindingRoute.applicationId,
        bindingRoute.bindingId,
        access
      );
      const body: DeveloperApplicationBindingResponse = {
        ok: true,
        kind: "developer_application_binding",
        generatedAt: new Date().toISOString(),
        binding
      };
      sendJson(response, body);
      return true;
    }

    const usageRoute = matchRoutePath(url, "/api/developer-applications/:applicationId/usage");
    if (usageRoute && request.method === "GET") {
      const access = await routeAccess(request, projectId, "read", context);
      const usage = await context.developerApplications.usage(
        usageRoute.applicationId,
        readPositiveIntegerQueryParam(url, "limit", 100),
        access
      );
      const body: DeveloperApplicationUsageResponse = {
        ok: true,
        kind: "developer_application_usage",
        generatedAt: new Date().toISOString(),
        usage
      };
      sendJson(response, body);
      return true;
    }

    const compatibilityAuditRoute = matchRoutePath(
      url,
      "/api/developer-applications/:applicationId/sdk-versions/:semver/compatibility-audits"
    );
    if (compatibilityAuditRoute && request.method === "POST") {
      const access = await routeAccess(request, projectId, "write", context);
      await readJsonBodyWithLimitAndSchema(request, 1024, bodylessMutationRequestSchema);
      const audit = await context.developerApplications.auditCompatibility(
        compatibilityAuditRoute.applicationId,
        compatibilityAuditRoute.semver,
        access
      );
      const body: OsdkCompatibilityAuditResponse = {
        ok: true,
        kind: "osdk_compatibility_audit",
        generatedAt: new Date().toISOString(),
        audit
      };
      sendJson(response, body, 201);
      return true;
    }
    if (compatibilityAuditRoute && request.method === "GET") {
      const access = await routeAccess(request, projectId, "read", context);
      const audits = await context.developerApplications.listCompatibilityAudits(
        compatibilityAuditRoute.applicationId,
        compatibilityAuditRoute.semver,
        readPositiveIntegerQueryParam(url, "limit", 100),
        access
      );
      const body: OsdkCompatibilityAuditsResponse = {
        ok: true,
        kind: "osdk_compatibility_audits",
        generatedAt: new Date().toISOString(),
        total: audits.length,
        audits
      };
      sendJson(response, body);
      return true;
    }

    const languageArtifactRoute = matchRoutePath(
      url,
      "/api/developer-applications/:applicationId/sdk-versions/:semver/artifacts/:language"
    );
    if (languageArtifactRoute && request.method === "GET") {
      const access = await routeAccess(request, projectId, "read", context);
      const artifact = await context.developerApplications.readArtifact(
        languageArtifactRoute.applicationId,
        languageArtifactRoute.semver,
        access,
        requiredArtifactLanguage(languageArtifactRoute.language)
      );
      sendSdkArtifact(response, artifact.artifact, artifact.content);
      return true;
    }

    const artifactRoute = matchRoutePath(url, "/api/developer-applications/:applicationId/sdk-versions/:semver/artifact");
    if (artifactRoute && request.method === "GET") {
      const access = await routeAccess(request, projectId, "read", context);
      const artifact = await context.developerApplications.readArtifact(artifactRoute.applicationId, artifactRoute.semver, access);
      sendSdkArtifact(response, artifact.artifact, artifact.content);
      return true;
    }

    const deprecateRoute = matchRoutePath(url, "/api/developer-applications/:applicationId/sdk-versions/:semver/deprecate");
    if (deprecateRoute && request.method === "POST") {
      const access = await routeAccess(request, projectId, "write", context);
      await readJsonBodyWithLimitAndSchema(request, 1024, bodylessMutationRequestSchema);
      sendJson(response, versionResponse(await context.developerApplications.updateVersionStatus(
        deprecateRoute.applicationId,
        deprecateRoute.semver,
        "deprecated",
        access
      )));
      return true;
    }

    const revokeRoute = matchRoutePath(url, "/api/developer-applications/:applicationId/sdk-versions/:semver/revoke");
    if (revokeRoute && request.method === "POST") {
      const access = await routeAccess(request, projectId, "write", context);
      await readJsonBodyWithLimitAndSchema(request, 1024, bodylessMutationRequestSchema);
      sendJson(response, versionResponse(await context.developerApplications.updateVersionStatus(
        revokeRoute.applicationId,
        revokeRoute.semver,
        "revoked",
        access
      )));
      return true;
    }

    const versionRoute = matchRoutePath(url, "/api/developer-applications/:applicationId/sdk-versions/:semver");
    if (versionRoute && request.method === "GET") {
      const access = await routeAccess(request, projectId, "read", context);
      const version = await context.developerApplications.getVersion(
        versionRoute.applicationId,
        versionRoute.semver,
        access
      );
      if (!version) throw new HttpRouteError("SDK version not found", 404);
      sendJson(response, versionResponse(version));
      return true;
    }

    const versionCollectionRoute = matchRoutePath(url, "/api/developer-applications/:applicationId/sdk-versions");
    if (versionCollectionRoute && request.method === "GET") {
      const access = await routeAccess(request, projectId, "read", context);
      const versions = await context.developerApplications.listVersions(
        versionCollectionRoute.applicationId,
        readPositiveIntegerQueryParam(url, "limit", 100),
        access
      );
      const body: OsdkVersionsResponse = {
        ok: true,
        kind: "osdk_versions",
        generatedAt: new Date().toISOString(),
        total: versions.length,
        versions
      };
      sendJson(response, body);
      return true;
    }

    const applicationRoute = matchRoutePath(url, "/api/developer-applications/:applicationId");
    if (applicationRoute && request.method === "GET") {
      const access = await routeAccess(request, projectId, "read", context);
      const application = await context.developerApplications.get(applicationRoute.applicationId, access);
      if (!application) throw new HttpRouteError("developer application not found", 404);
      sendJson(response, applicationResponse(application));
      return true;
    }
    if (applicationRoute && request.method === "PATCH") {
      const access = await routeAccess(request, projectId, "write", context);
      const body = await readJsonBodyWithSchema(request, developerApplicationUpdateRequestBodySchema) as DeveloperApplicationUpdateRequest;
      sendJson(response, applicationResponse(await context.developerApplications.update(applicationRoute.applicationId, body, access)));
      return true;
    }

    if (!applicationId) throw new HttpRouteError("developer application endpoint not found", 404);
    throw new HttpRouteError("developer application endpoint not found", 404);
  } catch (error) {
    sendRouteError(response, error);
    return true;
  }
}

function applicationRouteId(url: URL): string | undefined {
  return matchRoutePath(url, "/api/developer-applications/:applicationId")?.applicationId
    ?? matchRoutePath(url, "/api/developer-applications/:applicationId/resources")?.applicationId
    ?? matchRoutePath(url, "/api/developer-applications/:applicationId/validate")?.applicationId
    ?? matchRoutePath(url, "/api/developer-applications/:applicationId/archive")?.applicationId
    ?? matchRoutePath(url, "/api/developer-applications/:applicationId/sdk-generations")?.applicationId
    ?? matchRoutePath(url, "/api/developer-applications/:applicationId/tokens")?.applicationId
    ?? matchRoutePath(url, "/api/developer-applications/:applicationId/long-lived-tokens")?.applicationId
    ?? matchRoutePath(url, "/api/developer-applications/:applicationId/long-lived-tokens/:tokenId")?.applicationId
    ?? matchRoutePath(url, "/api/developer-applications/:applicationId/hosting-assets")?.applicationId
    ?? matchRoutePath(url, "/api/developer-applications/:applicationId/marketplace-package")?.applicationId
    ?? matchRoutePath(url, "/api/developer-applications/:applicationId/hosting-assets/:assetId/deploy")?.applicationId
    ?? matchRoutePath(url, "/api/developer-applications/:applicationId/hosting-domain/approve")?.applicationId
    ?? matchRoutePath(url, "/api/developer-applications/:applicationId/hosting-assets/:assetId/files")?.applicationId
    ?? matchRoutePath(url, "/api/developer-applications/:applicationId/sdk-generations/:generationId")?.applicationId
    ?? matchRoutePath(url, "/api/developer-applications/:applicationId/bindings")?.applicationId
    ?? matchRoutePath(url, "/api/developer-applications/:applicationId/bindings/:bindingId")?.applicationId
    ?? matchRoutePath(url, "/api/developer-applications/:applicationId/usage")?.applicationId
    ?? matchRoutePath(url, "/api/developer-applications/:applicationId/sdk-versions")?.applicationId
    ?? matchRoutePath(url, "/api/developer-applications/:applicationId/sdk-versions/:semver")?.applicationId
    ?? matchRoutePath(url, "/api/developer-applications/:applicationId/sdk-versions/:semver/compatibility-audits")?.applicationId
    ?? matchRoutePath(url, "/api/developer-applications/:applicationId/sdk-versions/:semver/artifact")?.applicationId
    ?? matchRoutePath(url, "/api/developer-applications/:applicationId/sdk-versions/:semver/artifacts/:language")?.applicationId
    ?? matchRoutePath(url, "/api/developer-applications/:applicationId/sdk-versions/:semver/deprecate")?.applicationId
    ?? matchRoutePath(url, "/api/developer-applications/:applicationId/sdk-versions/:semver/revoke")?.applicationId;
}

async function routeAccess(
  request: IncomingMessage,
  projectId: string,
  mode: "read" | "write",
  context: DeveloperApplicationRouteContext
): Promise<DeveloperApplicationAccessContext> {
  const access = await requireRouteProjectAccess(request, {
    auth: context.auth,
    projects: context.projects,
    scope: { projectId },
    mode,
    area: "developer application"
  });
  if (!access.actor) throw new HttpRouteError("authentication required", 401);
  const operationAccess: PlatformObjectSetAccessRequest = {organizationId: access.organizationId, spaceId: access.spaceId, projectId,
    mode: mode === "write" ? "use" : "read", principal: access.principal};
  bindToolRouteModelAccess(request, context.auth, await requireRouteSessionUser(request, context.auth), operationAccess, async () => undefined);
  return bindVerifiedPlatformObjectAccess({
    actor: access.actor,
    actorGroups: access.actorGroups,
    actorPermissions: access.actorPermissions,
    ...(access.principal.markingIds?.length
      ? { actorMarkingIds: access.principal.markingIds }
      : {}),
    organizationId: access.organizationId,
    projectId,
    principalSource: access.principalSource,
    spaceId: access.spaceId
  }, operationAccess);
}

function requiredProjectId(value: unknown): string {
  if (typeof value !== "string" || !value.trim()) throw new HttpRouteError("projectId is required", 400);
  return value.trim();
}

function applicationResponse(application: DeveloperApplicationResponse["application"]): DeveloperApplicationResponse {
  return {
    ok: true,
    kind: "developer_application",
    generatedAt: new Date().toISOString(),
    application
  };
}

function generationResponse(generation: OsdkGenerationResponse["generation"]): OsdkGenerationResponse {
  return {
    ok: true,
    kind: "osdk_generation",
    generatedAt: new Date().toISOString(),
    generation
  };
}

function versionResponse(version: OsdkVersionResponse["version"]): OsdkVersionResponse {
  return {
    ok: true,
    kind: "osdk_version",
    generatedAt: new Date().toISOString(),
    version
  };
}

function requiredArtifactLanguage(value: string): "typescript" | "python" | "java" {
  if (value === "typescript" || value === "python" || value === "java") return value;
  throw new HttpRouteError("unsupported SDK artifact language", 400);
}

function sendSdkArtifact(
  response: ServerResponse,
  artifact: { fileName: string; mimeType: string; sha256: string },
  content: Buffer
): void {
  response.writeHead(200, {
    "Cache-Control": "private, no-store",
    "Content-Disposition": contentDisposition(artifact.fileName),
    "Content-Length": content.length,
    "Content-Type": artifact.mimeType,
    "Digest": `sha-256=${Buffer.from(artifact.sha256, "hex").toString("base64")}`,
    "ETag": `\"sha256-${artifact.sha256}\"`,
    "X-Content-Type-Options": "nosniff",
    "X-Foundry-Artifact-Sha256": artifact.sha256
  });
  response.end(content);
}

function contentDisposition(fileName: string): string {
  const safe = fileName.replace(/[^A-Za-z0-9._-]/g, "_");
  return `attachment; filename=\"${safe}\"`;
}

function hostingContentSecurityPolicy(custom: string | undefined): string {
  const directives = new Map<string, string>([
    ["default-src", "default-src 'self'"],
    ["object-src", "object-src 'none'"],
    ["base-uri", "base-uri 'self'"],
    ["frame-ancestors", "frame-ancestors 'self'"]
  ]);
  for (const candidate of custom?.split(";") ?? []) {
    const directive = candidate.trim();
    if (!directive) continue;
    const name = directive.split(/\s+/, 1)[0]!.toLowerCase();
    if (["object-src", "base-uri", "frame-ancestors"].includes(name)) continue;
    directives.set(name, directive);
  }
  return [...directives.values()].join("; ");
}
