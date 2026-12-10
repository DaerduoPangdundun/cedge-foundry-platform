import { CAD_SCENE_IMAGE_OPERATION, CAD_SCENE_WAIT_OPERATION } from "#shared/agents";
import type { McpCallToolResult } from "#shared/mcp-protocol";
import type { CadReadPins } from "../../cad/cad_contract.js";
import type { PlatformMcpDrawingPreviewInput, PlatformMcpDrawingPreviewJob } from "./platform_mcp_apps_contract.js";

type CallCadTool = (name: string, input: Record<string, unknown>) => Promise<McpCallToolResult>;
type DrawingScope = {projectId?: string; resourceId?: string; resourceType?: string};
const kind = "foundry_cad_drawing_preview";
const record = (value: unknown): Record<string, unknown> => value && typeof value === "object" && !Array.isArray(value)
  ? value as Record<string, unknown> : {};
const sha = (value: unknown): value is string => typeof value === "string" && /^[a-f0-9]{64}$/u.test(value);
const nativeData = (result: McpCallToolResult) => record(record(result.structuredContent?.result).data);

/** Reuse the native scope, job, and PNG operations through the MCP route authorization. */
export async function readPlatformMcpDrawingPreview(
  scope: DrawingScope, input: PlatformMcpDrawingPreviewInput, call: CallCadTool
): Promise<McpCallToolResult> {
  const {fileId, sourceSha256, requestId} = input;
  const reply = (phase: string, message: string, extra: Record<string, unknown> = {}): McpCallToolResult => ({
    content: [{type: "text", text: message}], structuredContent: {kind, phase, fileId, sourceSha256, ...extra}
  });
  const unavailable = () => reply("unavailable", "图纸预览暂不可用，请检查文件权限后重试。");
  const changed = () => reply("changed", "图纸版本或解析配置已变更，请刷新文件列表后重试。");
  const failure = (result: McpCallToolResult) => {
    const code = record(result.structuredContent?.failure).code;
    if (code === "cad_changed" || code === "cad_source_changed" || code === "cad_image_changed" || code === "cad_idempotency_conflict") return changed();
    if (code === "cad_image_limit") return reply("failed", "图纸超出内嵌预览大小，可下载原文件查看。");
    if (code === "cad_mcp_queue_busy" || code === "cad_busy") return reply("unavailable", "图纸处理繁忙，请重试。");
    return unavailable();
  };

  let job: PlatformMcpDrawingPreviewJob;
  let status: unknown;
  if (input.job) {
    job = input.job;
    const result = await call(CAD_SCENE_WAIT_OPERATION, {...job});
    if (result.isError) return failure(result);
    const build = record(nativeData(result).build);
    if (build.jobId !== job.jobId || !matchesSource(scope, input, job, build)) return changed();
    status = build.status;
  } else {
    const result = await call("platform.cad.jobs.submit.v1", {
      fileId, sourceSha256, action: "scene", allowPartialDisplay: true, idempotencyKey: `workspace-preview-${requestId}`
    });
    if (result.isError) return failure(result);
    const build = record(nativeData(result).build);
    const source = record(build.source), engine = record(source.engine);
    if (!sha(source.catalogSha256) || !sha(source.unitPolicySha256) || !sha(engine.revision)) return unavailable();
    const pins = {expectedCatalogSha256: source.catalogSha256, expectedUnitPolicySha256: source.unitPolicySha256, expectedEngineRevision: engine.revision};
    if (!sha(build.jobId) || !matchesSource(scope, input, pins, build)) return changed();
    job = {jobId: build.jobId, ...pins};
    status = build.status;
  }

  if (status === "queued" || status === "running") return reply("processing", "正在生成图纸预览…", {job});
  if (status !== "completed") return reply("failed", "这张图纸暂时无法生成预览，可下载原文件查看。");
  const result = await call(CAD_SCENE_IMAGE_OPERATION, {...job});
  if (result.isError) return failure(result);
  const image = nativeData(result);
  if (image.kind !== "cad_drawing_image" || image.jobId !== job.jobId || image.sourceSha256 !== sourceSha256) return changed();
  const picture = result.content.find(item => item.type === "image" && item.mimeType === "image/png");
  if (!picture || typeof image.complete !== "boolean") return unavailable();
  const output = reply("ready", "图纸预览已生成。", {job, complete: image.complete, fileName: image.fileName,
    frame:image.frame,sceneSha256:image.sceneSha256,imageSha256:record(image.image).sha256});
  output.content.push(picture);
  return output;
}

function matchesSource(scope: DrawingScope, input: PlatformMcpDrawingPreviewInput, pins: Required<CadReadPins>, build: Record<string, unknown>) {
  const source = record(build.source);
  return build.action === "scene" && source.projectId === scope.projectId && source.resourceId === scope.resourceId
    && source.resourceType === "upload-files" && source.fileId === input.fileId && source.sourceSha256 === input.sourceSha256
    && source.catalogSha256 === pins.expectedCatalogSha256 && source.unitPolicySha256 === pins.expectedUnitPolicySha256
    && record(source.engine).revision === pins.expectedEngineRevision;
}
