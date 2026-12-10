import type {PlatformPersistenceService} from "../../../core/persistence/platform_persistence_service.js";
import type {FreeApplicationStoredState} from "../../../core/persistence/platform_free_application_state_persistence.js";
import type {FreeApplicationAnalysisQueue} from "../../../core/persistence/platform_free_application_analysis_persistence.js";
import type {FreeApplicationTaskHistory} from "#shared/applications";
import {HttpRouteError} from "../../../http/route_helpers.js";
import type {ToolResultRecord} from "#shared";

/** Anonymous drafts have the lifetime of their visitor session. Keep them outside
 * durable project namespaces: those namespaces carry canonical project/resource
 * foreign keys and must never be invented or copied for anonymous visitors.
 * Source files and tool results continue through the real governed services.
 */
export function createFreeApplicationVisitorPersistence(base:PlatformPersistenceService,readResult:(id:string)=>Promise<ToolResultRecord|null>):PlatformPersistenceService{
  const result=Object.create(base) as PlatformPersistenceService;
  let state:FreeApplicationStoredState|null=null,queue:FreeApplicationAnalysisQueue|null=null;
  const tasks=new Map<string,FreeApplicationTaskHistory>();
  const identity=(scope:{organizationId?:string;spaceId?:string;projectId:string;applicationResourceId:string;actor:string})=>
    JSON.stringify([scope.organizationId,scope.spaceId,scope.projectId,scope.applicationResourceId,scope.actor]);
  let boundScope:string|undefined;
  function bind(scope:Parameters<typeof identity>[0]){const key=identity(scope);if(boundScope&&key!==boundScope)throw new HttpRouteError("Visitor draft scope changed.",403);boundScope=key;}
  function bounded(value:unknown,max:number){if(Buffer.byteLength(JSON.stringify(value))>max)throw new HttpRouteError("Visitor draft storage limit reached.",413);}
  result.freeApplicationState={
    async readState(_namespace,scope){bind(scope);return structuredClone(state);},
    async saveState(_namespace,value){bind(value.scope);bounded(value,512*1024);state=structuredClone(value);}
  };
  result.freeApplicationAnalysis={
    async readQueue(_namespace,scope){bind(scope);return structuredClone(queue);},
    async saveQueue(_namespace,value){bind(value.scope);bounded(value,1024*1024);queue=structuredClone(value);},
    async listTenantScopes(){return [];},async listPendingScopes(){return [];}
  };
  result.freeApplicationHistory={
    async listQueryCandidates(_namespace,scope){bind(scope);const candidates=[];
      for(const task of [...tasks.values()].sort((a,b)=>b.updatedAt.localeCompare(a.updatedAt))){
        const record=await readResult(task.primaryResultId),expectedSha=task.resultRefs.find(ref=>ref.resultId===task.primaryResultId)?.sha256;
        candidates.push({kind:"saved" as const,task:structuredClone(task),record,...(expectedSha?{expectedSha}:{})});
      }return {candidates};},
    async getTask(_namespace,scope,id){bind(scope);return structuredClone(tasks.get(id)??null);},
    async listTasks(_namespace,scope,options){bind(scope);return {tasks:[...tasks.values()].sort((a,b)=>b.updatedAt.localeCompare(a.updatedAt)).slice(0,Math.min(100,options.limit)).map(task=>structuredClone(task))};},
    async saveTask(_namespace,scope,task,expectedUpdatedAt){bind(scope);const old=tasks.get(task.taskId);
      if(old&&old.updatedAt!==expectedUpdatedAt||!old&&expectedUpdatedAt!==undefined)throw new HttpRouteError("Visitor task changed; reload before saving.",409);
      if(!old&&tasks.size>=100)throw new HttpRouteError("Visitor task limit reached.",413);
      const candidate=new Map(tasks);candidate.set(task.taskId,task);bounded([...candidate.values()],2*1024*1024);tasks.set(task.taskId,structuredClone(task));},
    async listLegacyResults(_namespace,scope){bind(scope);return [];},
    async findInspection(_namespace,scope){bind(scope);return null;},
    async listDrawingDocumentIndexCandidates(_namespace,scope){bind(scope);return {revisionSha256:"0".repeat(64),scopedCount:0,cursorPresent:scope.cursor===undefined,references:[]};}
  };
  return result;
}
