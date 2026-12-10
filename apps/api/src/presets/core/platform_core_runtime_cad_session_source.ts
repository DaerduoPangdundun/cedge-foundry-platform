import { createHash } from "node:crypto";
import type { DataConnectionConnectorPreviewRecordsResponse, DataConnectionSourcePreviewResponse } from "#shared/data-connection";
import { agentSessionSourceAccess } from "../../platform/agents/sessions/platform_agent_session_source_access.js";
import type { CadDrawingBinding } from "./platform_core_runtime_cad_discovery.js";
import type { PlatformCoreDataConnectionOperations } from "./platform_core_runtime_tool_types.js";
import { requestSessionCad, requestSessionCadScene } from "./platform_core_runtime_session_cad.js";
import { projectCadUnitPolicyLease } from "../../platform/projects/model/platform_project_cad_units.js";
import type { PlatformProjectService } from "../../platform/projects/platform_project_contract.js";
import { projectAccessFromAgentInput, projectIdFromAgentInput } from "./platform_core_runtime_tool_helpers.js";

export async function resolveCadSessionSource(input: unknown, signal?: AbortSignal, projects?: Pick<PlatformProjectService, "getProject">) {
  const record = input as Record<string, unknown>;
  if (record.sourceScope !== undefined && !["project", "session"].includes(String(record.sourceScope)))
    throw new Error("CAD sourceScope must be project or session");
  const scope = agentSessionSourceAccess(input);
  const suppliedFileId = typeof record.fileId === "string" ? record.fileId.trim() : undefined;
  // Memory document identities are session-qualified. Only unwrap this session;
  // never accept a document identity belonging to a different conversation.
  const documentPrefix = scope ? `agent-session-file:${scope.sessionId}:` : undefined;
  const fileId = documentPrefix && suppliedFileId?.startsWith(documentPrefix)
    ? suppliedFileId.slice(documentPrefix.length) : suppliedFileId;
  if (record.sourceScope === "project") {
    if (fileId) throw new Error("CAD fileId is a session source; it cannot be combined with sourceScope=project");
    return undefined;
  }
  if (!scope) {
    if (fileId || record.sourceScope === "session") throw new Error("CAD session files require a server-verified current session");
    return undefined;
  }
  const files = (await scope.listFiles()).filter(file => file.status !== "deleted" && /\.(dwg|dxf)$/i.test(file.fileName));
  const drawings: CadDrawingBinding[] = files.map(file => ({
    id: file.fileId, name: file.fileName,
    objectRef: `drawing:${Buffer.from(`${scope.sessionId}:${file.fileId}`).toString("base64url")}:table:drawings`,
    fileId: file.fileId, sourceScope: "session", sourceSha256: file.sha256,
    sourceOrigin: file.sourceOrigin?.kind ?? "session_upload",
    ...(file.sourceOrigin?.kind === "project_file" ? {
      sourceResourceId: file.sourceOrigin.resourceId,
      sourceFileId: file.sourceOrigin.fileId
    } : {})
  }));
  const selector = fileId ?? (typeof record.drawingQuery === "string" ? record.drawingQuery.trim() : undefined)
    ?? (typeof record.drawingId === "string" ? record.drawingId.trim() : undefined);
  const selectedMatches = selector ? drawings.filter(drawing => [drawing.id, drawing.name, drawing.objectRef].includes(selector)) : drawings;
  const conversationMessage = typeof record.query === "string" ? record.query
    : typeof record.message === "string" ? record.message : "";
  // A local model can copy a stale generated fileId from a previous turn even
  // though the user only said "this drawing". When this verified session owns
  // exactly one CAD file, resolve that deictic request to the sole current file.
  // An explicit user-supplied fileId remains fail-closed.
  const implicitSoleDrawing = Boolean(fileId && !selectedMatches.length && drawings.length === 1
    && !/\bfileId\s*[:=]/iu.test(conversationMessage)
    && /(?:這張|这张|當前|当前|本次|剛才|刚才).{0,12}(?:CAD|DWG|DXF|圖則|图则|圖紙|图纸)|(?:看看|看下|查看|預覽|预览).{0,12}(?:這張|这张|圖則|图则|圖紙|图纸)/iu.test(conversationMessage));
  const matches = implicitSoleDrawing ? drawings : selectedMatches;
  if (fileId && !matches.length) throw new Error("CAD fileId was not found in the current session");
  if (record.sourceScope !== "session" && !fileId && (selector ? !matches.length : !files.length)) return undefined;
  if (record.operation !== "list_drawings" && matches.length !== 1)
    throw new Error("Select exactly one uploaded CAD file using fileId from agent.list_session_files");
  // Authorization is required when drawing evidence is read, including files copied into a session.
  const unitLease = () => {
    const projectId = projectIdFromAgentInput(input);
    if (!projectId) throw new Error("CAD session analysis requires its verified projectId");
    return projectCadUnitPolicyLease(projects, projectId, projectAccessFromAgentInput(input));
  };
  let units: Awaited<ReturnType<typeof unitLease>> | undefined;
  const currentUnits = async () => {
    units ??= await unitLease();
    await units.assertCurrent();
    return units;
  };
  const connectorObjectPreview: NonNullable<PlatformCoreDataConnectionOperations["connectorObjectPreview"]> = async (objectRef, _type, query) => {
    signal?.throwIfAborted();
    const units = await currentUnits();
    const drawing = drawings.find(item => objectRef.startsWith(item.objectRef.replace(/drawings$/, "")));
    if (!drawing?.fileId) throw new Error("CAD query is outside the verified session source");
    // Recheck ownership, TTL, deletion and persisted content integrity for every read.
    const file = await scope.readFile(drawing.fileId);
    const sha = createHash("sha256").update(file.content).digest("hex");
    if (sha !== drawing.sourceSha256 || file.sha256 !== sha) throw new Error("CAD session source identity changed");
    const result = await requestSessionCad<DataConnectionConnectorPreviewRecordsResponse & { sourceSha256?: string }>(
      file, { ...query, table: objectRef.slice(objectRef.lastIndexOf(":") + 1) }, signal, units.policy);
    if (result.sourceSha256 !== sha || (result.page && result.page.sourceSha256 !== sha))
      throw new Error("CAD query source SHA256 mismatch");
    await units.assertCurrent();
    return {
      ok: result.ok, kind: "data_connection_source_preview", generatedAt: new Date().toISOString(),
      sourceId: `agent-session:${scope.sessionId}`, sourceName: file.fileName, sampledAt: new Date().toISOString(),
      fields: result.fields.map(field => ({ name: field.name, type: field.type, origin: "connector", linked: 0 })),
      rows: result.rows, rowCount: result.rowCount, masked: false, page: result.page,
      ...(result.cadNativeMetadata!==undefined?{cadNativeMetadata:result.cadNativeMetadata}:{}),
      provenance: { provider: "connector_preview", actionable: true, actionability: "actionable_snapshot",
        syncIds: [], ontologyDataSources: [], diagnostics: result.diagnostics.map(item => item.message),
        diagnosticCodes: [...new Set(result.diagnostics.map(item=>item.code))] }
    } satisfies DataConnectionSourcePreviewResponse;
  };
  const loadScene = async (drawing: CadDrawingBinding, options: { allowPartialDisplay?: boolean } = {}) => {
    const units = await currentUnits();
    if (!drawing.fileId) throw new Error("CAD scene is outside the verified session source");
    const file = await scope.readFile(drawing.fileId);
    const sha256 = createHash("sha256").update(file.content).digest("hex");
    if (sha256 !== drawing.sourceSha256 || file.sha256 !== sha256) throw new Error("CAD session source identity changed");
    const scene = await requestSessionCadScene(file, signal, units.policy, "session_file", options);
    await units.assertCurrent();
    return scene;
  };
  return { drawings: matches, drawing: matches[0], connectorObjectPreview, loadScene };
}
