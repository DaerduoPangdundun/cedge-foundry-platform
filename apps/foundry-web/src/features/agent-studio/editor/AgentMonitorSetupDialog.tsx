import {useRef,useState} from "react";
import {Button,Callout,Classes,Dialog,FormGroup,HTMLSelect,InputGroup,NumericInput,Tag,TextArea} from "@blueprintjs/core";
import {CAD_WALL_INVENTORY_REASONS,CAD_WALL_SITUATION_APPLICATION,type AgentSituationMonitor,type PlatformAgentDraftRecord} from "#shared/agents";
import {useI18n} from "../../../i18n/context";
import {parseCadWallSnapshotReference} from "../../../shared/cadWallSnapshotReference";
import type {AgentSituationActions} from "../hooks/useAgentSituationActions";
import {useAgentGoalCandidates} from "../hooks/useAgentGoalCandidates";
import {monitorSourceKey,useAgentMonitorSources} from "../hooks/useAgentMonitorSources";
import {runtimeAgentBindingFromDraft} from "../model/resourceBinding";
import {goalTeamConfiguration,initialGoalTeamBudget,type GoalTeamMemberDraft} from "../model/goalTeamSetup";
import {initialMonitorSetup,monitorSetupConfiguration} from "../model/situationSetup";
import {AgentGoalBudgetFields} from "./AgentGoalBudgetFields";
import {AgentPublishedTeamPicker} from "./AgentPublishedTeamPicker";
import {goalSetupCopy} from "./agentGoalSetupCopy";
import {monitorSetupCopy} from "./agentMonitorSetupCopy";
import {cadWallInventoryCoverageCopy,cadWallInventoryReasonCopy,cadWallReviewCopy,cadWallSnapshotLookupCopy,situationCopy} from "./agentSituationCopy";
import "./AgentGoalSetupDialog.css";
import "./AgentMonitorSetupDialog.css";

export function AgentMonitorSetupDialog({agent,identity,actions,onCreated,onClose}:{agent:PlatformAgentDraftRecord;identity:string;actions:AgentSituationActions;onCreated:(monitor:AgentSituationMonitor)=>void;onClose:()=>void}){
  const i18n=useI18n(),label=monitorSetupCopy[i18n.locale],teamLabel=goalSetupCopy[i18n.locale],situation=situationCopy[i18n.locale];
  const candidates=useAgentGoalCandidates(agent,{enabled:true,identity}),sources=useAgentMonitorSources(agent,{enabled:true,identity});
  const [draft,setDraft]=useState({...initialMonitorSetup}),[members,setMembers]=useState<GoalTeamMemberDraft[]>([]),[budget,setBudget]=useState({...initialGoalTeamBudget}),[choice,setChoice]=useState("");
  const [reference,setReference]=useState(""),[invalidReference,setInvalidReference]=useState(false);
  const admission=useRef<{fingerprint:string;id:string}|null>(null),busy=actions.busy||actions.stopping;
  const selected=sources.info&&monitorSourceKey(sources.info.source)===choice?sources.info:null;
  const [wallLabel,wallCandidates]=cadWallReviewCopy[i18n.locale];
  const [findSnapshot,referenceLabel,referenceError]=cadWallSnapshotLookupCopy[i18n.locale];
  const [wallComplete,wallPartial,wallUnknown]=cadWallInventoryCoverageCopy[i18n.locale];
  const wallInventory=selected?.wallInventory;
  const wallCoverage=wallInventory?.coverage;
  const wallCoverageLabel=wallCoverage==='complete_within_policy'?wallComplete:wallCoverage==='partial'?wallPartial:wallUnknown;
  const configuration=monitorSetupConfiguration(draft,selected?.source??null,goalTeamConfiguration(members,budget),members.length===0);
  async function findWallSnapshot(){
    setChoice("");
    const projectId=runtimeAgentBindingFromDraft(agent)?.projectId;
    const match=projectId?parseCadWallSnapshotReference(reference,projectId):undefined;
    if(!match){setInvalidReference(true);return;}
    const info=await sources.inspectWallSnapshot(match);
    if(info)setChoice(monitorSourceKey(info.source));
  }
  async function create(){
    if(!configuration||busy||sources.inspecting||candidates.inspecting.length)return;
    const fingerprint=JSON.stringify(configuration);if(admission.current?.fingerprint!==fingerprint)admission.current={fingerprint,id:crypto.randomUUID()};
    const monitor=await actions.create(configuration,admission.current.id);
    if(monitor){onCreated(monitor);onClose();}
  }
  return <Dialog isOpen className="agent-team-setup-dialog agent-monitor-setup-dialog" title={label.title} icon="feed" onClose={onClose} canOutsideClickClose={!busy} canEscapeKeyClose={!busy} isCloseButtonShown={!busy}>
    <div className={Classes.DIALOG_BODY}>
      <p className="agent-team-setup__hint">{label.observeHelp}</p>
      {actions.error||sources.error||candidates.error?<Callout intent="danger">{actions.error||sources.error||candidates.error}</Callout>:null}
      <FormGroup label={label.name}><InputGroup autoFocus fill aria-label={label.name} maxLength={200} disabled={busy} value={draft.name} onChange={event=>setDraft(old=>({...old,name:event.target.value}))}/></FormGroup>
      <FormGroup label={label.objective}><TextArea fill rows={2} aria-label={label.objective} maxLength={20000} disabled={busy} value={draft.objective} onChange={event=>setDraft(old=>({...old,objective:event.target.value}))}/></FormGroup>
      <div className="agent-monitor-setup__source"><FormGroup label={label.source} helperText={label.sourceHelp}>
        <HTMLSelect fill aria-label={label.source} value={choice} disabled={busy||sources.loading||sources.inspecting} onChange={event=>{const key=event.target.value;setChoice(key);const option=sources.choices.find(value=>value.key===key);if(option)void sources.inspect(option);}}>
          <option value="">{sources.loading?teamLabel.refresh:label.sourcePlaceholder}</option>{sources.choices.map(option=><option key={option.key} value={option.key}>{option.source.applicationId===CAD_WALL_SITUATION_APPLICATION
            ? `${wallLabel} · ${option.title} · ${new Date(option.label).toLocaleString(i18n.locale)}`
            : `${option.title} · ${option.label} · v${option.source.applicationVersion}`}</option>)}
        </HTMLSelect>
      </FormGroup><Button small minimal icon="refresh" loading={sources.loading} disabled={busy||sources.inspecting} aria-label={`${teamLabel.refresh} ${label.source}`} onClick={()=>{setChoice("");void sources.load();}}/>
      </div>
      <details className="agent-monitor-setup__advanced"><summary>{findSnapshot}</summary>
        <FormGroup label={referenceLabel} intent={invalidReference?"danger":"none"} helperText={invalidReference?referenceError:undefined}>
          <InputGroup fill aria-label={referenceLabel} maxLength={10_000} value={reference} disabled={busy||sources.inspecting}
            onChange={event=>{setReference(event.currentTarget.value);setInvalidReference(false);}}/>
        </FormGroup>
        <Button small icon="search" text={findSnapshot} disabled={busy||sources.loading||sources.inspecting||!reference.trim()} onClick={()=>void findWallSnapshot()}/>
      </details>
      {!sources.loading&&!sources.choices.length?<Callout>{label.emptySources}</Callout>:null}
      {sources.truncated?<Callout>{label.truncated}</Callout>:null}
      {selected?<div className="agent-monitor-setup__source-status"><span>{label.sourceCheck}</span>
        {selected.source.applicationId===CAD_WALL_SITUATION_APPLICATION
          ? <><Tag minimal intent={wallCoverage==='complete_within_policy'?'none':'warning'}>{wallCoverageLabel}</Tag><span>{selected.label}</span></>
          : <><Tag minimal>{situation.coverageStates[selected.coverage]}</Tag><span>{selected.objectTypeId}</span></>}
      </div>:null}
      {selected?.source.applicationId===CAD_WALL_SITUATION_APPLICATION?<>
        {wallInventory?<p>{wallCandidates} {wallInventory.candidateCount.toLocaleString(i18n.locale)}</p>:null}
        {(wallInventory?.reasons.length??1)>0?<Callout intent="warning"><ul>{(wallInventory?.reasons??['coverage_unverified'] as const).map(reason=>
          <li key={reason}>{cadWallInventoryReasonCopy[i18n.locale][CAD_WALL_INVENTORY_REASONS.indexOf(reason)]}</li>)}</ul></Callout>:null}
      </>:null}
      <AgentPublishedTeamPicker members={members} setMembers={setMembers} candidates={candidates} disabled={busy}/>
      <FormGroup label={label.criteria}><TextArea fill rows={2} aria-label={label.criteria} maxLength={32015} disabled={busy} value={draft.criteria} onChange={event=>setDraft(old=>({...old,criteria:event.target.value}))}/></FormGroup>
      <details className="agent-monitor-setup__advanced"><summary>{label.investigationBudget}</summary><AgentGoalBudgetFields value={budget} onChange={patch=>setBudget(old=>({...old,...patch}))} disabled={busy}/></details>
      <details className="agent-monitor-setup__advanced"><summary>{label.limits}</summary><div className="agent-monitor-setup__grid">
        <FormGroup label={label.interval}><NumericInput fill aria-label={label.interval} min={15} max={3600} value={draft.intervalSeconds} disabled={busy} onValueChange={(_number,text)=>setDraft(old=>({...old,intervalSeconds:text}))}/></FormGroup>
        <FormGroup label={label.maxCases}><NumericInput fill aria-label={label.maxCases} min={1} max={100000} value={draft.maxCases} disabled={busy} onValueChange={(_number,text)=>setDraft(old=>({...old,maxCases:text}))}/></FormGroup>
        <FormGroup label={label.maxEvidence}><NumericInput fill aria-label={label.maxEvidence} min={10} max={100000} value={draft.maxEvidence} disabled={busy} onValueChange={(_number,text)=>setDraft(old=>({...old,maxEvidence:text}))}/></FormGroup>
      </div></details>
    </div>
    <div className={Classes.DIALOG_FOOTER}><span className="agent-monitor-setup__footer-note">{label.observationOnly} · {teamLabel.selected} {members.length} / 8</span><div className={Classes.DIALOG_FOOTER_ACTIONS}>
      <Button disabled={busy} onClick={onClose}>{label.cancel}</Button><Button intent="primary" icon="feed" loading={actions.busy} disabled={!configuration||busy||sources.inspecting||candidates.inspecting.length>0||agent.status!=="published"} onClick={()=>void create()}>{label.start}</Button>
    </div></div>
  </Dialog>;
}
