import type { PlatformAgentProjectResourceFilters } from "../../agents/platform_agent_contract.js";
import type { AgentSupervisionOptions } from "../goals/supervisor_contracts.js";
import { readScopedBusinessSource } from "../goals/supervisor_business_polling.js";
import type { AgentSituationRepository } from "./situation_contracts.js";
import { claimSituationSource, finishSituationSource } from "./situation_model.js";
import { situationCaseId } from "./situation_validation.js";

/** No model calls: independent, leased source traversal produces evidence for later assessment. */
export function createSituationPoller(namespace:string,repo:AgentSituationRepository,options:AgentSupervisionOptions,now:()=>Date=()=>new Date()) {
  return async (filters:PlatformAgentProjectResourceFilters,isCurrent:()=>boolean=()=>true):Promise<void> => {
    if(!filters.organizationId||!filters.spaceId||options.supervisionEnabled===false)return;
    const due=await repo.list(namespace,{organizationId:filters.organizationId,spaceId:filters.spaceId,projectId:filters.projectId},{dueAt:now().toISOString(),limit:20});
    let index=0;
    await Promise.all(Array.from({length:Math.min(4,due.length)},async()=>{
      while(index<due.length&&isCurrent()) {
        const initial=due[index++]!,m=initial.monitor;
        const claim=await repo.change(namespace,m,m.monitorId,[],u=>isCurrent()?claimSituationSource(u.state,now()):undefined);
        if(!claim)continue;
        try {
          const current=await repo.read(namespace,m,m.monitorId);if(!current)continue;
          const snapshot=await readScopedBusinessSource(current.monitor,current.authority,current.monitor.source,options,claim.cursor,true);
          if(!isCurrent())continue;
          const ids=snapshot.members.map(member=>situationCaseId(m.monitorId,member));
          await repo.change(namespace,m,m.monitorId,ids,u=>finishSituationSource(u,claim,snapshot,now()));
        } catch(error) {
          if(!isCurrent())continue;
          const capacity=error instanceof Error&&/case count|evidence sequence|limit|bound|exceed/i.test(error.message);
          await repo.change(namespace,m,m.monitorId,[],u=>finishSituationSource(u,claim,undefined,now(),capacity));
        }
      }
    }));
  };
}
