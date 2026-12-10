import {useRef, useState} from "react";
import {Button, Callout, FormGroup, Icon, Intent, Tag, TextArea} from "@blueprintjs/core";
import type {AgentGoalTicket, AgentGoalView, AgentWorkReportRecord} from "#shared/agents";
import {useI18n} from "../../../i18n/context";
import type {AgentSupervisionController} from "../hooks/useAgentSupervision";
import {teamCopy} from "./agentTeamCopy";
import {goalCopy} from "./agentGoalCopy";
import "./AgentTeamPanel.css";

type TeamReplyController=Pick<AgentSupervisionController,"view"|"busy"|"stopping"|"answerTicket">;
function HumanReply({ticket, controller}: {ticket: AgentGoalTicket; controller: TeamReplyController}) {
  const label = teamCopy[useI18n().locale], [text, setText] = useState(""), [saved, setSaved] = useState(false);
  const latest = useRef(text); latest.current = text;
  const disabled = controller.busy || controller.stopping || ["pausing", "stopping", "completed", "stopped"].includes(controller.view?.goal.status ?? "stopped");
  return <FormGroup className="agent-team__reply" label={label.reply} labelFor={`agent-reply-${ticket.id}`}>
    <TextArea id={`agent-reply-${ticket.id}`} fill value={text} maxLength={20000} disabled={disabled} onChange={event => {setText(event.target.value); setSaved(false);}}/>
    <div className="agent-team__reply-footer"><Button small intent={Intent.PRIMARY} icon="send-message" disabled={disabled || !text.trim()} loading={controller.busy} onClick={() => {
      const sent = text;
      void controller.answerTicket(ticket.id, sent).then(result => {
        if (result.accepted && latest.current === sent) {setText(""); setSaved(true);}
      });
    }}>{label.send}</Button>
    {saved ? <p role="status">{label.accepted}</p> : null}</div>
  </FormGroup>;
}

function WorkReport({report}: {report: AgentWorkReportRecord}) {
  const label = teamCopy[useI18n().locale];
  return <div className="agent-team__report">
    <p className="agent-team__summary">{report.summary}</p>
    {report.waitingFor ? <Callout>{report.waitingFor.reason}</Callout> : null}
    {report.question ? <Callout className="agent-team__question" icon="help" intent={Intent.WARNING}>{report.question}</Callout> : null}
    {report.handoff ? <Callout>{report.handoff.reason} <Tag minimal>{report.handoff.capability}</Tag></Callout> : null}
    <details className="agent-team__report-details"><summary>{label.workReport}<span>{label.facts} {report.facts.length} · {label.unknowns} {report.unknowns.length}</span></summary>
    {([[label.facts, report.facts], [label.hypotheses, report.hypotheses]] as const).map(([title, rows]) => rows.length ? <section key={title}>
      <h5>{title}</h5><ul>{rows.map((row,index) => <li key={index}>{row.text}{row.evidence.length ? <details><summary>{label.evidence}</summary>{row.evidence.map(value => <code key={value}>{value}</code>)}</details> : null}</li>)}</ul>
    </section> : null)}
    {report.unknowns.length ? <section><h5>{label.unknowns}</h5><ul>{report.unknowns.map((value,index) => <li key={index}>{value}</li>)}</ul></section> : null}
    <details><summary>{label.evidence}</summary><code>{report.runId}</code>{report.evidence.map(value => <code key={value}>{value}</code>)}</details></details>
  </div>;
}

/** Public Goal projection only: credentials, prompts and private conversation history stay server-side. */
export function AgentTeamPanel({view, controller}: {view: AgentGoalView; controller: TeamReplyController}) {
  const i18n = useI18n(), label = teamCopy[i18n.locale], goalLabel = goalCopy[i18n.locale];
  if (view.redacted) return null;
  const g = view.goal, specialists = g.specialists ?? [], tickets = view.tickets.filter(value => value.revision === g.revision && value.status !== "superseded");
  const coordinator = (role: "planner" | "reviewer", title: string) => {const assignments=view.assignments.filter(value => value.revision === g.revision && value.role === role);return <div><Icon icon={role==="planner"?"flow-branch":"endorsed"} size={16}/><strong>{title}</strong>{assignments.length?assignments.map(value =>
    <span key={value.id}>{goalLabel.detailStates[value.status] ?? goalLabel.unknown}</span>):<span>{goalLabel.detailStates.pending}</span>}</div>;};
  return <section className="agent-team" aria-label={label.team}>
    <div className="agent-team__roles">
      {coordinator("planner",label.director)}
      <div><Icon icon="people" size={16}/><strong>{label.specialists}</strong><span>{specialists.length || label.defaultWorker}</span></div>
      {coordinator("reviewer",label.independentReview)}
    </div>
    {view.assignments.some(value => value.revision === g.revision && value.usageState === "unknown") ? <Callout intent={Intent.WARNING}>{label.unknownUsage}</Callout> : null}
    {specialists.length ? <details><summary>{label.scope}</summary>{specialists.map(specialist => <article key={specialist.id}>
      <strong>{specialist.id}</strong><p>{specialist.description}</p>{specialist.capabilities.map(value => <Tag key={value} minimal>{value}</Tag>)}
    </article>)}</details> : null}
    {!tickets.length ? <p>{label.noTasks}</p> : tickets.map(ticket => {
      const specialist = specialists.find(value => value.id === ticket.specialistId);
      const assignments = view.assignments.filter(value => value.revision === g.revision && value.ticketId === ticket.id);
      return <article className={`agent-team__task${ticket.report?.status==="needs_human"?" agent-team__task--attention":""}`} key={`${g.goalId}:${g.revision}:${ticket.id}`}>
        <header><div><span className="agent-team__specialist">{specialist?.capabilities.join(" · ") || label.defaultWorker}</span><h4>{ticket.title}</h4></div><div className="agent-team__task-status"><Tag minimal round intent={ticket.report?.status==="needs_human"?Intent.WARNING:Intent.NONE}>{ticket.report?label[ticket.report.status]:goalLabel.detailStates[ticket.status] ?? goalLabel.unknown}</Tag>
          {ticket.report?.status==="needs_human"&&ticket.report.question?<Button small minimal icon="edit" onClick={()=>{const input=document.getElementById(`agent-reply-${ticket.id}`);input?.scrollIntoView({block:"center"});input?.focus({preventScroll:true});}}>{label.reply}</Button>:null}</div></header>
        {!ticket.report?<p>{ticket.instruction}</p>:null}
        {ticket.dependencies.length ? <p>{label.dependencies}: {ticket.dependencies.map(id => view.tickets.find(value => value.id === id)?.title ?? id).join(" · ")}</p> : null}
        {assignments.length?<details className="agent-team__execution"><summary>{goalLabel.assignments}</summary>{assignments.map(assignment => <div className="agent-team__assignment" key={assignment.id}>
          <Tag minimal>{goalLabel.detailStates[assignment.status] ?? goalLabel.unknown}</Tag>
          {assignment.usageState === "unknown" ? <Callout intent={Intent.WARNING}>{label.unknownUsage}</Callout> : null}
          <span>{label.deadline}: {assignment.executionDeadline === undefined ? label.legacyDeadline : assignment.executionDeadline.notAfter === null ? label.unbounded : <time dateTime={assignment.executionDeadline.notAfter}>{new Date(assignment.executionDeadline.notAfter).toLocaleString(i18n.locale)}</time>}</span>
        </div>)}</details>:null}
        {ticket.report ? <WorkReport report={ticket.report}/> : ticket.result ? <p>{ticket.result}</p> : null}
        {ticket.report?.status === "needs_human" && ticket.report.question ? <HumanReply key={`${g.goalId}:${g.revision}:${ticket.id}:${ticket.report.runId}`} ticket={ticket} controller={controller}/> : null}
      </article>;
    })}
  </section>;
}
