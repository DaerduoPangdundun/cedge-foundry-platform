import type { AgentGoalEventRule, AgentGoalScope, AgentGoalBusinessSource } from "#shared/agents";
import type { AgentGoalRepository, AgentGoalState } from "./supervisor_repository.js";
import type { AgentSupervisionOptions } from "./supervisor_contracts.js";
import { restoreSupervisionAuthority } from "./supervisor_authority.js";
import { businessSourceEnabled, scopedBusinessSourceSnapshot, claimBusinessSource, finishBusinessSource } from "./supervisor_business_sources.js";
import { isRegisteredSituationEvidenceSubject, situationEvidenceSourceForApplication } from "../situations/situation_evidence_source.js";
import { CAD_SITUATION_APPLICATION,CAD_WALL_SITUATION_APPLICATION } from "../../cad/cad_situation_source.js";

export async function readBusinessSource(state: AgentGoalState, rule: AgentGoalEventRule, options: AgentSupervisionOptions) {
  return readScopedBusinessSource(state.goal,state.authority,rule.source!,options);
}

export async function readScopedBusinessSource(scope: AgentGoalScope, authority: AgentGoalState["authority"], source: AgentGoalBusinessSource, options: AgentSupervisionOptions, cursor?: string, situation = false) {
  const cad = situation && [CAD_SITUATION_APPLICATION,CAD_WALL_SITUATION_APPLICATION].includes(source.applicationId);
  const adapter=situation?situationEvidenceSourceForApplication(options.situationEvidenceSources,source.applicationId):undefined;
  const reader = options.readBusinessSituation;
  if (adapter ? adapter.applicationVersion!==source.applicationVersion||cursor!==undefined : cad ? !options.cadSituationSource || cursor !== undefined : !reader) throw new Error("Business situation monitoring is unavailable in this runtime");
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      (async () => {
        const context = await restoreSupervisionAuthority(scope, authority, options);
        controller.signal.throwIfAborted();
        const snapshot = adapter ? await adapter.snapshot(scope,source,context,controller.signal) : cad ? await options.cadSituationSource!.snapshot(scope,source,context,controller.signal)
          : scopedBusinessSourceSnapshot(scope.projectId,source,await reader!({scope,source,context,signal:controller.signal,...(cursor ? {cursor}: {})}));
        controller.signal.throwIfAborted();
        if (adapter ? snapshot.nextCursor!==undefined||snapshot.hasMore===true||snapshot.members.some(member=>member.objectTypeId!==adapter.subjectObjectTypeId)
          : snapshot.members.some(member=>isRegisteredSituationEvidenceSubject(options.situationEvidenceSources,member)))
          throw Error("Situation evidence source delivered an invalid subject or cursor");
        // A credential revoked while the source was loading cannot admit that result.
        await restoreSupervisionAuthority(scope, authority, options);
        controller.signal.throwIfAborted();
        return snapshot;
      })(),
      new Promise<never>((_, reject) => { timer = setTimeout(() => { controller.abort(); reject(new Error("Business source read timed out")); }, 30_000); timer.unref?.(); })
    ]);
  } finally { if (timer) clearTimeout(timer); }
}

/** Separate scheduler lane: ObjectSet I/O never blocks cancellation or Job reconciliation. */
export function createBusinessSourcePoller(namespace: string, repo: AgentGoalRepository, options: AgentSupervisionOptions) {
  return async (states: AgentGoalState[], isCurrent: () => boolean = () => true): Promise<void> => {
    const due = states.filter(businessSourceEnabled).flatMap(state => state.goal.proactiveRules
      .filter(rule => {
        if (!rule.enabled || rule.eventType !== "business.situation.changed") return false;
        const cursor = state.goal.businessSourceCheckpoints?.find(cursor => cursor.ruleId === rule.id);
        return !cursor || cursor.revision !== state.goal.revision || cursor.policyVersion !== state.goal.policyVersion
          || Date.parse(cursor.nextCheckAt) <= Date.now() && (!cursor.leaseUntil || Date.parse(cursor.leaseUntil) <= Date.now());
      })
      .map(rule => ({ state, rule }))).sort((a, b) => {
        const next = (item: typeof a) => item.state.goal.businessSourceCheckpoints?.find(cursor => cursor.ruleId === item.rule.id)?.nextCheckAt ?? "";
        return next(a).localeCompare(next(b));
      }).slice(0, 20);
    let index = 0;
    await Promise.all(Array.from({ length: Math.min(4, due.length) }, async () => {
      while (index < due.length && isCurrent()) {
        const { state, rule } = due[index++]!;
        const claim = await repo.change(namespace, state.goal, state.goal.goalId, current => isCurrent() ? claimBusinessSource(current, rule.id) : undefined);
        if (!claim) continue;
        try {
          const snapshot = await readBusinessSource(state, claim.rule, options);
          if (isCurrent()) await repo.change(namespace, state.goal, state.goal.goalId, current => finishBusinessSource(current, claim, snapshot));
        } catch {
          // Do not expose source contents or credential errors through the public monitor status.
          if (isCurrent()) await repo.change(namespace, state.goal, state.goal.goalId, current => finishBusinessSource(current, claim, undefined));
        }
      }
    }));
  };
}
