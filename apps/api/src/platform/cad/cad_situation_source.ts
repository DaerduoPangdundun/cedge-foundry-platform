import type {AgentGoalBusinessSource,AgentGoalScope,AgentSituationSubject} from "#shared/agents";
import {CAD_WALL_SITUATION_APPLICATION,CAD_WALL_SITUATION_SUBJECT} from "#shared/agents";
import type {PlatformAgentOperationContext} from "../agents/platform_agent_contract.js";
import type {BusinessSourceSnapshot} from "../agent-supervision/platform_agent_supervision.js";
import type {PlatformOperationContext} from "../operations/platform_operation_registry.js";
import type {PlatformCadService} from "./cad_contract.js";

export const CAD_SITUATION_APPLICATION = "platform.cad.coverage-review";
export const CAD_SITUATION_SUBJECT = "platform.cad.hatch-review.v1";
export {CAD_WALL_SITUATION_APPLICATION,CAD_WALL_SITUATION_SUBJECT};
export const isCadSituationSubject=(type:string)=>type===CAD_SITUATION_SUBJECT||type===CAD_WALL_SITUATION_SUBJECT;
const JOB_ID = /^[a-f0-9]{64}$/u;

export function createCadSituationSource(cad: () => Pick<PlatformCadService,"readWallSituation"|"readHatchSituation"|"listWallSituationSources"> | undefined) {
  async function read(scope: AgentGoalScope, context: PlatformAgentOperationContext, resourceId: string, jobId: string, wall:boolean,signal?: AbortSignal) {
    const service = cad(), access = context.objectAccess;
    const review=wall?service?.readWallSituation:service?.readHatchSituation;
    if (!review || !access || access.organizationId !== scope.organizationId ||
        access.spaceId !== scope.spaceId || access.projectId !== scope.projectId || access.principal?.id !== scope.actor)
      throw Error("CAD situation source is unavailable");
    const request: PlatformOperationContext = {actor: scope.actor,organizationId: scope.organizationId,spaceId: scope.spaceId,
      surface: "http",signal,access: {...access,resourceId,resourceType: "upload-files",scope: "project",mode: "read"}};
    return review(request,jobId);
  }
  return {
    async wallChoices(scope:AgentGoalScope,context:PlatformAgentOperationContext,selection?:{jobId:string;resourceId:string}){
      const service=cad(),access=context.objectAccess;
      if(!service?.listWallSituationSources||!access||access.organizationId!==scope.organizationId||
        access.spaceId!==scope.spaceId||access.projectId!==scope.projectId||access.principal?.id!==scope.actor)
        return {items:[],truncated:false};
      return service.listWallSituationSources({actor:scope.actor,organizationId:scope.organizationId,spaceId:scope.spaceId,surface:"http",access},selection);
    },
    async snapshot(scope: AgentGoalScope, source: AgentGoalBusinessSource, context: PlatformAgentOperationContext, signal: AbortSignal): Promise<BusinessSourceSnapshot> {
      const resourceId = source.applicationResourceId, jobId = source.objectSetId;
      const wall=source.applicationId===CAD_WALL_SITUATION_APPLICATION;
      if ((!wall&&source.applicationId !== CAD_SITUATION_APPLICATION) || source.applicationVersion !== 1 || source.bindingId !== undefined ||
          !resourceId || source.applicationResourceType !== "upload-files" || !JOB_ID.test(jobId))
        throw Error("An exact CAD coverage job and upload resource are required");
      const observation = await read(scope,context,resourceId,jobId,wall,signal);
      const count=observation.kind==="cad-wall-situation-observation.v1"?observation.overlapCount:observation.failureCount;
      const coverage=observation.kind==="cad-wall-situation-observation.v1"&&observation.inventoryCoverage!=="complete_within_policy"?"partial":"complete";
      return {coverage,operationalRole: "risk",members: count === 0 ? [] : [{
        key: observation.caseKey,digest: observation.evidenceDigest,objectTypeId: wall?CAD_WALL_SITUATION_SUBJECT:CAD_SITUATION_SUBJECT,
        objectId: `${resourceId}/${jobId}`,title: wall?"CAD wall station review":"CAD hatch boundary review",
      }]};
    },
    async readSubject(scope: AgentGoalScope, subject: AgentSituationSubject, context: PlatformAgentOperationContext) {
      const separator = subject.objectId.lastIndexOf("/");
      const resourceId = subject.objectId.slice(0,separator), jobId = subject.objectId.slice(separator+1);
      if (!isCadSituationSubject(subject.objectTypeId) || separator < 1 || !JOB_ID.test(jobId)) return undefined;
      try {return await read(scope,context,resourceId,jobId,subject.objectTypeId===CAD_WALL_SITUATION_SUBJECT,AbortSignal.timeout(30_000));} catch {return undefined;}
    }
  };
}
