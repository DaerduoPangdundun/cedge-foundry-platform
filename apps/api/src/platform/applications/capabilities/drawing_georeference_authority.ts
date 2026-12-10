import type {ToolResultRecord} from "#shared";
import {DRAWING_GEOREFERENCE_TOOL_NAME,drawingGeoreferenceSourceFingerprint,parseDrawingGeoreferenceSource,type DrawingGeoreferenceSource,type PlatformFreeApplicationBridgePolicy} from "#shared/applications";
import type {PlatformToolService} from "../../../core/runtime/platform_runtime_services.js";
import type {PlatformProjectAccessOptions,PlatformProjectService} from "../../projects/platform_project_contract.js";
import type {PlatformAgentStudioService} from "../../agents/platform_agent_contract.js";
import type {PlatformAuthService} from "../../identity/platform_auth.js";
import {assertProjectLifecycleOperation} from "../../projects/lifecycle/platform_project_lifecycle.js";
import {projectManageAccessElevation} from "../../projects/access/platform_project_access_elevation.js";
import {freeApplicationPublication} from "../publication/free_application_publication.js";
import {freeApplicationDocumentPageFrame} from "./cad_review_history.js";

export {DRAWING_GEOREFERENCE_TOOL_NAME} from "#shared/applications";
const id=(v:unknown):v is string=>typeof v==="string"&&v.trim()===v&&v.length>0&&v.length<=200;
const sha=(v:unknown):v is string=>typeof v==="string"&&/^[a-f0-9]{64}$/u.test(v);
const object=(v:unknown):Record<string,unknown>=>v&&typeof v==="object"&&!Array.isArray(v)?v as Record<string,unknown>:{};
export class DrawingGeoreferenceAccessError extends Error{constructor(message:string,readonly statusCode:number=409){super(message);}}
export class DrawingGeoreferenceUnavailableError extends Error{}
export type DrawingGeoreferenceServices={
  projects:()=>Pick<PlatformProjectService,"getProject"|"getResource"|"listResourceFiles">|undefined;
  agents:()=>Pick<PlatformAgentStudioService,"getPublishedApp">|undefined;
  auth:()=>Pick<PlatformAuthService,"resolveObjectSecurityPrincipal">|undefined;
  getResult:PlatformToolService["getResult"];
  /** Optional trusted server adapter. Its bounds must come from this sealed complete CAD scene. */
  readCompleteCadFrame?:(record:ToolResultRecord)=>Promise<DrawingGeoreferenceSource>;
};
export type DrawingGeoreferenceApplication={resourceId:string;version:number;artifactSha256:string;agentId:string;agentResourceId:string;agentVersion:number};
export type DrawingGeoreferenceAuthority={projectId:string;actor:string;access:PlatformProjectAccessOptions;application:DrawingGeoreferenceApplication;bridge:PlatformFreeApplicationBridgePolicy};
export type DrawingGeoreferenceFileSource={resourceId:string;fileId:string;sha256:string;sizeBytes?:number};
export type DrawingGeoreferenceOrigin={record:ToolResultRecord;source:DrawingGeoreferenceSource;file:DrawingGeoreferenceFileSource;fileName:string;previewArtifact?:{resultId:string;resultSha256:string;artifactIndex:number;sha256:string;sizeBytes:number;mediaType:"image/png"}};
const denied=(message:string,status=409):never=>{throw new DrawingGeoreferenceAccessError(message,status);};

/** Fresh identity and current publications govern both execution and reopening a derived map. */
export async function resolveDrawingGeoreferenceAuthority(scope:{projectId:string;actor:string;access:PlatformProjectAccessOptions;binding:unknown;agentId:unknown;agentResourceId:unknown;resourceType:unknown},
  services:DrawingGeoreferenceServices):Promise<DrawingGeoreferenceAuthority>{
  const binding=object(scope.binding);
  if(!id(scope.projectId)||!id(scope.actor)||!id(binding.resourceId)||!Number.isSafeInteger(binding.version)||Number(binding.version)<1
    ||scope.access.actor!==scope.actor||!scope.access.organizationId||!scope.access.spaceId)denied("Georeferencing requires an authenticated project and current application binding.",403);
  const projects=services.projects(),agents=services.agents(),auth=services.auth();
  if(!projects?.getResource||!projects.getProject||!projects.listResourceFiles||!agents?.getPublishedApp||!auth?.resolveObjectSecurityPrincipal)throw new DrawingGeoreferenceUnavailableError("Georeferencing identity or application services are unavailable.");
  const principal=await auth.resolveObjectSecurityPrincipal(scope.actor,{organizationId:scope.access.organizationId!,spaceId:scope.access.spaceId!});
  if(!principal||principal.id!==scope.actor)return denied("The georeferencing actor is no longer available.",403);
  const permissions=principal.permissions??[],access:PlatformProjectAccessOptions={...scope.access,actor:scope.actor,actorGroups:principal.groups??[],actorPermissions:permissions,actorMarkingIds:principal.markingIds??[],
    ...(permissions.includes("project.manage")?projectManageAccessElevation(scope.actor):{})};
  const project=(await projects.getProject(scope.projectId,access)).project;
  if(!project)denied("The georeferencing project is no longer available.",403);assertProjectLifecycleOperation(project!,"read");
  const resource=(await projects.getResource(scope.projectId,String(binding.resourceId),access)).resource,publication=resource&&freeApplicationPublication(resource),bridge=publication?.bridge;
  if(!resource||resource.status!=="active"||resource.projectId!==scope.projectId||resource.resourceId!==binding.resourceId||!publication||publication.version!==binding.version)denied("The georeferencing application publication changed.");
  if(!bridge?.agent||bridge.tools.length>16||bridge.resourceIds.length>100||!bridge.tools.includes(DRAWING_GEOREFERENCE_TOOL_NAME)
    ||scope.agentId!==bridge.agent.agentId||scope.agentResourceId!==bridge.agent.resourceId||scope.resourceType!=="runtime-agent")denied("Georeferencing is outside the current application's Agent binding.",403);
  const agentResource=(await projects.getResource(scope.projectId,bridge!.agent!.resourceId,access)).resource;
  if(!agentResource||agentResource.status!=="active"||agentResource.projectId!==scope.projectId||agentResource.resourceType!=="runtime-agent")denied("The georeferencing Agent resource is unavailable.",403);
  const published=(await agents.getPublishedApp(bridge!.agent!.agentId,{...access,projectId:scope.projectId,resourceId:bridge!.agent!.resourceId,resourceType:"runtime-agent"})).app;
  if(!published||published.version!==bridge!.agent!.version||published.projectId!==scope.projectId||published.resourceId!==bridge!.agent!.resourceId
    ||bridge!.tools.some(name=>!published.toolNames.includes(name)))denied("The georeferencing Agent publication changed.");
  return {projectId:scope.projectId,actor:scope.actor,access,bridge:bridge!,application:{resourceId:String(binding.resourceId),version:publication!.version,artifactSha256:publication!.artifact.sha256,
    agentId:bridge!.agent!.agentId,agentResourceId:bridge!.agent!.resourceId,agentVersion:bridge!.agent!.version}};
}

/** Metadata-only source validation. No PDF/DWG bytes are loaded or copied by this capability. */
export async function requireDrawingGeoreferenceFileSource(authority:DrawingGeoreferenceAuthority,services:DrawingGeoreferenceServices,source:DrawingGeoreferenceFileSource):Promise<void>{
  if(!id(source.resourceId)||!id(source.fileId)||!sha(source.sha256)||!authority.bridge.resourceIds.includes(source.resourceId)
    ||source.sizeBytes!==undefined&&(!Number.isSafeInteger(source.sizeBytes)||source.sizeBytes<1))denied("The drawing source is outside the current application.",403);
  const projects=services.projects();if(!projects?.getResource||!projects.listResourceFiles)throw new DrawingGeoreferenceUnavailableError("Georeferencing project file services are unavailable.");
  const resource=(await projects.getResource(authority.projectId,source.resourceId,authority.access)).resource;
  if(!resource||resource.status!=="active"||resource.projectId!==authority.projectId||resource.resourceId!==source.resourceId)denied("The drawing source resource is unavailable.",404);
  let cursor:string|undefined;const seen=new Set<string>();
  for(let page=0;page<20;page++){
    const directory=await projects.listResourceFiles(authority.projectId,source.resourceId,{...authority.access,limit:200,...(cursor?{cursor}:{})});
    const file=directory.items.find(item=>item.fileId===source.fileId);
    if(file){if(file.projectId!==authority.projectId||file.resourceId!==source.resourceId||file.sha256!==source.sha256||source.sizeBytes!==undefined&&file.sizeBytes!==source.sizeBytes)denied("The drawing source SHA256 or file identity changed.");return;}
    const next=directory.page.nextCursor??undefined;if(!next)denied("The drawing source file is unavailable.",404);
    if(seen.has(next!))denied("The drawing source directory did not advance.");seen.add(next!);cursor=next;
  }denied("The drawing source directory exceeds the bounded lookup.",413);
}

/** Source, page and artifact identity are read from the sealed original result, never caller geometry. */
export async function loadDrawingGeoreferenceOrigin(authority:DrawingGeoreferenceAuthority,services:DrawingGeoreferenceServices,reference:{resultId:string;sha256:string;sourceSha256:string}):Promise<DrawingGeoreferenceOrigin>{
  if(!id(reference.resultId)||!sha(reference.sha256)||!sha(reference.sourceSha256))denied("Invalid original drawing result reference.");
  const record=await services.getResult(reference.resultId,{projectId:authority.projectId,resourceId:authority.application.agentResourceId,resourceType:"runtime-agent",organizationId:authority.access.organizationId!,spaceId:authority.access.spaceId!});
  if(!record||record.resultId!==reference.resultId||record.projectId!==authority.projectId||record.resourceId!==authority.application.agentResourceId||record.resourceType!=="runtime-agent")denied("The original drawing result is outside this project and Agent.",404);
  const input=object(record!.input),result=object(record!.result);
  if(record!.sha256!==reference.sha256||result.ok!==true)denied("The original drawing result seal changed.");
  if(input.actor!==authority.actor||input.agentId!==authority.application.agentId||!authority.bridge.tools.includes(record!.tool.name))denied("The original drawing result belongs to another actor or capability.",404);
  let source:DrawingGeoreferenceSource,file:DrawingGeoreferenceFileSource,fileName:string,previewArtifact:DrawingGeoreferenceOrigin["previewArtifact"];
  if(record!.tool.name==="agent.inspect_drawing_document"){
    const s=object(result.source);
    if(s.sourceScope!=="project_file"||s.projectId!==authority.projectId||!id(s.resourceId)||!id(s.fileId)||s.fileId!==input.fileId||s.sourceSha256!==input.expectedSourceSha256
      ||s.sourceSha256!==reference.sourceSha256||!sha(s.sourceSha256)||!Number.isSafeInteger(s.sizeBytes)||Number(s.sizeBytes)<1||Number(s.sizeBytes)>32*1024*1024||typeof s.fileName!=="string"||!s.fileName||s.fileName.length>1000)denied("The original PDF page has an invalid file binding.");
    let frame;try{frame=freeApplicationDocumentPageFrame(record!);}catch{denied("The original PDF page or image coordinate frame changed.");}
    source={sourceSha256:s.sourceSha256 as string,coordinateFrame:frame!};file={resourceId:String(s.resourceId),fileId:String(s.fileId),sha256:String(s.sourceSha256),sizeBytes:Number(s.sizeBytes)};fileName=String(s.fileName);
    const artifacts=result.artifacts as unknown[],artifactIndex=artifacts.findIndex(value=>object(value).kind==="drawing_document_page"),payload=object(object(artifacts[artifactIndex]).payload);
    if(!sha(payload.sha256)||!Number.isSafeInteger(payload.sizeBytes)||Number(payload.sizeBytes)<8||Number(payload.sizeBytes)>6*1024*1024)denied("The original PDF page image reference is invalid.");
    previewArtifact={resultId:record!.resultId,resultSha256:record!.sha256,artifactIndex,sha256:String(payload.sha256),sizeBytes:Number(payload.sizeBytes),mediaType:"image/png"};
  }else if(record!.tool.name==="agent.cad"){
    const drawing=object(result.drawing);
    if(input.operation!=="inspect"||input.sourceScope!=="project_file"||drawing.sourceScope!=="project_file"||!id(drawing.sourceResourceId)||!id(drawing.fileId)||drawing.fileId!==input.fileId
      ||drawing.sourceSha256!==reference.sourceSha256||!sha(drawing.sourceSha256)||typeof drawing.name!=="string"||!drawing.name||drawing.name.length>1000)denied("Georeferencing requires a sealed inspection of a current project CAD file.");
    file={resourceId:String(drawing.sourceResourceId),fileId:String(drawing.fileId),sha256:String(drawing.sourceSha256)};fileName=String(drawing.name);
    await requireDrawingGeoreferenceFileSource(authority,services,file);
    if(!services.readCompleteCadFrame)throw new DrawingGeoreferenceUnavailableError("A bounded, sealed complete CAD scene frame is unavailable. Open a rendered PDF page for manual map registration.");
    source=parseDrawingGeoreferenceSource(await services.readCompleteCadFrame(record!));
    if(source.sourceSha256!==drawing.sourceSha256||source.coordinateFrame.coordinateSystem!=="cad-world-xy")denied("The CAD frame is not bound to its complete sealed scene.");
  }else return denied("The original result has no supported drawing coordinate frame.");
  await requireDrawingGeoreferenceFileSource(authority,services,file!);
  return {record:record!,source:source!,file:file!,fileName:fileName!,...(previewArtifact?{previewArtifact}:{})};
}

export function drawingGeoreferenceOriginIdentity(origin:DrawingGeoreferenceOrigin):string{
  return JSON.stringify([origin.record.resultId,origin.record.sha256,drawingGeoreferenceSourceFingerprint(origin.source),origin.file,origin.previewArtifact??null]);
}
