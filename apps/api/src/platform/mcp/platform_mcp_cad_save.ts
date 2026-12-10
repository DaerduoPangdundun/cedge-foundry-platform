import type { McpCallToolResult, McpToolDefinition } from "#shared/mcp-protocol";
import { PlatformProjectFileQuotaError } from "../../core/persistence/platform_persistence_helpers.js";
import { isCadDeliveryUri, parseCadDelivery, projectCadDelivery, readCadDeliveryBytes, type CadDeliveryAccess } from "./platform_mcp_cad_delivery.js";
import { projectFileSha256, uploadPlatformMcpProjectFile, type PlatformMcpFileUpload } from "./platform_mcp_project_file_upload.js";
import { validateMcpSchema } from "./platform_mcp_schema_validation.js";
import {cadDigest} from "../cad/cad_source.js";
import {cadSavedEdit,captureCadSavedRevision} from "./platform_mcp_cad_reopen.js";
import type {CadSavedRevision} from "../cad/cad_saved_revision.js";
import {drawingRepairRegion} from "../cad/cad_drawing_repair_contract.js";
import {cadTimingSpan} from "../cad/cad_timing.js";

export const CAD_SAVE_TOOL = "cedge_save_cad_export";
export const cadSaveToolDefinition: McpToolDefinition = {
  name: CAD_SAVE_TOOL,
  title: "Save CAD revision to the project",
  description: "Save a validated STEP, DWG or DXF revision from its current Cedge result. Creates a new file resource in the same project and preserves earlier revisions. Supply the result's CAD download URI when the user chooses to save it.",
  inputSchema: {type:"object",additionalProperties:false,required:["uri"],properties:{
    uri:{type:"string",minLength:1,maxLength:8192,pattern:"^foundry://cad-downloads/v1/"},
    selectionRegion:{type:"array",minItems:4,maxItems:4,items:{type:"number",minimum:-1e12,maximum:1e12},
      description:"For a repaired DWG or DXF only. Keep the user's selected model-space region [left, bottom, right, top] when reopening this revision."}
  }},
  annotations: {readOnlyHint:false,destructiveHint:false,idempotentHint:true,openWorldHint:false},
  _meta: {ui:{visibility:["model","app"]},"openai/widgetAccessible":true}
};

const failed = (text:string):McpCallToolResult => ({isError:true,content:[{type:"text",text}],
  structuredContent:{kind:"foundry_cad_export_save_failed",ok:false}});

export async function saveCadExport(
  value:unknown, access:CadDeliveryAccess,
  openUpload:(projectId:string)=>Promise<PlatformMcpFileUpload|undefined>, signal?:AbortSignal
): Promise<McpCallToolResult> {
  if (!validateMcpSchema(cadSaveToolDefinition.inputSchema,value).valid) return failed("请选择要保存的 CAD 版本。");
  const {uri,selectionRegion}=value as {uri:string;selectionRegion?:unknown};
  if (!isCadDeliveryUri(uri)) return failed("请选择要保存的 CAD 版本。");
  let reference;
  try {reference=parseCadDelivery(uri);} catch {return failed("CAD 版本或当前访问权限已失效。");}
  if (reference.kind==="project-file") return failed("此文件已经保存在项目里。");
  const selected=drawingRepairRegion.optional().safeParse(selectionRegion);
  if(!selected.success||selected.data&&reference.kind!=="drawing-repair")return failed("请选择修复后的 DWG 或 DXF 版本和有效的圈选范围。");
  signal?.throwIfAborted();
  const {projectId}=reference.scope;
  let upload:PlatformMcpFileUpload|undefined;
  try {upload=await cadTimingSpan("mcp.cad.save.open",()=>openUpload(projectId));} catch {signal?.throwIfAborted();}
  if (!upload) return failed("当前连接没有在此项目保存 CAD 版本的权限。");

  let bytes:Buffer,revision:CadSavedRevision|undefined;
  try {
    [bytes,revision]=await cadTimingSpan("mcp.cad.save.source",()=>Promise.all([
      readCadDeliveryBytes(reference,access,signal),captureCadSavedRevision(reference,access,signal)
    ]));
  } catch {
    signal?.throwIfAborted();
    return failed("CAD 版本已过期或不可读取，请重新生成后保存。");
  }

  if(selected.data){
    if(revision?.kind!=="drawing-repair")return failed("当前修订没有可保存的圈选范围。");
    revision={...revision,selectionRegion:selected.data};
  }
  try {
    const {name:fileName,mimeType,sha256}=reference;
    const idempotencyKey=revision?"cad-revision-"+cadDigest({projectId,fileName,mimeType,revision})
      :"cad-export-"+projectFileSha256(JSON.stringify([projectId,fileName,mimeType,sha256]));
    const file=await uploadPlatformMcpProjectFile({projectId,fileName,mimeType,bytes,idempotencyKey},upload,
      {signal,cadRevision:revision,stageVerifiedContent:true});
    let download=projectCadDelivery(file,{projectId,resourceId:file.resourceId,resourceType:"upload-files"});
    if (download && access.canReadProjectFile) {
      const stored=parseCadDelivery(download.uri);
      if (stored.kind!=="project-file" || !await cadTimingSpan("mcp.cad.save.verify",()=>access.canReadProjectFile!(stored,signal))) download=undefined;
    }
    const result={kind:"foundry_cad_export_saved",ok:true,file,resourceType:"upload-files",...(download?{download}:{}),
      ...(download && revision && access.savedRevision?{edit:cadSavedEdit(download,revision.kind)}:{})};
    return {content:[{type:"text",text:`已保存到项目：${file.fileName}`},...(download?[download]:[])],structuredContent:result};
  } catch (error) {
    signal?.throwIfAborted();
    if (error instanceof PlatformProjectFileQuotaError) return failed("项目文件存储空间不足，请释放空间后重试。");
    return failed("暂未确认保存结果。请重试同一个版本，重试会接续原保存操作。");
  }
}
