import {useCallback, useEffect, useRef, useState} from "react";
import {parseAgentGoalCommand, type AgentGoalBudget, type AgentGoalCommand, type AgentGoalResponse, type AgentGoalView, type PlatformAgentDraftRecord} from "#shared/agents";
import {apiGet, apiPatch, apiPost, apiPut} from "../../../shared/api";
import {runtimeAgentBindingFromDraft} from "../model/resourceBinding";
import type {GoalCreateConfiguration} from "../model/goalTeamSetup";

export type GoalSubmitResult = {handled: boolean; accepted: boolean; inputId?: string};
export type SupervisionOptions = {enabled?: boolean; identity?: string; onAcceptedInput?: (text: string) => void; prepareCreate?: () => Promise<boolean>};
const terminal = (view: AgentGoalView) => ["completed", "stopped"].includes(view.goal.status);

/** Requests belong to a single selected actor/resource/conversation generation. */
export function useAgentSupervision(agent: PlatformAgentDraftRecord | null, conversationId: string, sessionId?: string | null, options: SupervisionOptions = {}) {
  const binding = runtimeAgentBindingFromDraft(agent);
  const identity = JSON.stringify([options.enabled, options.identity, agent?.agentId, binding?.projectId, binding?.resourceId, conversationId, sessionId]);
  const scope = useRef({identity, epoch: 0});
  if (scope.current.identity !== identity) scope.current = {identity, epoch: scope.current.epoch + 1};
  const epoch = scope.current.epoch;
  const effectiveConversationId = sessionId ? `agent-session:${sessionId}` : conversationId;
  const [view, setView] = useState<AgentGoalView | null>(null);
  const current = useRef<AgentGoalView | null>(null);
  const viewEpoch = useRef(epoch);
  const hydrated = useRef(false);
  const canonicalConversation = useRef<string | null>(null);
  const [loading, setLoading] = useState(options.enabled === true);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [stopping, setStopping] = useState(false);
  const [requestedObjective, setRequestedObjective] = useState<string | null>(null);
  const [receipt, setReceipt] = useState<string | null>(null);
  const requests = useRef(new Set<AbortController>());
  const read = useRef<Promise<void> | null>(null);
  const readAbort = useRef<AbortController | null>(null);
  const mutation = useRef(0);
  const locked = useRef(0);
  const stopLock = useRef(false);
  const stopFence = useRef<string | null>(null);
  const replacement = useRef<string | null>(null);
  const requestedText = useRef<string | null>(null);
  const acceptedInput = useRef(options.onAcceptedInput); acceptedInput.current = options.onAcceptedInput;
  const prepareCreate = useRef(options.prepareCreate); prepareCreate.current = options.prepareCreate;
  const path = options.enabled && binding && agent ? `/api/agents/${encodeURIComponent(agent.agentId)}/goals` : null;
  const query = binding ? new URLSearchParams({projectId: binding.projectId, resourceId: binding.resourceId, resourceType: "runtime-agent"}).toString() : "";
  const alive = () => scope.current.epoch === epoch;

  const accept = useCallback((next: AgentGoalView) => {
    if (scope.current.epoch !== epoch || next.goal.agentId !== agent?.agentId || next.goal.projectId !== binding?.projectId || next.goal.resourceId !== binding?.resourceId) return false;
    if (sessionId && next.goal.conversationId !== effectiveConversationId || canonicalConversation.current && next.goal.conversationId !== canonicalConversation.current) return false;
    canonicalConversation.current = next.goal.conversationId;
    const old = current.current;
    if (old?.goal.goalId === next.goal.goalId && next.goal.version < old.goal.version) return false;
    if (old && old.goal.goalId !== next.goal.goalId && (!terminal(old) || next.goal.createdAt < old.goal.createdAt)) return false;
    if (stopFence.current === next.goal.goalId && !["stopping", "stopped", "completed"].includes(next.goal.status)) return false;
    if (old?.goal.goalId !== next.goal.goalId) setReceipt(null);
    current.current = next; viewEpoch.current = epoch; hydrated.current = true; setLoading(false);
    setView(next);
    return true;
  }, [epoch, agent?.agentId, binding?.projectId, binding?.resourceId, effectiveConversationId, sessionId]);

  const refresh = useCallback((): Promise<void> => {
    if (!path || document.visibilityState === "hidden") return Promise.resolve();
    if (read.current) return read.current;
    const abort = new AbortController();
    requests.current.add(abort); readAbort.current = abort;
    const observedMutation = mutation.current;
    const flight: Promise<void> = Promise.resolve().then(async () => {
      try {
        const result = await apiGet<{goals: AgentGoalResponse[]}>(`${path}?${query}&conversationId=${encodeURIComponent(effectiveConversationId)}`, {signal: abort.signal, retry: false, dedupe: false});
        if (scope.current.epoch !== epoch || abort.signal.aborted || observedMutation !== mutation.current) return;
        const values = result.goals.map(x => x.view).sort((a, b) => b.goal.createdAt.localeCompare(a.goal.createdAt));
        const next = values.find(x => !terminal(x)) ?? values[0];
        if (next) accept(next);
        hydrated.current = true; setLoading(false);
      } catch (e) {
        if (scope.current.epoch === epoch && !abort.signal.aborted) setError(e instanceof Error ? e.message : String(e));
      } finally {
        requests.current.delete(abort);
        if (readAbort.current === abort) {read.current = null; readAbort.current = null;}
      }
    });
    read.current = flight;
    return flight;
  }, [path, query, effectiveConversationId, epoch, accept]);

  useEffect(() => {
    current.current = null; viewEpoch.current = epoch; hydrated.current = false; canonicalConversation.current = null; setLoading(!!path); read.current = null; locked.current = 0; stopLock.current = false; stopFence.current = null; replacement.current = null; requestedText.current = null;
    setView(null); setError(null); setBusy(false); setStopping(false); setReceipt(null); setRequestedObjective(null);
    if (!path) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let disposed = false;
    let schedule = 0;
    const poll = async () => {const turn = ++schedule; await refresh(); if (!disposed && turn === schedule && document.visibilityState !== "hidden") timer = setTimeout(() => void poll(), 2000);};
    const visibility = () => {
      clearTimeout(timer); ++schedule;
      if (document.visibilityState === "hidden") {readAbort.current?.abort(); readAbort.current = null; read.current = null;}
      else void poll();
    };
    void poll(); document.addEventListener("visibilitychange", visibility);
    return () => {disposed = true; clearTimeout(timer); document.removeEventListener("visibilitychange", visibility); for (const request of requests.current) request.abort(); requests.current.clear();};
  }, [refresh]);

  async function mutate(action: (signal: AbortSignal) => Promise<AgentGoalResponse|null>, stop = false): Promise<AgentGoalResponse | null> {
    if (!alive() || (stop ? stopLock.current : locked.current || stopLock.current || !!stopFence.current)) return null;
    if (stop) {
      for (const request of requests.current) request.abort();
      locked.current = 0; setBusy(false);
    }
    const abort = new AbortController(); requests.current.add(abort);
    const serial = ++mutation.current;
    if (stop) {stopLock.current = true; setStopping(true);} else {locked.current = serial; setBusy(true);}
    setError(null);
    try {
      const response = await action(abort.signal);
      if (!alive() || abort.signal.aborted || serial !== mutation.current) return null;
      return response&&accept(response.view) ? response : null;
    } catch (e) {
      if (alive() && !abort.signal.aborted) setError(e instanceof Error ? e.message : String(e));
      return null;
    } finally {
      requests.current.delete(abort);
      if (alive()) {if (stop) {stopLock.current = false; setStopping(false);} else if (locked.current === serial) {locked.current = 0; setBusy(false);}}
    }
  }
  async function create(objective: string,configuration:GoalCreateConfiguration={}) {
    if (!path || !alive()) return null;
    if (current.current && terminal(current.current)) stopFence.current = null;
    const captured=structuredClone(configuration);
    const result = await mutate(async signal => {
      if (prepareCreate.current && !await prepareCreate.current()) return null;
      if (!alive()||signal.aborted) return null;
      if (agent?.status !== "published") {rejectSubmission("publication"); return null;}
      return apiPost<AgentGoalResponse>(`${path}?${query}`, {...captured,objective, conversationId: effectiveConversationId, clientRequestId: crypto.randomUUID(), ...(sessionId ? {sessionId} : {})}, {signal});
    });
    return result;
  }
  async function startGoal(objective:string,configuration:GoalCreateConfiguration):Promise<GoalSubmitResult>{
    const goal=viewEpoch.current===epoch?current.current:null;
    if(!options.enabled||!alive()||!path||!hydrated.current||!objective.trim()||objective.trim().length>20000||goal&&!terminal(goal))return {handled:true,accepted:false};
    return {handled:true,accepted:!!await create(objective.trim(),configuration)};
  }
  function rejectSubmission(reason: "binding" | "publication" | "save"): GoalSubmitResult {
    if (alive()) setError(`/goal-${reason}`);
    return {handled: true, accepted: false};
  }
  async function submit(text: string): Promise<GoalSubmitResult> {
    if (!options.enabled || !alive()) return {handled: false, accepted: false};
    const parsed = parseAgentGoalCommand(text), goal = viewEpoch.current === epoch ? current.current : null;
    if (!path) return parsed.kind === "simple" ? {handled: false, accepted: false} : rejectSubmission("binding");
    if (parsed.kind === "goal" && !hydrated.current) return {handled: true, accepted: false};
    if (parsed.kind === "simple" && (viewEpoch.current !== epoch || !hydrated.current)) return {handled: true, accepted: false};
    if (parsed.kind === "simple" && goal && ["stopping", "pausing"].includes(goal.goal.status)) return {handled: true, accepted: false};
    if (parsed.kind === "simple" && (!goal || goal.goal.mode === "simple" || terminal(goal))) return {handled: false, accepted: false};
    if (parsed.kind === "empty_goal") {setError("/goal"); return {handled: true, accepted: false};}
    if (parsed.kind === "goal") {
      if (replacement.current) return {handled: true, accepted: false};
      if (goal && !terminal(goal)) {requestedText.current = text; setRequestedObjective(parsed.objective); return {handled: true, accepted: false};}
      return {handled: true, accepted: !!await create(parsed.objective)};
    }
    const result = await mutate(signal => apiPost<AgentGoalResponse>(`${path}/${encodeURIComponent(goal!.goal.goalId)}/inputs?${query}`, {id: crypto.randomUUID(), text}, {signal}));
    if (result?.accepted && result.inputId) {setReceipt(result.inputId); return {handled: true, accepted: true, inputId: result.inputId};}
    return {handled: true, accepted: false};
  }
  async function command(command: AgentGoalCommand): Promise<boolean> {
    const goal = viewEpoch.current === epoch ? current.current : null;
    if (!path || !goal) return false;
    if (command === "stop" && stopLock.current) return false;
    if (command === "stop") stopFence.current = goal.goal.goalId;
    const result = await mutate(signal => apiPost<AgentGoalResponse>(`${path}/${encodeURIComponent(goal.goal.goalId)}/commands?${query}`, {command, expectedRevision: goal.goal.revision}, {signal}), command === "stop");
    if (!result && command === "stop" && alive()) stopFence.current = null;
    return !!result;
  }
  async function answerTicket(ticketId: string, text: string): Promise<GoalSubmitResult> {
    const goal = viewEpoch.current === epoch ? current.current : null;
    const ticket = goal?.tickets.find(value => value.id === ticketId && value.revision === goal.goal.revision && value.status !== "superseded");
    if (!options.enabled || !alive() || !path || !goal || goal.redacted || !ticket || !text.trim() || text.length > 20_000
      || terminal(goal) || ["pausing", "stopping"].includes(goal.goal.status)) return {handled: true, accepted: false};
    const result = await mutate(signal => apiPost<AgentGoalResponse>(`${path}/${encodeURIComponent(goal.goal.goalId)}/inputs?${query}`,
      {id: crypto.randomUUID(), text, ticketId}, {signal}));
    if (result?.accepted && result.inputId) {setReceipt(result.inputId); return {handled: true, accepted: true, inputId: result.inputId};}
    return {handled: true, accepted: false};
  }
  async function revise(objective: string, changes: {budget?: Partial<AgentGoalBudget>; criteria?: string[]} = {}): Promise<boolean> {
    const goal = viewEpoch.current === epoch ? current.current : null;
    if (!path || !goal) return false;
    const result = await mutate(signal => apiPatch<AgentGoalResponse>(`${path}/${encodeURIComponent(goal.goal.goalId)}?${query}`, {objective, ...changes, expectedRevision: goal.goal.revision}, {signal}));
    if (result) {
      if (objective === requestedObjective && requestedText.current) acceptedInput.current?.(requestedText.current);
      requestedText.current = null; setRequestedObjective(null);
    }
    return !!result;
  }
  async function replaceGoal(): Promise<boolean> {
    if (!requestedObjective || replacement.current) return false;
    replacement.current = requestedObjective;
    const ok = await command("stop");
    if (!ok) replacement.current = null;
    return ok;
  }
  useEffect(() => {
    if (view?.goal.status !== "stopped" || !replacement.current || stopping) return;
    const objective = replacement.current; replacement.current = null; stopFence.current = null;
    void create(objective).then(result => {if (result && alive()) {if (requestedText.current) acceptedInput.current?.(requestedText.current); requestedText.current = null; setRequestedObjective(null);}});
  }, [view, stopping]);
  async function policy(mode: "off" | "observe" | "auto"): Promise<boolean> {
    const goal = viewEpoch.current === epoch ? current.current : null;
    if (!path || !goal) return false;
    return !!await mutate(signal => apiPut<AgentGoalResponse>(`${path}/${encodeURIComponent(goal.goal.goalId)}/policy?${query}`, {mode, expectedRevision: goal.goal.revision, rules: [{id: "session-files", eventType: "session.files.updated", effect: "followup", enabled: true}]}, {signal}));
  }
  return {view: viewEpoch.current === epoch ? view : null, error: viewEpoch.current === epoch ? error : null, loading: viewEpoch.current !== epoch ? options.enabled === true : loading, busy, stopping, receipt: viewEpoch.current === epoch ? receipt : null, requestedObjective: viewEpoch.current === epoch ? requestedObjective : null, setRequestedObjective, submit, startGoal, answerTicket, rejectSubmission, command, revise, replaceGoal, refresh, policy};
}
export type AgentSupervisionController = ReturnType<typeof useAgentSupervision>;
