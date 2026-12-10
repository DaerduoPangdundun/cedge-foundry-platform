import type { IncomingMessage, ServerResponse } from "node:http";
import type {
  OsdkRegistryPackageResponse,
  OsdkRegistryPackagesResponse
} from "#shared/developer-applications";
import { sendJson } from "../http/http.js";
import {
  HttpRouteError,
  matchRoutePath,
  readPositiveIntegerQueryParam,
  sendRouteError
} from "../http/route_helpers.js";
import type { DeveloperApplicationService } from "../platform/developer-applications/developer_application_service.js";
import type { PlatformAuthService } from "../platform/identity/platform_auth.js";
import type { PlatformProjectService } from "../platform/projects/platform_project_contract.js";
import { requireRouteProjectAccess } from "./access/route_project_access.js";

interface OsdkRegistryRouteContext {
  developerApplications: DeveloperApplicationService;
  projects?: PlatformProjectService;
  auth?: PlatformAuthService;
}

export async function handleOsdkRegistryRoutes(
  request: IncomingMessage,
  response: ServerResponse,
  url: URL,
  context: OsdkRegistryRouteContext
): Promise<boolean> {
  if (!url.pathname.startsWith("/api/osdk-registry")) return false;

  try {
    const projectId = requiredProjectId(url.searchParams.get("projectId"));
    const routeAccess = await requireRouteProjectAccess(request, {
      auth: context.auth,
      projects: context.projects,
      scope: { projectId },
      mode: "read",
      area: "OSDK registry"
    });
    if (!routeAccess.actor) throw new HttpRouteError("authentication required", 401);
    const access = {
      actor: routeAccess.actor,
      organizationId: routeAccess.organizationId,
      spaceId: routeAccess.spaceId,
      projectId,
      principalSource: routeAccess.principalSource
    };

    if (url.pathname === "/api/osdk-registry/packages" && request.method === "GET") {
      const packages = await context.developerApplications.listRegistryPackages(
        projectId,
        readPositiveIntegerQueryParam(url, "limit", 100),
        access
      );
      const body: OsdkRegistryPackagesResponse = {
        ok: true,
        kind: "osdk_registry_packages",
        generatedAt: new Date().toISOString(),
        total: packages.length,
        packages
      };
      sendJson(response, body);
      return true;
    }

    const languageArtifactRoute = matchRoutePath(
      url,
      "/api/osdk-registry/packages/:applicationId/versions/:semver/artifacts/:language"
    );
    if (languageArtifactRoute && request.method === "GET") {
      const artifact = await context.developerApplications.readArtifact(
        languageArtifactRoute.applicationId,
        languageArtifactRoute.semver,
        access,
        requiredArtifactLanguage(languageArtifactRoute.language)
      );
      sendRegistryArtifact(response, artifact.artifact, artifact.content);
      return true;
    }

    const artifactRoute = matchRoutePath(
      url,
      "/api/osdk-registry/packages/:applicationId/versions/:semver/artifact"
    );
    if (artifactRoute && request.method === "GET") {
      const artifact = await context.developerApplications.readArtifact(
        artifactRoute.applicationId,
        artifactRoute.semver,
        access
      );
      sendRegistryArtifact(response, artifact.artifact, artifact.content);
      return true;
    }

    const packageRoute = matchRoutePath(url, "/api/osdk-registry/packages/:applicationId");
    if (packageRoute && request.method === "GET") {
      const packageRecord = await context.developerApplications.getRegistryPackage(packageRoute.applicationId, access);
      if (!packageRecord) throw new HttpRouteError("OSDK registry package not found", 404);
      const body: OsdkRegistryPackageResponse = {
        ok: true,
        kind: "osdk_registry_package",
        generatedAt: new Date().toISOString(),
        package: packageRecord
      };
      sendJson(response, body);
      return true;
    }

    throw new HttpRouteError("OSDK registry endpoint not found", 404);
  } catch (error) {
    sendRouteError(response, error);
    return true;
  }
}

function requiredProjectId(value: unknown): string {
  if (typeof value !== "string" || !value.trim()) throw new HttpRouteError("projectId is required", 400);
  return value.trim();
}

function requiredArtifactLanguage(value: string): "typescript" | "python" {
  if (value === "typescript" || value === "python") return value;
  throw new HttpRouteError("unsupported SDK artifact language", 400);
}

function sendRegistryArtifact(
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
    "ETag": `"sha256-${artifact.sha256}"`,
    "X-Content-Type-Options": "nosniff",
    "X-Foundry-Artifact-Sha256": artifact.sha256,
    "X-Foundry-Registry": "foundry-internal"
  });
  response.end(content);
}

function contentDisposition(fileName: string): string {
  const safe = fileName.replace(/[^A-Za-z0-9._-]/g, "_");
  return `attachment; filename="${safe}"`;
}
