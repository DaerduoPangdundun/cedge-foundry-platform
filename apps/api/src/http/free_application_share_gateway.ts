import {Readable} from "node:stream";
import {ServerResponse,type IncomingMessage} from "node:http";
import type {FreeApplicationContext} from "../platform/applications/runtime/free_application_context.js";
import {handleFreeApplicationRoutes} from "../routes/free_applications.js";
import {handleToolRoutes} from "../routes/tools.js";
import {HttpRouteError} from "./route_helpers.js";
import type {PlatformAuthService} from "../platform/identity/platform_auth.js";
import type {PlatformToolService} from "../core/runtime/platform_runtime_services.js";
import type {loadFreeApplicationShareAuthority} from "../platform/applications/sharing/free_application_share_authority.js";
import {FREE_APPLICATION_PUBLIC_TOOLS,unavailablePublicApplication} from "../platform/applications/sharing/free_application_share_authority.js";
import {bindVerifiedPlatformObjectAccess} from "../platform/identity/access/platform_verified_object_access.js";
import {createFreeApplicationVisitorPersistence} from "../platform/applications/runtime/free_application_visitor_persistence.js";
import type {PlatformPersistenceService} from "../core/persistence/platform_persistence_service.js";

export interface PublicApplicationSession {
  token:string;shareId:string;visitorId:string;expiresAt:number;namespace:string;
  resultIds:Set<string>;activeRuns?:number;persistence?:PlatformPersistenceService;
}
export type PublicApplicationAuthority=Awaited<ReturnType<typeof loadFreeApplicationShareAuthority>>;
export interface PublicApplicationResponse {status:number;headers:Record<string,string>&{"content-type":string};body:string}
const object=(value:unknown):Record<string,unknown>=>value&&typeof value==="object"&&!Array.isArray(value)?value as Record<string,unknown>:{};

/** Reuses the existing governed handlers behind an exact application/operation
 * boundary. This is not a general HTTP proxy, and never forwards login cookies.
 */
export async function executePublicApplicationRequest(options:{request:IncomingMessage;context:FreeApplicationContext;
  session:PublicApplicationSession;authority:PublicApplicationAuthority;
  authorize:()=>Promise<PublicApplicationAuthority>;beforeRun?:()=>Promise<void>;method:string;path:string;body?:unknown}):Promise<PublicApplicationResponse>{
  const {request,context,session,authority}=options,{resource,publication,bridge}=authority;
  if(!context.tools&&bridge.tools.length)throw unavailablePublicApplication();
  if(!options.path.startsWith("/api/")||options.path.includes("\\")||options.path.includes("#"))throw new HttpRouteError("Unsupported shared application request.",403);
  const url=new URL(options.path,"http://public-application.invalid"),appPrefix=`/api/free-apps/${encodeURIComponent(resource.resourceId)}`;
  for(const key of url.searchParams.keys())if(url.searchParams.getAll(key).length!==1)throw new HttpRouteError("Duplicate shared application scope.",403);
  const directory=/^\/api\/projects\/([^/]+)\/resources\/([^/]+)\/files$/u.exec(url.pathname);
  if(directory&&options.method==="GET"){
    const project=decodeURIComponent(directory[1]!),source=decodeURIComponent(directory[2]!);
    if(project!==resource.projectId||!bridge.resourceIds.includes(source))throw new HttpRouteError("Source is outside the shared application.",403);
    for(const key of url.searchParams.keys())if(!["limit","cursor"].includes(key))throw new HttpRouteError("Unsupported shared directory query.",403);
    const page=await context.projects!.listResourceFiles(project,source,{...authority.access,limit:Math.min(200,Math.max(1,Number(url.searchParams.get("limit"))||100)),
      ...(url.searchParams.get("cursor")?{cursor:url.searchParams.get("cursor")!}:{})});
    await options.authorize();return {status:200,headers:{"content-type":"application/json"},body:Buffer.from(JSON.stringify(page)).toString("base64")};
  }
  let body=options.body;
  const method=options.method;
  const appPath=url.pathname.startsWith(appPrefix+"/")?url.pathname.slice(appPrefix.length):null;
  const agent=bridge.agent;
  const result=/^\/api\/tool-results\/([^/]+)(?:\/artifacts\/\d+)?$/u.exec(url.pathname);
  const isRun=method==="POST"&&url.pathname==="/api/tools/run";
  const appAllowed=appPath!==null&&(
    (appPath==="/launch"&&method==="GET") ||
    (/^\/state\/[^/]+$/u.test(appPath)&&["GET","POST"].includes(method)) ||
    (/^\/(?:tasks|task-jobs)(?:\/[^/]+(?:\/open|\/cancel|\/retry)?)?$/u.test(appPath)&&["GET","POST"].includes(method)) ||
    (/^\/results\/[^/]+\/(?:open|region-preview|comparison-region-preview|comparison-region-batch-preview|page-display-preview)$/u.test(appPath)&&method==="POST") ||
    (appPath==="/drawing-document-indices"&&method==="POST"));
  if(appPath==="/result-shares"&&method==="GET")return {status:200,headers:{"content-type":"application/json"},body:Buffer.from('{"shares":[]}').toString("base64")};
  if(!appAllowed&&!isRun&&!(result&&method==="GET"))throw new HttpRouteError("This operation is not available through an application link.",403);
  if(url.searchParams.get("projectId")!==resource.projectId)throw new HttpRouteError("Shared application project scope cannot be changed.",403);
  if(appAllowed&&appPath!=="/launch"&&url.searchParams.get("version")!==String(publication.version))throw unavailablePublicApplication();
  if((isRun||result)&&(!agent||url.searchParams.get("resourceId")!==agent.resourceId||url.searchParams.get("resourceType")!=="runtime-agent"))throw new HttpRouteError("Shared application Agent scope cannot be changed.",403);
  if(result&&!session.resultIds.has(decodeURIComponent(result[1]!)))throw unavailablePublicApplication();
  if(isRun){
    const submitted=object(body),name=submitted.name;
    if(typeof name!=="string"||!bridge.tools.includes(name)||!FREE_APPLICATION_PUBLIC_TOOLS.has(name))throw new HttpRouteError("Tool is outside the shared application.",403);
    const input=object(submitted.input);
    if(typeof input.sourceResourceId==="string"&&!bridge.resourceIds.includes(input.sourceResourceId))throw new HttpRouteError("Source is outside the shared application.",403);
    for(const key of ["actor","actorGroups","actorPermissions","organizationId","spaceId","credentialActor","principal","unrestricted","elevation","sessionSourceAccess"])
      if(Object.hasOwn(input,key))throw new HttpRouteError("Shared application authority cannot be overridden.",403);
    body={name,input:{...input,projectId:resource.projectId,resourceId:agent!.resourceId,resourceType:"runtime-agent",agentId:agent!.agentId,
      toolConfig:structuredClone(bridge.toolConfigurations?.[name]??{})}};
  }
  // The publisher is re-authorized for every call. Only this request receives
  // delegated function-runtime authority, never a user login session/cookie.
  if(!context.auth||!authority.principal.id)throw unavailablePublicApplication();
  const principal=authority.principal,actor=authority.principal.id,now=new Date().toISOString();
  const auth=Object.create(context.auth) as PlatformAuthService;
  auth.currentSession=async()=>({authenticated:true,ok:true,user:{userId:actor,username:actor,displayName:actor,status:"active",
    organizationId:authority.access.organizationId,defaultSpaceId:authority.access.spaceId,roles:[],groups:principal.groups??[],permissions:principal.permissions??[],markingIds:principal.markingIds??[],createdAt:now,updatedAt:now},
    principal:{...principal,source:"function_runtime"},auth:{ok:true,kind:"platform_auth_status",generatedAt:now,enabled:true,requireLogin:true,bootstrapRequired:false,
      users:{total:0,active:0,disabled:0},sessions:{active:0},persistence:{backend:"memory"},cookie:{name:"unused_public_delegate",secure:true,sameSite:"Lax",httpOnly:true,maxAgeSeconds:0}}});
  const tools=context.tools?Object.create(context.tools) as PlatformToolService:undefined;
  if(tools){
    tools.getResult=async(id,filters)=>{await options.authorize();if(!session.resultIds.has(id))return null;
      const record=await context.tools!.getResult(id,filters);if(!record)return null;
      const input={...object(record.input)};for(const key of ["toolConfig","toolConfiguration","toolConfigurations","credentialActor","principal","actorPermissions","actorGroups","actorMarkingIds"])delete input[key];
      let result=record.result;
      if(record.tool.name==="agent.cad"&&input.operation==="list_drawings"){
        const drawings=(Array.isArray(object(result).drawings)?object(result).drawings as unknown[]:[]).filter(item=>bridge.resourceIds.includes(String(object(item).sourceResourceId)));
        result={ok:true,kind:"agent_cad",operation:"list_drawings",projectId:resource.projectId,drawings,matched:drawings.length,artifacts:[],requiresHumanReview:true};
      }
      return {...record,input,result};};
    tools.getResultArtifact=async(id,index,filters)=>{await options.authorize();if(!session.resultIds.has(id))return null;return context.tools!.getResultArtifact?.(id,index,filters)??null;};
    tools.runAndStore=async(name,input,runOptions)=>{
      const current=await options.authorize();
      await options.beforeRun?.();
      if(!current.bridge.tools.includes(name)||!FREE_APPLICATION_PUBLIC_TOOLS.has(name)||session.resultIds.size>=200)throw new HttpRouteError("Shared application execution limit reached.",429);
      const submitted=object(input),agent=current.bridge.agent;
      if(!agent||typeof submitted.sourceResourceId==="string"&&!current.bridge.resourceIds.includes(submitted.sourceResourceId))throw new HttpRouteError("Source is outside the shared application.",403);
      const discovery=name==="agent.cad"&&submitted.operation==="list_drawings";
      if(["agent.cad","agent.inspect_drawing_document"].includes(name)&&!discovery&&typeof submitted.fileId!=="string")throw new HttpRouteError("Shared drawing operations require a bound file ID.",403);
      if(["agent.georeference_drawing","agent.ocr_drawing_page"].includes(name)
        &&(typeof submitted.resultId!=="string"||!session.resultIds.has(submitted.resultId)))throw new HttpRouteError("Drawing result is outside this visitor's application session.",403);
      const files=new Set<string>();
      function references(value:unknown,depth=0){
        if(depth>12)throw new HttpRouteError("Shared input nesting limit exceeded.",413);
        if(Array.isArray(value)){for(const entry of value)references(entry,depth+1);return;}
        for(const [key,entry] of Object.entries(object(value))){
          if(key==="sourceScope"&&entry!=="project_file"||key==="sourceResourceId"&&typeof entry==="string"&&!current.bridge.resourceIds.includes(entry))throw new HttpRouteError("Source is outside the shared application.",403);
          if(key==="fileId"&&typeof entry==="string")files.add(entry);
          if(["resultId","indexResultId","sourceResultId"].includes(key)&&typeof entry==="string"&&!session.resultIds.has(entry))throw new HttpRouteError("Source result is outside this visitor's application session.",403);
          if(entry&&typeof entry==="object")references(entry,depth+1);
        }
      }
      references(submitted);
      if(files.size>20)throw new HttpRouteError("Too many shared drawing references.",413);
      for(const source of current.bridge.resourceIds){
        if(!files.size)break;let cursor:string|undefined;
        for(let pageNumber=0;pageNumber<20;pageNumber++){
          const page=await context.projects!.listResourceFiles(resource.projectId,source,{...current.access,limit:200,...(cursor?{cursor}:{})});
          for(const file of page.items)files.delete(file.fileId);
          cursor=page.page.nextCursor??undefined;if(!cursor||!files.size)break;
        }
      }
      if(files.size)throw new HttpRouteError("Drawing is outside the shared application's bound data.",403);
      if((session.activeRuns??0)>=2)throw new HttpRouteError("Shared application is busy. Try again shortly.",429);
      const verified=bindVerifiedPlatformObjectAccess({...submitted,...(discovery?{sourceScope:"project_file",previewFirst:false}:{}),actor,projectId:resource.projectId,resourceId:agent.resourceId,resourceType:"runtime-agent",agentId:agent.agentId,
        toolConfig:structuredClone(current.bridge.toolConfigurations?.[name]??{})},{organizationId:current.access.organizationId,spaceId:current.access.spaceId,
          principal:current.principal,mode:"read",scope:"project",projectId:resource.projectId,resourceId:agent.resourceId,resourceType:"runtime-agent",
          datasourceAccess:{source:"project_acl",projectIds:[resource.projectId],verifiedAt:new Date().toISOString()}});
      session.activeRuns=(session.activeRuns??0)+1;
      try{const executed=await context.tools!.runAndStore(name,verified,runOptions);
        const id=object(object(executed).resultRef).resultId;if(typeof id==="string")session.resultIds.add(id);
        await options.authorize();return discovery?{ok:object(executed).ok,compact:true,resultRef:object(executed).resultRef} as typeof executed:executed;
      }finally{session.activeRuns!--;}
    };
    tools.run=async()=>{throw new HttpRouteError("Unstored shared application execution is unavailable.",403);};
  }
  if(context.persistence&&!session.persistence)session.persistence=createFreeApplicationVisitorPersistence(context.persistence,id=>tools?.getResult(id,{
    organizationId:authority.access.organizationId,spaceId:authority.access.spaceId,projectId:resource.projectId,
    resourceId:bridge.agent?.resourceId,resourceType:"runtime-agent"})??Promise.resolve(null));
  const delegated={...context,auth,tools,persistence:session.persistence,persistenceNamespace:session.namespace};
  if(appPath==="/launch")return {status:200,headers:{"content-type":"application/json"},body:Buffer.from(JSON.stringify(authority.launch)).toString("base64")};
  const encoded=body===undefined?Buffer.alloc(0):Buffer.from(JSON.stringify(body));
  const forwarded=Readable.from(encoded.length?[encoded]:[]) as unknown as IncomingMessage;
  forwarded.method=method;forwarded.url=url.pathname+url.search;
  forwarded.headers={"content-type":"application/json","content-length":String(encoded.length)};
  Object.defineProperty(forwarded,"socket",{value:request.socket});
  const capture=new ServerResponse(forwarded),chunks:Buffer[]=[];let bytes=0;
  const append=(value:unknown)=>{if(value!==undefined&&value!==null){const chunk=Buffer.isBuffer(value)?value:Buffer.from(String(value));bytes+=chunk.length;if(bytes>16*1024*1024)throw new HttpRouteError("Shared application response is too large.",413);chunks.push(chunk);}};
  capture.write=((value:unknown)=>{append(value);return true;}) as typeof capture.write;
  capture.end=((value?:unknown)=>{append(value);return capture;}) as typeof capture.end;
  const handled=appAllowed?await handleFreeApplicationRoutes(forwarded,capture,url,delegated)
    :await handleToolRoutes(forwarded,capture,url,{tools:tools!,projects:context.projects,agents:context.agents,auth});
  if(!handled)throw new HttpRouteError("Shared application operation is unavailable.",404);
  await options.authorize();
  const headers:Record<string,string>&{"content-type":string}={"content-type":String(capture.getHeader("content-type")??"application/json"),"cache-control":"private, no-store"};
  // Preserve the existing sealed preview protocol, never cookies, redirects or
  // authentication headers from the delegated route.
  for(const key of ["content-length","x-content-sha256","x-document-display-metadata","x-document-region-metadata",
    "x-comparison-region-metadata","x-comparison-region-batch-metadata","x-comparison-batch-fallback","retry-after"]){
    const value=capture.getHeader(key);if(value!==undefined)headers[key]=String(value);
  }
  return {status:capture.statusCode,headers,body:Buffer.concat(chunks).toString("base64")};
}
