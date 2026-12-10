import {useEffect, useState} from "react";
import {Button, Callout, FormGroup, HTMLSelect, Intent, NumericInput, ProgressBar, Tag, TextArea} from "@blueprintjs/core";
import {useI18n} from "../../../i18n/context";
import type {AgentSupervisionController} from "../hooks/useAgentSupervision";
import {goalCopy} from "./agentGoalCopy";
import {AgentTeamPanel} from "./AgentTeamPanel";
import "./AgentGoalPanel.css";

export function AgentGoalPanel({controller: c,showStatus=true}: {controller: AgentSupervisionController;showStatus?:boolean}) {
  const i18n = useI18n(), label = goalCopy[i18n.locale];
  const [editing, setEditing] = useState(false), [objective, setObjective] = useState("");
  const g = c.view?.goal;
  const [budget, setBudget] = useState({calls: "", tokens: "", workers: "", cost: ""});
  const validBudget = [budget.calls, budget.tokens, budget.workers].every(value => Number.isSafeInteger(Number(value)) && Number(value) > 0) && (g?.budget.maxEstimatedCostUsd === undefined || !!budget.cost) && (!budget.cost || Number.isFinite(Number(budget.cost)) && Number(budget.cost) > 0);
  useEffect(() => {setEditing(false); setObjective("");}, [g?.goalId]);
  const ended = g && ["completed", "stopped"].includes(g.status);
  const resumable = g && ["paused", "blocked", "waiting_for_user", "budget_exhausted", "draft"].includes(g.status);
  const detailState = (status: string) => label.detailStates[status] ?? label.unknown;
  return <section className="agent-goal-panel" aria-label={label.supervised}>
    <div className="agent-goal-panel__header">
      <Tag intent={g?.mode === "supervised" ? Intent.PRIMARY : Intent.NONE}>{g?.mode === "supervised" ? label.supervised : label.simple}</Tag>
      {!g ? <span>{c.loading ? label.loading : label.hint}</span> : showStatus ? <Tag minimal>{label.states[g.status]}</Tag> : null}
    </div>
    {c.error ? <Callout intent={Intent.DANGER}>{c.error === "/goal" ? label.hint : c.error === "/goal-binding" ? label.binding : c.error === "/goal-publication" ? label.publication : c.error === "/goal-save" ? label.saveFailed : c.error}</Callout> : null}
    {c.receipt ? <Callout intent={Intent.SUCCESS} aria-live="polite">{label.receipt} <code>{c.receipt}</code></Callout> : null}
    {g ? <>
      <h3 className="agent-goal-panel__objective">{g.objective}</h3>
      {g.originalInput && g.originalInput !== g.objective ? <details><summary>{label.original}</summary><p>{g.originalInput}</p></details> : null}
      {g.attention ? <Callout intent={Intent.WARNING}>{g.attention}</Callout> : null}
      {g.criteria.length ? <ol className="agent-goal-panel__criteria">{g.criteria.map(criterion => <li key={criterion.id}>
        <Tag minimal intent={criterion.status === "passed" ? Intent.SUCCESS : criterion.status === "failed" ? Intent.DANGER : Intent.NONE}>{detailState(criterion.status)}</Tag>{" "}
        {criterion.text} <Tag minimal>{criterion.inferred ? label.inferred : label.explicit}</Tag>
        {criterion.evidence.length ? <details><summary>{label.evidence}</summary><ul>{criterion.evidence.map((e, i) => <li key={i}>{e}</li>)}</ul></details> : null}
      </li>)}</ol> : null}
      <ProgressBar animate={g.status === "active" || g.status === "reviewing"} value={g.criteria.length ? g.criteria.filter(x => x.status === "passed").length / g.criteria.length : 0}/>
      <div className="agent-goal-panel__actions">
        {!ended && !resumable ? <Button small icon="pause" disabled={c.busy || c.stopping || g.status === "pausing" || g.status === "stopping"} onClick={() => void c.command("pause")}>{label.pause}</Button> : null}
        {resumable ? <Button small icon="play" loading={c.busy} disabled={c.stopping} onClick={() => void c.command("resume")}>{label.resume}</Button> : null}
        {!ended ? <Button small minimal icon="stop" intent={Intent.DANGER} loading={c.stopping} disabled={c.stopping || g.status === "stopping"} onClick={() => void c.command("stop")}>{label.stop}</Button> : null}
        {!ended ? <Button small minimal icon="edit" disabled={c.busy || c.stopping || g.status === "stopping"} onClick={() => {setObjective(g.objective); setBudget({calls: String(g.budget.maxProviderCalls), tokens: String(g.budget.maxTotalTokens), workers: String(g.budget.maxWorkers), cost: g.budget.maxEstimatedCostUsd === undefined ? "" : String(g.budget.maxEstimatedCostUsd)}); setEditing(true);}}>{label.edit}</Button> : null}
      </div>
      {editing ? <FormGroup label={label.edit}>
        <TextArea fill value={objective} onChange={e => setObjective(e.target.value)}/>
        {(["calls", "tokens", "workers", "cost"] as const).map(key => <FormGroup key={key} label={label[key]}><NumericInput aria-label={label[key]} min={key === "cost" ? 0 : 1} minorStepSize={key === "cost" ? 0.001 : 0.1} stepSize={key === "cost" ? 0.01 : 1} value={budget[key]} onValueChange={(_value, text) => setBudget(old => ({...old, [key]: text}))}/></FormGroup>)}
        <Button small disabled={!objective.trim() || !validBudget || c.busy || c.stopping} onClick={() => void c.revise(objective, {budget: {maxProviderCalls: Number(budget.calls), maxTotalTokens: Number(budget.tokens), maxWorkers: Number(budget.workers), ...(budget.cost ? {maxEstimatedCostUsd: Number(budget.cost)} : {})}}).then(saved => {if (saved) setEditing(false);})}>{label.save}</Button>
        <Button small minimal onClick={() => setEditing(false)}>{label.cancel}</Button>
      </FormGroup> : null}
      {c.requestedObjective ? <Callout intent={Intent.WARNING}>
        <p>{label.duplicate}</p><p>{c.requestedObjective}</p>
        <Button small disabled={c.busy || c.stopping || g.status === "stopping"} onClick={() => void c.revise(c.requestedObjective!)}>{label.save}</Button>
        <Button small intent={Intent.DANGER} disabled={c.stopping || g.status === "stopping"} onClick={() => void c.replaceGoal()}>{label.replace}</Button>
        <Button small minimal disabled={g.status === "stopping"} onClick={() => c.setRequestedObjective(null)}>{label.cancel}</Button>
      </Callout> : null}
      {g.result ? <div className="agent-goal-panel__result">{g.result}</div> : null}
      {c.view ? <AgentTeamPanel key={`${g.goalId}:${g.revision}`} view={c.view} controller={c}/> : null}
      <details className="agent-goal-panel__budget-details"><summary>{label.calls} <strong>{g.usage.providerCalls} / {g.budget.maxProviderCalls}</strong><span> · {label.tokens} {new Intl.NumberFormat(i18n.locale,{notation:"compact"}).format(g.usage.totalTokens)} / {new Intl.NumberFormat(i18n.locale,{notation:"compact"}).format(g.budget.maxTotalTokens)}</span></summary><dl className="agent-goal-panel__budget">
        <div><dt>{label.calls}</dt><dd>{g.usage.providerCalls} / {g.budget.maxProviderCalls} · {label.reserved}: {g.usage.reservedCalls}</dd></div>
        <div><dt>{label.tokens}</dt><dd>{g.usage.totalTokens} / {g.budget.maxTotalTokens} · {label.reserved}: {g.usage.reservedTokens}</dd></div>
        <div><dt>{label.cost}</dt><dd>{g.usage.costKnown === false || (g.usage.unknownCostCalls ?? 0) > 0 || g.usage.costKnown === undefined && g.usage.providerCalls > 0 ? <><Tag minimal intent={Intent.WARNING}>{label.unknown}</Tag> · {label.knownPart}: </> : null}{g.usage.estimatedCostUsd}{g.budget.maxEstimatedCostUsd === undefined ? "" : ` / ${g.budget.maxEstimatedCostUsd}`} · {label.reserved}: {g.usage.reservedCostUsd}</dd></div>
        <div><dt>{label.workers}</dt><dd>{g.budget.maxWorkers}</dd></div>
        {g.budget.maxDurationMs === undefined ? null : <div><dt>{label.duration}</dt><dd>{g.budget.maxDurationMs}</dd></div>}
      </dl></details>
      {c.view?.tickets.length ? <details><summary>{label.tasks} ({c.view.tickets.length})</summary>{c.view.tickets.map(ticket => <article key={ticket.id}>
        <strong>{ticket.title}</strong> <Tag minimal>{detailState(ticket.status)}</Tag>
        <p>{ticket.instruction}</p>{ticket.result ? <p>{ticket.result}</p> : null}
        {ticket.evidence.map((e, i) => <p key={i}>{e}</p>)}{ticket.runId ? <code>{ticket.runId}</code> : null}
      </article>)}</details> : null}
      {c.view?.assignments.length ? <details><summary>{label.assignments} ({c.view.assignments.length})</summary>{c.view.assignments.map(assignment => <article key={assignment.id}>
        <Tag minimal>{detailState(assignment.role)}</Tag> <Tag minimal>{detailState(assignment.status)}</Tag>
        {assignment.error ? <p>{assignment.error}</p> : null}{assignment.runId ? <code>{assignment.runId}</code> : null}
      </article>)}</details> : null}
      {c.view?.inputs.length ? <details><summary>{label.inputs} ({c.view.inputs.length})</summary>{c.view.inputs.map(input => <article key={input.id}>
        <Tag minimal>{detailState(input.status)}</Tag> <span>#{input.seq}</span><p>{input.text}</p>
      </article>)}</details> : null}
      {!ended ? <details><summary>{label.policy}</summary><HTMLSelect aria-label={label.policy} value={g.proactiveMode ?? "off"} disabled={c.busy || c.stopping || g.status === "stopping"} onChange={e => {const value = e.target.value; if (value === "off" || value === "observe" || value === "auto") void c.policy(value);}} options={[{value: "off", label: label.off}, {value: "observe", label: label.observe}, {value: "auto", label: label.auto}]}/></details> : null}
    </> : null}
  </section>;
}
