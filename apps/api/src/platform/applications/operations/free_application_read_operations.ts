import { createHash } from "node:crypto";
import { PLATFORM_FREE_APPLICATION_RESOURCE_TYPE } from "#shared/applications";
import type { FreeApplicationContext } from "../runtime/free_application_context.js";
import { resolvePublishedFreeApplicationAuthority } from "../access/free_application_authority.js";
import type { PlatformOperationContribution, PlatformOperationContext, PlatformOperationOwnerContribution } from "../../operations/platform_operation_registry.js";
import { PlatformOperationError } from "../../operations/platform_operation_registry.js";
import { createPlatformOperationCursor } from "../../operations/platform_operation_cursor.js";

export const FREE_APPLICATION_FILES_OPERATION = "application.free-app.files.list.v1";
export const FREE_APPLICATION_PUBLICATION_OPERATION = "application.free-app.publication.inspect.v1";
const owner = { kind: "application" as const, id: "free-app", version: "1.0.0" };
const text = { type: "string", maxLength: 4096 };

export function freeApplicationReadOperationContributions(
  services: Pick<FreeApplicationContext, "projects" | "agents">,
  cursorOptions: Parameters<typeof createPlatformOperationCursor>[0] = {}
): PlatformOperationOwnerContribution {
  const cursor = createPlatformOperationCursor(cursorOptions);
  const authorizeTarget: NonNullable<PlatformOperationContribution["authorizeTarget"]> = async (_target, context) => {
    await resolvePublishedFreeApplicationAuthority(services, context);
  };
  const load = (input: Readonly<Record<string, unknown>>, context: PlatformOperationContext) => resolvePublishedFreeApplicationAuthority(services, context, {
    expectedApplicationVersion: input.expectedApplicationVersion as number, expectedArtifactSha256: input.expectedArtifactSha256 as string
  });
  const authorize: PlatformOperationContribution["authorize"] = async (input, context) => {
    const authority = await load(input, context);
    if (!authority.bridge.resourceIds.includes(input.sourceResourceId as string)) throw new PlatformOperationError("source_not_bound", "Source is outside the published application.", 403);
  };
  const authorizeResult: NonNullable<PlatformOperationContribution["authorizeResult"]> = async (_input, data, context) => {
    const current = await resolvePublishedFreeApplicationAuthority(services, context);
    if (!data || typeof data !== "object" || (data as { publicationFingerprint?: string }).publicationFingerprint !== current.fingerprint) {
      throw new PlatformOperationError("application_changed", "Application publication or its bound authority has changed.", 409);
    }
  };
  const inspect: PlatformOperationContribution = {
    definition: {
      operationId: "application.free-app.publication.inspect", apiName: FREE_APPLICATION_PUBLICATION_OPERATION, version: "1.0.0", owner,
      title: "Inspect published application capabilities", description: "Read the current application version, artifact seal and allowed resource/tool names before invoking its pinned operations. Private configuration is excluded.",
      scope: "project", resourceTypes: [PLATFORM_FREE_APPLICATION_RESOURCE_TYPE], resultAccess: "custom", effect: "read", execution: "sync",
      requiredPermissions: [], surfaces: ["mcp", "http", "agent"], sdk: { target: "project_resource" },
      inputSchema: { type: "object", properties: {}, additionalProperties: false },
      outputSchema: { type: "object", additionalProperties: false,
        required: ["applicationResourceId", "applicationVersion", "artifactSha256", "publicationFingerprint", "sourceResourceIds", "toolNames"],
        properties: { applicationResourceId: text, applicationVersion: { type: "integer", minimum: 1 },
          artifactSha256: { type: "string", pattern: "^[a-f0-9]{64}$" }, publicationFingerprint: { type: "string", pattern: "^[a-f0-9]{64}$" },
          sourceResourceIds: { type: "array", maxItems: 100, items: text }, toolNames: { type: "array", maxItems: 16, items: text },
          agent: { type: "object", additionalProperties: false, required: ["agentId", "resourceId", "version"],
            properties: { agentId: text, resourceId: text, version: { type: "integer", minimum: 1 } } } } }
    },
    isReady: () => Boolean(services.projects?.getProject && services.projects.getResource),
    authorize: async (_input, context) => { await resolvePublishedFreeApplicationAuthority(services, context); },
    authorizeTarget,
    authorizeResult,
    execute: async (_input, context) => {
      const current = await resolvePublishedFreeApplicationAuthority(services, context);
      return { applicationResourceId: current.resource.resourceId, applicationVersion: current.publication.version,
        artifactSha256: current.publication.artifact.sha256, publicationFingerprint: current.fingerprint,
        sourceResourceIds: current.bridge.resourceIds, toolNames: current.bridge.tools,
        ...(current.bridge.agent ? { agent: current.bridge.agent } : {}) };
    }
  };
  return { owner, operations: [inspect, {
    definition: {
      operationId: "application.free-app.files.list", apiName: FREE_APPLICATION_FILES_OPERATION, version: "1.0.0", owner,
      title: "List published application files", description: "List permitted file metadata from a source bound to an exact published application and its pinned Agent. File bytes and private tool configuration are excluded.",
      scope: "project", resourceTypes: [PLATFORM_FREE_APPLICATION_RESOURCE_TYPE], resultAccess: "custom", effect: "read", execution: "sync",
      requiredPermissions: [], surfaces: ["mcp", "http", "agent"], sdk: { target: "project_resource" },
      inputSchema: { type: "object", additionalProperties: false,
        required: ["expectedApplicationVersion", "expectedArtifactSha256", "sourceResourceId"],
        properties: { expectedApplicationVersion: { type: "integer", minimum: 1 }, expectedArtifactSha256: { type: "string", pattern: "^[a-f0-9]{64}$" },
          sourceResourceId: { type: "string", minLength: 1, maxLength: 200 }, limit: { type: "integer", minimum: 1, maximum: 100 },
          cursor: { type: "string", minLength: 1, maxLength: 8192 } } },
      outputSchema: { type: "object", additionalProperties: false, required: ["applicationVersion", "artifactSha256", "publicationFingerprint", "sourceResourceId", "items", "page"],
        properties: { applicationVersion: { type: "integer", minimum: 1 }, artifactSha256: { type: "string", pattern: "^[a-f0-9]{64}$" }, sourceResourceId: text,
          publicationFingerprint: { type: "string", pattern: "^[a-f0-9]{64}$" },
          items: { type: "array", maxItems: 100, items: { type: "object", additionalProperties: false,
            required: ["fileId", "fileName", "sha256", "sizeBytes", "createdAt"], properties: {
              fileId: text, fileName: text, sha256: { type: "string", pattern: "^[a-f0-9]{64}$" }, sizeBytes: { type: "integer", minimum: 0 },
              createdAt: text, mimeType: text } } },
          page: { type: "object", additionalProperties: false, required: ["limit", "nextCursor"],
            properties: { limit: { type: "integer", minimum: 1, maximum: 100 }, nextCursor: { type: ["string", "null"], maxLength: 8192 } } }
        } }
    },
    isReady: () => Boolean(services.projects?.getProject && services.projects.getResource && services.projects.listResourceFiles),
    authorize,
    authorizeTarget,
    authorizeResult,
    execute: async (input, context) => {
      const authority = await load(input, context);
      const sourceId = input.sourceResourceId as string;
      if (!authority.bridge.resourceIds.includes(sourceId)) throw new PlatformOperationError("source_not_bound", "Source is outside the published application.", 403);
      const binding = createHash("sha256").update(`${FREE_APPLICATION_FILES_OPERATION}\0${authority.fingerprint}\0${sourceId}`).digest("hex");
      const limit = input.limit as number | undefined ?? 50;
      const position = input.cursor ? cursor.decode(binding, input.cursor as string) : undefined;
      const result = await services.projects!.listResourceFiles(authority.resource.projectId, sourceId, {
        ...authority.sourceAccess, limit, ...(position ? { cursor: position } : {})
      });
      if (!result.ok || result.items.length > limit || result.items.some((item) => item.projectId !== authority.resource.projectId || item.resourceId !== sourceId)) {
        throw new PlatformOperationError("invalid_directory", "Application file directory returned an invalid scope.", 502);
      }
      const fresh = await load(input, context);
      if (fresh.fingerprint !== authority.fingerprint) throw new PlatformOperationError("application_changed", "Application changed while reading; reload its publication.", 409);
      return {
        applicationVersion: authority.publication.version, artifactSha256: authority.publication.artifact.sha256, publicationFingerprint: authority.fingerprint, sourceResourceId: sourceId,
        items: result.items.map((item) => ({ fileId: item.fileId, fileName: item.fileName, sha256: item.sha256, sizeBytes: item.sizeBytes, createdAt: item.createdAt,
          ...(item.mimeType ? { mimeType: item.mimeType } : {}) })),
        page: { limit, nextCursor: result.page.nextCursor ? cursor.encode(binding, result.page.nextCursor) : null }
      };
    }
  }] };
}
