import { createHash } from "node:crypto";
import {isCadDrawingNumber,matchesCadDrawingNumber} from "./platform_core_runtime_cad_drawing_number.js";
import type { DataConnectionConnectorPreviewRecordsResponse, DataConnectionSourcePreviewResponse } from "#shared/data-connection";
import type { PlatformProjectResourceFileRecord } from "#shared/projects";
import type { PlatformProjectService } from "../../platform/projects/platform_project_contract.js";
import type { CadDrawingBinding } from "./platform_core_runtime_cad_discovery.js";
import type { PlatformCoreDataConnectionOperations } from "./platform_core_runtime_tool_types.js";
import { projectAccessFromAgentInput, projectIdFromAgentInput } from "./platform_core_runtime_tool_helpers.js";
import { requestSessionCad, requestSessionCadScene } from "./platform_core_runtime_session_cad.js";
import { projectCadUnitPolicyLease } from "../../platform/projects/model/platform_project_cad_units.js";

type ProjectCadFile = PlatformProjectResourceFileRecord & { resourceId: string };

async function listProjectCadFiles(
  projects: PlatformProjectService,
  projectId: string,
  access: ReturnType<typeof projectAccessFromAgentInput>
): Promise<ProjectCadFile[]> {
  const resources = [];
  let resourceCursor: string | undefined;
  do {
    const page = await projects.listResources(projectId, {
      limit: 100,
      ...(resourceCursor ? { cursor: resourceCursor } : {}),
      readShape: "directory",
      ...access
    });
    resources.push(...page.items);
    resourceCursor = page.page.nextCursor ?? undefined;
  } while (resourceCursor && resources.length < 1_000);

  const files: ProjectCadFile[] = [];
  for (const resource of resources) {
    const advertisedNames = resource.fileNames ?? resource.files?.map(file => file.fileName) ?? [];
    if (advertisedNames.length && !advertisedNames.some(name => /\.(?:dwg|dxf)$/iu.test(name))) continue;
    let fileCursor: string | undefined;
    do {
      const page = await projects.listResourceFiles(projectId, resource.resourceId, {
        limit: 200,
        ...(fileCursor ? { cursor: fileCursor } : {}),
        ...access
      });
      files.push(...page.items
        .filter(file => /\.(?:dwg|dxf)$/iu.test(file.fileName))
        .map(file => ({ ...file, resourceId: resource.resourceId })));
      fileCursor = page.page.nextCursor ?? undefined;
    } while (fileCursor);
  }

  // Equal bytes do not imply equal authorization or historical file identity.
  // Keep every resource/file association so a later App scope filter cannot
  // hide an authorized original behind a copy in another resource.
  const byIdentity = new Map<string, ProjectCadFile>();
  for (const file of files) {
    const identity = JSON.stringify([file.resourceId, file.fileId]);
    if (!byIdentity.has(identity)) byIdentity.set(identity, file);
  }
  return [...byIdentity.values()];
}

/** Resolve current project CAD files through the same agent.cad tool boundary. */
export async function resolveCadProjectFileSource(
  input: unknown,
  projects: PlatformProjectService | undefined,
  signal?: AbortSignal
) {
  const record = input as Record<string, unknown>;
  const automaticSource = record.sourceScope === undefined && !record.fileId
    && typeof record.drawingQuery === "string" && /\.(?:dwg|dxf)$/iu.test(record.drawingQuery.trim());
  if (record.sourceScope !== "project_file" && !automaticSource) return undefined;
  if (!projects) {
    if (automaticSource) return undefined;
    throw new Error("CAD project-file preview requires the project file service");
  }
  const projectId = projectIdFromAgentInput(input);
  if (!projectId) throw new Error("CAD project-file preview requires projectId");
  const access = projectAccessFromAgentInput(input);
  const units = await projectCadUnitPolicyLease(projects, projectId, access);
  const files = await listProjectCadFiles(projects, projectId, access);
  const resourceSelector=typeof record.sourceResourceId==="string"&&record.sourceResourceId.trim()?record.sourceResourceId.trim():undefined;
  const scopedFiles=resourceSelector?files.filter(file=>file.resourceId===resourceSelector):files;
  const drawings: CadDrawingBinding[] = scopedFiles.map(file => ({
    id: file.fileId,
    name: file.fileName,
    objectRef: `drawing:${Buffer.from(`${projectId}:${file.resourceId}:${file.fileId}`).toString("base64url")}:table:drawings`,
    fileId: file.fileId,
    sourceScope: "project_file",
    sourceSha256: file.sha256,
    sourceOrigin: "project_file",
    sourceResourceId: file.resourceId,
    sourceFileId: file.fileId
  }));
  const selector = typeof record.fileId === "string" && record.fileId.trim()
    ? record.fileId.trim()
    : typeof record.drawingQuery === "string" && record.drawingQuery.trim()
      ? record.drawingQuery.trim()
      : typeof record.drawingId === "string" && record.drawingId.trim()
        ? record.drawingId.trim()
        : undefined;
  let matches = selector
    ? drawings.filter(drawing => [drawing.id, drawing.name, drawing.objectRef].includes(selector))
    : drawings;
  // Source BOM notes name drawing numbers, while uploads may have a prefix.
  // Only the explicit query may use this bounded suffix match; file IDs remain
  // exact, and the unique-file/SHA checks below still govern the selection.
  if(selector&&!matches.length&&typeof record.drawingQuery==="string"&&record.drawingQuery.trim()===selector
    &&!(typeof record.fileId==="string"&&record.fileId.trim())
    &&isCadDrawingNumber(selector)){
    matches=drawings.filter(drawing=>matchesCadDrawingNumber(drawing.name,selector));
  }
  if (selector && !matches.length) {
    // A configured connector can own the selected name. Preserve its existing
    // path only when no explicit upload identity or source hash was supplied.
    if (automaticSource && !record.sourceResourceId && !record.expectedSourceSha256) return undefined;
    throw new Error("CAD project file was not found in the current project");
  }
  // Repeated uploads of the same named bytes inside one authorized resource
  // are one current content version. Keep file identities intact and pin the
  // newest upload; never collapse different resources, names or revisions.
  if(record.operation!=="list_drawings"&&matches.length>1&&selector&&record.drawingQuery===selector&&!record.fileId
    &&new Set(matches.map(d=>JSON.stringify([d.name,d.sourceResourceId,d.sourceSha256]))).size===1
    &&matches.every(d=>d.name===selector&&typeof d.sourceSha256==="string"&&/^[a-f0-9]{64}$/u.test(d.sourceSha256))){
    const uploaded=new Map(scopedFiles.map(f=>[f.fileId,f.createdAt]));
    matches=[...matches].sort((a,b)=>String(uploaded.get(b.fileId!)??"").localeCompare(String(uploaded.get(a.fileId!)??""))||a.fileId!.localeCompare(b.fileId!)).slice(0,1);
  }
  if(typeof record.fileId==="string"&&record.fileId.trim()&&typeof record.drawingQuery==="string"&&record.drawingQuery.trim()&&matches.length===1){
    const query=record.drawingQuery.trim(),selected=matches[0]!;
    if(![selected.id,selected.name,selected.objectRef].includes(query)&&!matchesCadDrawingNumber(selected.name,query)){
      throw new Error("Conflicting CAD drawing selectors: fileId and drawingQuery name different drawings. Select one target and do not reuse another drawing's snapshot identity.");
    }
  }
  if (record.operation !== "list_drawings" && matches.length !== 1)
    throw new Error("Select exactly one current drawing upload/version in the application.");
  if(record.expectedSourceSha256!==undefined){
    if(typeof record.expectedSourceSha256!=="string"||!/^[a-f0-9]{64}$/u.test(record.expectedSourceSha256))throw Error("CAD expectedSourceSha256 must be a complete source SHA256");
    if(matches.length!==1||matches[0]!.sourceSha256!==record.expectedSourceSha256)throw Error("CAD project-file source differs from expectedSourceSha256");
  }

  const connectorObjectPreview: NonNullable<PlatformCoreDataConnectionOperations["connectorObjectPreview"]> = async (objectRef, _type, query) => {
    signal?.throwIfAborted();
    await units.assertCurrent();
    const drawing = drawings.find(item => objectRef.startsWith(item.objectRef.replace(/drawings$/u, "")));
    if (!drawing?.sourceResourceId || !drawing.sourceFileId) throw new Error("CAD query is outside the verified project-file source");
    const file = await projects.readResourceFile(projectId, drawing.sourceResourceId, drawing.sourceFileId, access);
    const sha256 = createHash("sha256").update(file.content).digest("hex");
    if (sha256 !== drawing.sourceSha256 || file.file.sha256 !== sha256)
      throw new Error("CAD project-file source identity changed");
    const result = await requestSessionCad<DataConnectionConnectorPreviewRecordsResponse & { sourceSha256?: string }>(
      { fileName: file.file.fileName, content: file.content },
      { ...query, table: objectRef.slice(objectRef.lastIndexOf(":") + 1) },
      signal,
      units.policy,
      "project_file"
    );
    if (result.sourceSha256 !== sha256 || (result.page && result.page.sourceSha256 !== sha256))
      throw new Error("CAD project-file source SHA256 mismatch");
    await units.assertCurrent();
    return {
      ok: result.ok,
      kind: "data_connection_source_preview",
      generatedAt: new Date().toISOString(),
      sourceId: `project-file:${drawing.sourceResourceId}:${drawing.sourceFileId}`,
      sourceName: file.file.fileName,
      sampledAt: new Date().toISOString(),
      fields: result.fields.map(field => ({ name: field.name, type: field.type, origin: "connector", linked: 0 })),
      rows: result.rows,
      rowCount: result.rowCount,
      masked: false,
      page: result.page,
      ...(result.cadNativeMetadata!==undefined?{cadNativeMetadata:result.cadNativeMetadata}:{}),
      provenance: {
        provider: "connector_preview",
        actionable: true,
        actionability: "actionable_snapshot",
        syncIds: [],
        ontologyDataSources: [],
        diagnostics: result.diagnostics.map(item => item.message),
        diagnosticCodes: [...new Set(result.diagnostics.map(item=>item.code))]
      }
    } satisfies DataConnectionSourcePreviewResponse;
  };
  const loadScene = async (drawing: CadDrawingBinding, options: { allowPartialDisplay?: boolean } = {}) => {
    await units.assertCurrent();
    if (!drawing.sourceResourceId || !drawing.sourceFileId) throw new Error("CAD scene is outside the verified project-file source");
    const file = await projects.readResourceFile(projectId, drawing.sourceResourceId, drawing.sourceFileId, access);
    const sha256 = createHash("sha256").update(file.content).digest("hex");
    if (sha256 !== drawing.sourceSha256 || file.file.sha256 !== sha256)
      throw new Error("CAD project-file source identity changed");
    const scene = await requestSessionCadScene({ fileName: file.file.fileName, content: file.content }, signal, units.policy, "project_file", options);
    await units.assertCurrent();
    return scene;
  };
  return { drawings: matches, drawing: matches[0], connectorObjectPreview, loadScene };
}
