import type { IncomingMessage, ServerResponse } from "node:http";
import { z } from "zod";
import {
  RUNTIME_NOTEPAD_RESOURCE_TYPE,
  isNotepadDocumentContentEnvelope,
  type NotepadDocumentContentEnvelope
} from "#shared/notepad";
import {
  exportNotepadDocx,
  importNotepadDocx,
  type NotepadDocxDiagnostic
} from "#notepad-runtime/docx";
import { sendJson } from "../../http/http.js";
import { HttpRouteError, matchRoutePath, readJsonBodyWithSchema } from "../../http/route_helpers.js";
import { requestRequiredTextSchema, requestStrictObject } from "../../http/request_schema.js";
import type { PlatformProjectAccessOptions, PlatformProjectService } from "../../platform/projects/platform_project_contract.js";
import {
  PLATFORM_PERMISSION_PROJECT_MANAGE,
  type PlatformAuthService
} from "../../platform/identity/platform_auth.js";
import {
  requireRouteSessionUser,
  routeSessionTenantScope,
  sessionHasPlatformPermission
} from "../../http/route_session_auth.js";
import { projectManageAccessElevation } from "../../platform/projects/access/platform_project_access_elevation.js";

const NOTEPAD_DOCX_ROUTE_MAX_BYTES = 6 * 1024 * 1024;

const notepadDocxExportRequestSchema = requestStrictObject({
  content: z.custom<NotepadDocumentContentEnvelope>(isNotepadDocumentContentEnvelope, "invalid Notepad document contract"),
  title: requestRequiredTextSchema.max(300).optional()
});
const notepadDocxImportRequestSchema = requestStrictObject({
  fileName: requestRequiredTextSchema.max(512).refine((value) => value.toLowerCase().endsWith(".docx"), "expected a .docx file"),
  contentBase64: z.string().min(1).max(Math.ceil(NOTEPAD_DOCX_ROUTE_MAX_BYTES * 4 / 3) + 4).regex(/^[A-Za-z0-9+/]+={0,2}$/u)
});

export interface PlatformNotepadDocxRouteContext {
  auth?: PlatformAuthService;
  projects: PlatformProjectService;
}

export async function handlePlatformNotepadDocxRoutes(
  request: IncomingMessage,
  response: ServerResponse,
  url: URL,
  context: PlatformNotepadDocxRouteContext
): Promise<boolean> {
  const exportRoute = matchRoutePath(url, "/api/projects/:projectId/resources/:resourceId/notepad-docx/export");
  const importRoute = matchRoutePath(url, "/api/projects/:projectId/resources/:resourceId/notepad-docx/import-preview");
  const route = exportRoute ?? importRoute;
  if (!route || request.method !== "POST") return false;
  if (!context.auth) throw new HttpRouteError("authentication required", 401);
  if (!context.projects.getResource || !context.projects.authorizeResource) {
    throw new HttpRouteError("Notepad DOCX project authorization is unavailable", 503);
  }
  const session = await requireRouteSessionUser(request, context.auth);
  const tenant = routeSessionTenantScope(session);
  const access: PlatformProjectAccessOptions = {
    actor: session.user.userId,
    actorGroups: uniqueText([...(session.principal?.groups ?? []), ...(session.user.groups ?? [])]),
    ...tenant,
    ...(sessionHasPlatformPermission(session, PLATFORM_PERMISSION_PROJECT_MANAGE)
      ? projectManageAccessElevation(session.user.userId)
      : {})
  };
  await context.projects.authorizeResource(route.projectId, route.resourceId, importRoute ? "update" : "read", access);
  const { resource } = await context.projects.getResource(route.projectId, route.resourceId, access);
  if (resource.resourceType !== RUNTIME_NOTEPAD_RESOURCE_TYPE) {
    throw new HttpRouteError("project resource is not a Notepad document", 409);
  }

  if (exportRoute) {
    const body = await readJsonBodyWithSchema(request, notepadDocxExportRequestSchema);
    const title = body.title ?? resource.name;
    const result = await exportNotepadDocx(body.content, {
      title,
      creator: session.user.displayName || session.user.username
    });
    sendJson(response, {
      kind: "foundry.notepad.docx.export",
      fileName: docxFileName(title),
      mimeType: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
      byteLength: result.bytes.byteLength,
      contentBase64: Buffer.from(result.bytes).toString("base64"),
      diagnostics: result.diagnostics
    });
    return true;
  }

  const body = await readJsonBodyWithSchema(request, notepadDocxImportRequestSchema);
  const fileName = body.fileName;
  const bytes = decodeBoundedBase64(body.contentBase64);
  let result: Awaited<ReturnType<typeof importNotepadDocx>>;
  try {
    result = await importNotepadDocx(bytes);
  } catch (error) {
    throw new HttpRouteError(error instanceof Error ? error.message : "DOCX import failed", 400);
  }
  sendJson(response, {
    kind: "foundry.notepad.docx.import-preview",
    fileName,
    title: result.title,
    document: result.document,
    pageSetup: result.pageSetup,
    diagnostics: result.diagnostics satisfies NotepadDocxDiagnostic[]
  });
  return true;
}

function decodeBoundedBase64(value: unknown): Uint8Array {
  if (typeof value !== "string" || !value || value.length > Math.ceil(NOTEPAD_DOCX_ROUTE_MAX_BYTES * 4 / 3) + 4
    || !/^[A-Za-z0-9+/]+={0,2}$/u.test(value)) {
    throw new HttpRouteError("DOCX contentBase64 is invalid or too large", 400);
  }
  const bytes = Buffer.from(value, "base64");
  if (!bytes.length || bytes.byteLength > NOTEPAD_DOCX_ROUTE_MAX_BYTES) {
    throw new HttpRouteError("DOCX file exceeds the 6 MB route limit", 413);
  }
  return bytes;
}

function docxFileName(title: string): string {
  const safe = title.replace(/[<>:"/\\|?*\u0000-\u001f]+/gu, "-").replace(/[. ]+$/gu, "").slice(0, 120) || "document";
  return `${safe}.docx`;
}

function uniqueText(values: string[]): string[] {
  return Array.from(new Set(values.map((value) => value.trim()).filter(Boolean)));
}
