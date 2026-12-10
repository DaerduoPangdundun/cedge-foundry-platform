import type { IncomingMessage, ServerResponse } from "node:http";
import { z } from "zod";
import type { ToolResultRecord } from "#shared";
import { PLATFORM_FREE_APPLICATION_RESOURCE_TYPE, type FreeApplicationTaskHistory, type FreeApplicationTaskSummary,
  type FreeApplicationTaskPage, type FreeApplicationOpenedTask } from "#shared/applications";
import type { FreeApplicationHistoryScope } from "../../core/persistence/platform_free_application_history_persistence.js";
import { persistenceNamespace } from "../../core/persistence/platform_persistence_helpers.js";
import { sendJson } from "../../http/http.js";
import { HttpRouteError, matchRoutePath, readJsonBodyWithLimitAndSchema } from "../../http/route_helpers.js";
import { requestStrictObject } from "../../http/request_schema.js";
import { freeApplicationPublication, resolveFreeApplicationBridge } from "../../platform/applications/publication/free_application_publication.js";
import { assertFreeApplicationPrimaryResult, assertFreeApplicationTaskReferences, assertFreeApplicationTaskQuery, assertFreeApplicationReviewSources, freeApplicationTaskDescriptorSchema,
  legacyFreeApplicationDescriptor, validateFreeApplicationHistoryResult } from "../../platform/applications/capabilities/cad_review_history.js";
import { requireRouteProjectAccess } from "../access/route_project_access.js";
import type { FreeApplicationRouteContext } from "../free_applications.js";
import {canonicalApplicationJson} from "../../platform/applications/runtime/free_application_json.js";
import {requireDrawingDocumentResultSourceAccess} from "./drawing_document_result_access.js";
import {queryFreeApplicationHistory,freeApplicationHistoryRepeatable} from "../../platform/applications/support/free_application_history_query.js";

const id = z.string().min(1).max(200);
const saveSchema = requestStrictObject({taskId: id, title: z.string().trim().min(1).max(120), primaryResultId: id,
  inspectionResultId: id.optional(), resultIds: z.array(id).min(1).max(128), descriptor: freeApplicationTaskDescriptorSchema,
  expectedUpdatedAt: z.string().datetime().optional(), draftOfTaskId: id.optional()});
const savedCursorSchema = z.object({updatedAt: z.string().datetime(), resourceId: id}).strict();
const legacyCursorSchema = z.object({createdAt: z.string().datetime(), resultId: id}).strict();
function cursor<T>(value: string | null, schema: z.ZodType<T>): T | undefined {
  if (value === null || value === "end") return undefined;
  try { if (value.length > 1024) throw new Error(); return schema.parse(JSON.parse(Buffer.from(value, "base64url").toString("utf8"))); }
  catch { throw new HttpRouteError("invalid task history cursor", 400); }
}
const encode = (value: unknown) => value ? Buffer.from(JSON.stringify(value)).toString("base64url") : null;
const publicRequest = (value: unknown): Record<string, unknown> => {
  const input = value as Record<string, unknown>;
  // Tool configuration, actor context and connector credentials stay in the host/server.
  const keys = ["operation", "table", "sourceScope", "fileId", "drawingId", "offset", "blockedOffset", "metricKind", "candidateSource",
    "quantityUnit", "layer", "entityType", "textContains", "expectedSnapshotId", "handle", "entityIds", "fieldNames", "limit", "blockedLimit","expectedSourceSha256","pageNumber","rotation"];
  return Object.fromEntries(keys.filter(key => input[key] !== undefined).map(key => [key, input[key]]));
};
const summary = (task: FreeApplicationTaskHistory): FreeApplicationTaskSummary => {
  const {applicationVersion: _a, applicationArtifactSha256: _b, agentId: _c, agentResourceId: _d, agentVersion: _e,
    inspectionResultId: _f, resultRefs: _g, ...head} = task; return head;
};

export async function handleFreeApplicationCadHistoryRoutes(request: IncomingMessage, response: ServerResponse, url: URL,
  context: FreeApplicationRouteContext): Promise<boolean> {
  const collection = matchRoutePath(url, "/api/free-apps/:resourceId/tasks");
  const open = matchRoutePath(url, "/api/free-apps/:resourceId/tasks/:taskId/open");
  const route = collection ?? open;
  if (!route) return false;
  if (!(collection && ["GET", "POST"].includes(request.method ?? "")) && !(open && request.method === "POST")) throw new HttpRouteError("task history method not allowed", 405);
  const projectId = url.searchParams.get("projectId")?.trim();
  const access = await requireRouteProjectAccess(request, {...context, scope: {projectId, resourceId: route.resourceId,
    resourceType: PLATFORM_FREE_APPLICATION_RESOURCE_TYPE}, mode: "read", area: "free application history"});
  const resource = access.resource!, publication = freeApplicationPublication(resource);
  if (resource.status !== "active" || !publication) throw new HttpRouteError("application publication is unavailable", 409);
  if (url.searchParams.get("version") !== String(publication.version)) throw new HttpRouteError("application publication changed; reload the application", 409);
  const bridge = await resolveFreeApplicationBridge({projects: context.projects!, agents: context.agents,
    projectId: resource.projectId, access: access.accessOptions, bridge: publication.bridge});
  const store = context.persistence?.freeApplicationHistory;
  if (!store || !context.tools || !bridge.agent || !bridge.tools.some(name=>["agent.cad","agent.inspect_drawing_document"].includes(name))) throw new HttpRouteError("application task history is unavailable", 503);
  const namespace = persistenceNamespace(context.persistenceNamespace), scope: FreeApplicationHistoryScope = {
    organizationId: access.organizationId, spaceId: access.spaceId, actor: access.actor!, projectId: resource.projectId,
    applicationResourceId: resource.resourceId, agentId: bridge.agent.agentId, agentResourceId: bridge.agent.resourceId};
  const configured = bridge.publicConfiguration?.drawings;
  const projectDrawingIds = Array.isArray(configured) ? configured.flatMap(d => d && typeof d === "object" && "id" in d && typeof d.id === "string" ? [d.id] : []) : [];
  const cache = new Map<string, ToolResultRecord>();
  const authorizedFiles = new Set<string>();
  async function read(id: string, sha?: string) {
    const record = cache.get(id) ?? await context.tools!.getResult(id, {...scope, resourceId: scope.agentResourceId, resourceType: "runtime-agent"});
    const drawing = validateFreeApplicationHistoryResult(record, scope, bridge.resourceIds, projectDrawingIds, sha,bridge.tools);
    if (drawing.sourceScope === "project_file") {
      const key = JSON.stringify([drawing.sourceResourceId, drawing.fileId, drawing.sourceSha256]);
      if(record?.tool.name==="agent.inspect_drawing_document"&&!authorizedFiles.has(key)){
        await requireDrawingDocumentResultSourceAccess(request,{auth:context.auth,projects:context.projects,agents:context.agents,tools:context.tools,allowedSourceResourceIds:bridge.resourceIds},record);authorizedFiles.add(key);
      }
      if (!authorizedFiles.has(key)) {
        let cursor: string | undefined, found = false;const cursors=new Set<string>();
        for(let page=0;page<20;page++){
          const files = await context.projects!.listResourceFiles(scope.projectId, drawing.sourceResourceId!, {...access.accessOptions, limit: 200, cursor});
          const file = files.items.find(file => file.fileId === drawing.fileId);
          if (file) {
            if (file.sha256 !== drawing.sourceSha256) throw new HttpRouteError("task source file changed", 409);
            found = true; break;
          }
          const next=files.page.nextCursor??undefined;
          if(!next)break;
          if(cursors.has(next)||page===19)throw new HttpRouteError("task source directory exceeds limits or repeats its cursor",403);
          cursors.add(next);cursor=next;
        }
        if (!found) throw new HttpRouteError("task source file is unavailable", 403);
        authorizedFiles.add(key);
      }
    }
    cache.set(id, record!); return {record: record!, drawing};
  }
  async function authorize(task: FreeApplicationTaskHistory, full: boolean) {
    assertFreeApplicationTaskReferences(task);
    const primaryRef = task.resultRefs.find(r => r.resultId === task.primaryResultId)!;
    const {drawing, record: primary} = await read(task.primaryResultId, primaryRef.sha256);
    assertFreeApplicationPrimaryResult(primary);
    assertFreeApplicationTaskQuery(primary, task.descriptor);
    if (["id", "sourceScope", "sourceResourceId", "fileId", "sourceSha256"].some(key =>
      drawing[key as keyof typeof drawing] !== task.drawing[key as keyof typeof drawing])) throw new HttpRouteError("task drawing identity changed", 409);
    if (full) for (const ref of task.resultRefs) {
      const other = await read(ref.resultId, ref.sha256);
      if (other.drawing.sourceSha256 !== drawing.sourceSha256 || other.drawing.id !== drawing.id
        || other.drawing.sourceResourceId !== drawing.sourceResourceId || other.drawing.fileId !== drawing.fileId) throw new HttpRouteError("task results mix drawing sources", 409);
    }
    if(full)assertFreeApplicationReviewSources(task,cache);
  }
  response.setHeader("Cache-Control", "private, no-store");
  if (collection && request.method === "POST") {
    const body = await readJsonBodyWithLimitAndSchema(request, 128 * 1024, saveSchema);
    const existing = await store.getTask(namespace, scope, body.taskId);
    if (existing && (!body.expectedUpdatedAt || body.expectedUpdatedAt !== existing.updatedAt) || !existing && body.expectedUpdatedAt) throw new HttpRouteError("task history changed; reopen before saving", 409);
    if (existing) await authorize(existing, true);
    const {record: primary, drawing} = await read(body.primaryResultId);
    assertFreeApplicationPrimaryResult(primary);
    if (!existing && body.taskId !== body.primaryResultId) {
      if (!/^draft:[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/iu.test(body.taskId)
        || !body.draftOfTaskId || body.draftOfTaskId === body.taskId) throw new HttpRouteError("new task identity must match its original result or an explicit recovery draft", 422);
      const original = await store.getTask(namespace, scope, body.draftOfTaskId);
      if (!original || original.primaryResultId !== body.primaryResultId) throw new HttpRouteError("recovery draft must retain its authorized original task and sealed primary result", 404);
      await authorize(original, true);
    } else if (!existing && body.draftOfTaskId) throw new HttpRouteError("a recovery draft requires its own draft identity", 422);
    if (existing && existing.draftOfTaskId !== body.draftOfTaskId) throw new HttpRouteError("task draft origin cannot change", 409);
    if (existing && existing.primaryResultId !== primary.resultId) throw new HttpRouteError("task primary result cannot change", 409);
    const resultIds = [...new Set(body.resultIds)], resultRefs = [];
    for (const id of resultIds) {const {record} = await read(id); resultRefs.push({resultId: id, sha256: record.sha256});}
    const now = new Date(Math.max(Date.now(), Date.parse(existing?.updatedAt ?? "") + 1 || 0)).toISOString();
    const task: FreeApplicationTaskHistory = {...body, drawing, resultRefs, createdAt: existing?.createdAt ?? primary.createdAt,
      updatedAt: now, ...(existing?.lastOpenedAt ? {lastOpenedAt:existing.lastOpenedAt} : {}), origin: existing?.origin ?? "application",
      applicationVersion: existing?.applicationVersion ?? publication.version,
      applicationArtifactSha256: existing?.applicationArtifactSha256 ?? publication.artifact.sha256,
      agentId: scope.agentId, agentResourceId: scope.agentResourceId, agentVersion: existing?.agentVersion ?? bridge.agent.version};
    // Request-only concurrency and unsealed IDs are never stored as task fields.
    delete (task as unknown as Record<string, unknown>).expectedUpdatedAt;
    delete (task as unknown as Record<string, unknown>).resultIds;
    await authorize(task, true);
    const content=(value:FreeApplicationTaskHistory)=>({title:value.title,primaryResultId:value.primaryResultId,inspectionResultId:value.inspectionResultId,
      descriptor:value.descriptor,resultRefs:[...value.resultRefs].sort((a,b)=>a.resultId.localeCompare(b.resultId))});
    if(existing&&canonicalApplicationJson(content(existing))===canonicalApplicationJson(content(task))){
      const latest=await store.getTask(namespace,scope,body.taskId);
      if(!latest||latest.updatedAt!==existing.updatedAt)throw new HttpRouteError("task history changed; reopen before saving",409);
      sendJson(response,summary(latest));return true;
    }
    await store.saveTask(namespace, scope, task, body.expectedUpdatedAt);
    sendJson(response, summary(task), existing ? 200 : 201); return true;
  }
  if (open && request.method === "POST") {
    await readJsonBodyWithLimitAndSchema(request, 1024, z.object({}).strict());
    let task = await store.getTask(namespace, scope, open.taskId);
    const previous = task?.updatedAt;
    if (!task && /^legacy:[a-f0-9-]{36}$/iu.test(open.taskId)) {
      const {record: primary, drawing} = await read(open.taskId.slice(7)); assertFreeApplicationPrimaryResult(primary);
      const inspectionId = await store.findInspection(namespace, scope, drawing.sourceSha256, primary.createdAt);
      const refs = [{resultId: primary.resultId, sha256: primary.sha256}];
      if (inspectionId) {const inspection = await read(inspectionId); refs.push({resultId: inspectionId, sha256: inspection.record.sha256});}
      task = {taskId: open.taskId, title: drawing.name, createdAt: primary.createdAt, updatedAt: new Date().toISOString(),
        origin: "legacy_tool_result", drawing, primaryResultId: primary.resultId, descriptor: legacyFreeApplicationDescriptor(primary), resultRefs: refs,
        ...(inspectionId ? {inspectionResultId: inspectionId} : {}), applicationVersion: publication.version, applicationArtifactSha256: publication.artifact.sha256,
        agentId: scope.agentId, agentResourceId: scope.agentResourceId, agentVersion: bridge.agent.version};
    }
    if (!task) throw new HttpRouteError("task history not found", 404);
    await authorize(task, true);
    const repeatable=freeApplicationHistoryRepeatable(cache.get(task.primaryResultId)!);
    // Reopening a saved review is read-only. Materialize a legacy reference once, without creating versions on every view.
    if (!previous&&repeatable) {
      task = {...task, lastOpenedAt: task.updatedAt};
      await store.saveTask(namespace, scope, task);
    }
    if(previous&&!task.lastOpenedAt&&store.markTaskOpened){
      const openedAt=new Date().toISOString(),marked=await store.markTaskOpened(namespace,scope,task.taskId,openedAt);
      task=marked??{...task,lastOpenedAt:openedAt};
    }
    // Response-only qualification uses the full original input; never persist this derived flag.
    const openedTask={...task,repeatable};
    const result: FreeApplicationOpenedTask = {task:openedTask, results: task.resultRefs.map(ref => {
      const record = cache.get(ref.resultId)!;
      return {resultId: record.resultId, sha256: record.sha256, toolName: record.tool.name,
        request: publicRequest(record.input), result: record.result as Record<string, unknown>};
    })};
    sendJson(response, result); return true;
  }
  if(url.searchParams.has("query")){
    if(url.searchParams.has("legacyCursor"))throw new HttpRouteError("unified task history cannot mix legacy cursors",400);
    const savedOnly=url.searchParams.get("savedOnly")==="true";
    if(savedOnly&&store.pruneUnopenedTasks)await store.pruneUnopenedTasks(namespace,scope,new Date(Date.now()-48*60*60*1000).toISOString());
    const fileAccessCache=new Set<string>();
    const result=await queryFreeApplicationHistory({store,namespace,scope:{...scope,sourceResourceIds:bridge.resourceIds,projectDrawingIds,limit:100,...(savedOnly?{savedOnly:true}:{})},
      query:url.searchParams.get("query")!,limit:Number(url.searchParams.get("limit")??10),cursor:url.searchParams.get("cursor")??undefined,
      page:url.searchParams.has("page")?Number(url.searchParams.get("page")):undefined,
      binding:[publication.version,bridge.agent.version,bridge.tools],authorize:async candidate=>{
        if(savedOnly&&candidate.kind!=="saved")return null;
        try{
          const record=candidate.record;if(!record)return null;
          if(candidate.kind==="saved"&&(!candidate.expectedSha||!/^[a-f0-9]{64}$/u.test(candidate.expectedSha)))return null;
          const drawing=validateFreeApplicationHistoryResult(record,scope,bridge.resourceIds,projectDrawingIds,candidate.expectedSha,bridge.tools);
          assertFreeApplicationPrimaryResult(record);
          const repeatable=freeApplicationHistoryRepeatable(record,candidate.unknownQueryFields);
          if(drawing.sourceScope==="project_file"){
            const key=JSON.stringify([drawing.sourceResourceId,drawing.fileId,drawing.sourceSha256]);
            if(!fileAccessCache.has(key)){
              if(record.tool.name==="agent.inspect_drawing_document")await requireDrawingDocumentResultSourceAccess(request,{auth:context.auth,projects:context.projects,agents:context.agents,tools:context.tools,allowedSourceResourceIds:bridge.resourceIds},record);
              else{
                const sourceAccess=await requireRouteProjectAccess(request,{...context,scope:{projectId:scope.projectId,resourceId:drawing.sourceResourceId},mode:"read",area:"task history source"});
                let token:string|undefined,found=false;const cursors=new Set<string>();
                for(let page=0;page<20;page++){
                  const directory=await context.projects!.listResourceFiles(scope.projectId,drawing.sourceResourceId!,{...sourceAccess.accessOptions,limit:200,cursor:token});
                  const file=directory.items.find(f=>f.fileId===drawing.fileId);
                  if(file){if(file.sha256!==drawing.sourceSha256||file.projectId!==scope.projectId||file.resourceId!==drawing.sourceResourceId)throw new HttpRouteError("task source file changed",409);found=true;break;}
                  token=directory.page.nextCursor??undefined;if(!token)break;
                  if(cursors.has(token)||page===19)throw new HttpRouteError("task source directory exceeds limits",413);cursors.add(token);
                }if(!found)throw new HttpRouteError("task source file is unavailable",403);
              }fileAccessCache.add(key);
            }
          }
          if(candidate.kind==="saved"){
            const task=candidate.task!;if(!task||task.primaryResultId!==record.resultId||typeof task.taskId!=="string"||typeof task.title!=="string"||!task.title||task.title.length>120)return null;
            if(!task.drawing||typeof task.drawing.name!=="string"||typeof task.createdAt!=="string"||!Number.isFinite(Date.parse(task.createdAt))
              ||typeof task.updatedAt!=="string"||!Number.isFinite(Date.parse(task.updatedAt))||!task.descriptor||!["application","legacy_tool_result"].includes(task.origin))return null;
            if(!freeApplicationTaskDescriptorSchema.safeParse(task.descriptor).success)return null;
            assertFreeApplicationTaskQuery(record,task.descriptor);
            if(["id","sourceScope","sourceResourceId","fileId","sourceSha256"].some(k=>task.drawing[k as keyof typeof drawing]!==drawing[k as keyof typeof drawing]))return null;
            return {taskId:task.taskId,title:task.title,createdAt:task.createdAt,updatedAt:task.updatedAt,
              ...(task.lastOpenedAt?{lastOpenedAt:task.lastOpenedAt}:{}),origin:task.origin,primaryResultId:task.primaryResultId,drawing,
              descriptor:{draft:task.descriptor.draft},...(!repeatable?{repeatable:false}:{})};
          }
          return {taskId:`legacy:${record.resultId}`,title:drawing.name,createdAt:record.createdAt,updatedAt:record.createdAt,origin:"legacy_tool_result",
            primaryResultId:record.resultId,drawing,descriptor:{draft:legacyFreeApplicationDescriptor(record).draft},...(!repeatable?{repeatable:false}:{})};
        }catch(error){if(error instanceof HttpRouteError&&[403,404,409,410,422].includes(error.status))return null;throw error;}
      }});
    const latest=await requireRouteProjectAccess(request,{...context,scope:{projectId:scope.projectId,resourceId:scope.applicationResourceId,
      resourceType:PLATFORM_FREE_APPLICATION_RESOURCE_TYPE},mode:"read",area:"free application history"});
    const latestPublication=latest.resource&&freeApplicationPublication(latest.resource);
    if(latest.actor!==scope.actor||latest.organizationId!==scope.organizationId||latest.spaceId!==scope.spaceId||!latestPublication
      ||latestPublication.version!==publication.version||canonicalApplicationJson(latestPublication.bridge)!==canonicalApplicationJson(publication.bridge))
      throw new HttpRouteError("application publication changed; restart task history",409);
    const latestBridge=await resolveFreeApplicationBridge({projects:context.projects!,agents:context.agents,projectId:scope.projectId,
      access:latest.accessOptions,bridge:latestPublication.bridge});
    if(canonicalApplicationJson(latestBridge)!==canonicalApplicationJson(bridge))throw new HttpRouteError("application Agent changed; restart task history",409);
    sendJson(response,result);return true;
  }
  if(url.searchParams.has("page"))throw new HttpRouteError("numbered task history pages require the unified query mode",400);
  const count = Number(url.searchParams.get("limit") ?? 20);
  if (!Number.isSafeInteger(count) || count < 1 || count > 50) throw new HttpRouteError("invalid task history limit", 400);
  const savedCursor = cursor(url.searchParams.get("cursor"), savedCursorSchema), legacyCursor = cursor(url.searchParams.get("legacyCursor"), legacyCursorSchema);
  const saved = url.searchParams.get("cursor") === "end" ? {tasks: [], nextCursor: undefined} : await store.listTasks(namespace, scope, {limit: count, cursor: savedCursor});
  const tasks: FreeApplicationTaskSummary[] = [];
  for (const task of saved.tasks) {
    try {await authorize(task, false); tasks.push(summary(task));}
    catch (error) {if (!(error instanceof HttpRouteError) || ![403,404,409].includes(error.status)) throw error;}
  }
  const legacy = url.searchParams.get("legacyCursor") === "end" ? [] : await store.listLegacyResults(namespace, {...scope,
    sourceResourceIds: bridge.resourceIds, projectDrawingIds, cursor: legacyCursor, limit: count + 1});
  for (const record of legacy.slice(0, count)) {
    const taskId = `legacy:${record.resultId}`;
    if (await store.getTask(namespace, scope, taskId)) continue;
    try {
      const drawing = validateFreeApplicationHistoryResult(record, scope, bridge.resourceIds, projectDrawingIds,undefined,bridge.tools);
      assertFreeApplicationPrimaryResult(record);
      tasks.push({taskId, title: drawing.name, createdAt: record.createdAt, updatedAt: record.createdAt,
        origin: "legacy_tool_result", primaryResultId: record.resultId, drawing, descriptor: legacyFreeApplicationDescriptor(record)});
    } catch (error) {if (!(error instanceof HttpRouteError)) throw error;}
  }
  const last = legacy.length > count ? legacy[count - 1] : undefined;
  const result: FreeApplicationTaskPage = {tasks, page: {cursor: encode(saved.nextCursor), legacyCursor: encode(last && {createdAt: last.createdAt, resultId: last.resultId})}};
  sendJson(response, result); return true;
}
