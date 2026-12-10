import type { PlatformCoreDataConnectionOperations } from "./platform_core_runtime_tool_types.js";
import { firstStringValue, projectAccessFromAgentInput, stringValue, throwIfAborted } from "./platform_core_runtime_tool_helpers.js";

export interface CadDrawingBinding {
  id: string;
  name: string;
  objectRef: string;
  path?: string;
  nativeDrawingId?: string;
  fileId?: string;
  sourceScope?: "session" | "project_file";
  sourceOrigin?: "project_file" | "session_upload";
  sourceResourceId?: string;
  sourceFileId?: string;
  sourceSha256?: string;
}

export async function discoverCadDrawings(
  dataConnection: PlatformCoreDataConnectionOperations | undefined,
  config: Record<string, unknown>,
  sourceTypeId: string,
  sourceId: string,
  query: string | undefined,
  limit: number,
  access: ReturnType<typeof projectAccessFromAgentInput> & { projectId: string },
  signal?: AbortSignal
): Promise<{ ok: true; drawings: CadDrawingBinding[] } | { ok: false; error: string }> {
  if (config.allowDiscoveredDrawings !== true) {
    return { ok: false, error: "Dynamic CAD discovery is not enabled for this Agent." };
  }
  if (!dataConnection?.discoverSources) {
    return { ok: false, error: "The governed CAD connector discovery service is unavailable." };
  }
  throwIfAborted(signal);
  const response = await dataConnection.discoverSources({
    ...access,
    sourceId,
    sourceTypeId,
    ...(query ? { query } : {}),
    limit
  });
  throwIfAborted(signal);
  // A connector failure is not a successful empty catalogue. Preserve this
  // distinction before any filtering so partial rows cannot mask failure.
  if (response.ok !== true || response.diagnostics?.some((item) => item.severity === "error")) {
    const codes = (response.diagnostics ?? []).filter((item) => item.severity === "error")
      .map((item) => item.code).filter((code) => /^[A-Za-z0-9_.-]{1,120}$/u.test(code)).slice(0, 8);
    return { ok: false, error: `CAD drawing discovery failed${codes.length ? ` (${codes.join(", ")})` : ""}. `
      + "The connector did not establish a valid drawing catalogue; do not conclude that the requested drawing is absent or unregistered." };
  }
  const drawings = (response.sources ?? []).filter((source) => validDrawingObjectRef(source.objectRef)).map((source) => {
    const path = firstStringValue(source.path, source.metadata?.relativePath, source.name) ?? source.name;
    return {
      id: path,
      name: source.name,
      objectRef: source.objectRef,
      ...(stringValue(source.metadata?.drawingId) ? { nativeDrawingId: stringValue(source.metadata?.drawingId)! } : {}),
      ...(path ? { path } : {})
    };
  });
  return { ok: true, drawings };
}

export function validDrawingObjectRef(value: string): boolean {
  return /^drawing:[A-Za-z0-9_-]+:table:drawings$/u.test(value);
}

