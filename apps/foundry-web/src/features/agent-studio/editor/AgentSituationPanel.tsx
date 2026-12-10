import {useEffect,useState} from "react";
import {AnchorButton, Button, Callout, Intent, Tag} from "@blueprintjs/core";
import {CAD_WALL_INVENTORY_REASONS,type AgentCadWallInventory,type AgentSituationCaseView,type AgentSituationMonitor,type AgentSituationWork,type PlatformAgentDraftRecord} from "#shared/agents";
import {useI18n} from "../../../i18n/context";
import {cadHatchReviewHref,cadWallOpeningReviewHref,cadWallReviewHref,cadWallUnitReviewHref} from "../../../shared/cadHatchReviewLink";
import {useAgentSituations} from "../hooks/useAgentSituations";
import {useAgentSituationActions} from "../hooks/useAgentSituationActions";
import {runtimeAgentBindingFromDraft} from "../model/resourceBinding";
import {AgentMonitorSetupDialog} from "./AgentMonitorSetupDialog";
import {AgentMonitorPolicyDialog} from "./AgentMonitorPolicyDialog";
import {monitorSetupCopy} from "./agentMonitorSetupCopy";
import {AgentSituationCaseControls} from "./AgentSituationCaseControls";
import {situationWorkCopy} from "./agentSituationWorkCopy";
import {goalCopy} from "./agentGoalCopy";
import {cadReviewCheckCopy,cadReviewCopy,cadWallEdgeSampleCopy,cadWallInventoryCoverageCopy,cadWallInventoryReasonCopy,cadWallOpeningProjectionCopy,cadWallOpeningReviewCopy,cadWallOverlapSampleCopy,cadWallOverlapSegmentCopy,cadWallReviewCopy,cadWallUnitReviewCopy,situationCopy} from "./agentSituationCopy";
import "./AgentSituationPanel.css";
import "./AgentMonitorSetupDialog.css";

function WallCoverage({coverage,reasons,candidateCount}:{coverage:AgentCadWallInventory["coverage"];reasons?:AgentCadWallInventory["reasons"];candidateCount?:number}){
  const {locale}=useI18n();
  const [complete,partial,unknown]=cadWallInventoryCoverageCopy[locale];
  const shownReasons=CAD_WALL_INVENTORY_REASONS.filter(reason=>reasons?.includes(reason));
  return <div>
    <Tag minimal intent={coverage==='complete_within_policy'?Intent.NONE:Intent.WARNING}>
      {coverage==='complete_within_policy'?complete:coverage==='partial'?partial:unknown}</Tag>
    {candidateCount===undefined?null:<span> {cadWallReviewCopy[locale][1]} {candidateCount.toLocaleString(locale)}</span>}
    {shownReasons.length?<ul>{shownReasons.map(reason=><li key={reason}>
      {cadWallInventoryReasonCopy[locale][CAD_WALL_INVENTORY_REASONS.indexOf(reason)]}
    </li>)}</ul>:null}
  </div>;
}

function SituationDetail({value}:{value:AgentSituationCaseView}){
  const i18n=useI18n(),label=situationCopy[i18n.locale],goals=goalCopy[i18n.locale];
  if(!value.visible)return <Callout>{label.restricted}</Callout>;
  const cad=value.cadReview,cadLabel=cadReviewCopy[i18n.locale],checkLabel=cadReviewCheckCopy[i18n.locale];
  const wall=value.cadWallReview,[wallTitle,candidates,overlap,shared]=cadWallReviewCopy[i18n.locale];
  const wallSource=wall?.reviewSource&&{...wall.reviewSource,sourceSha256:wall.sourceSha256};
  const opening=wall?.openingReview;
  const [openingTitle,openingStatus,hingeDistance,drawingUnits,openingSample,wallSample]=cadWallOpeningReviewCopy[i18n.locale];
  const [perpendicular,longitudinal,inside,endpoint,outside]=cadWallOpeningProjectionCopy[i18n.locale];
  const formatDistance=(raw:number,meters?:number|null)=>`${(meters??raw).toLocaleString(i18n.locale,{maximumSignificantDigits:4})} ${meters==null?drawingUnits:'m'}`;
  const [edgeReview,segmentNumber,peakOverlap,locatePeak]=cadWallEdgeSampleCopy[i18n.locale];
  const source=cad??wall;
  const sampledCount=cad?.checks?.reduce((total,item)=>total+item.sampledCount,0)??0;
  const work=(title:string,item:AgentSituationWork|undefined)=>item?<section><strong>{title}</strong><Tag minimal>{item.goalStatus&&goals.states[item.goalStatus as keyof typeof goals.states]|| (item.state==="ended"?label.ended:item.state==="failed"?goals.detailStates.failed:item.state==="canceling"?goals.states.stopping:item.state==="pending"?goals.detailStates.pending:label.working)}</Tag>
    {item.stale?<Callout intent={Intent.WARNING}>{label.stale}</Callout>:null}{item.attention?<Callout intent={Intent.WARNING}>{label.attention}</Callout>:null}
  </section>:null;
  return <div className="agent-situations__detail">
    <div className="agent-situations__detail-heading"><div>{source?null:<span>{value.subject?.objectTypeId}</span>}<h4>{wall?wallTitle:cad?cadLabel.title:value.subject?.objectId}</h4></div><Tag minimal round intent={value.status==="needs_human"?Intent.WARNING:Intent.NONE}>{label.states[value.status]}</Tag></div>
    {value.lastObservedAt?<p>{label.observation}: <time dateTime={value.lastObservedAt}>{new Date(value.lastObservedAt).toLocaleString(i18n.locale)}</time></p>:null}
    {cad?<><section><strong>{cadLabel.failures}</strong><Tag minimal intent={Intent.WARNING}>{cad.failureCount.toLocaleString(i18n.locale)}</Tag></section>
      {cad.checks?.length?<div><h4>{checkLabel.title}</h4><ul>{cad.checks.map(({check,sampledCount})=><li key={check}>{checkLabel.labels[check]} {sampledCount>0?<Tag minimal>{sampledCount.toLocaleString(i18n.locale)}</Tag>:null}</li>)}</ul>
        {sampledCount>0&&sampledCount<cad.failureCount?<p>{checkLabel.samples} {sampledCount.toLocaleString(i18n.locale)} / {cad.failureCount.toLocaleString(i18n.locale)}</p>:null}</div>:null}
      </>:null}
    {wall?<>{[[candidates,wall.reviewedCandidateCount],[overlap,wall.overlapCount],[shared,wall.sharedOnlyCount]].map(([name,count])=>
      <section key={name}><strong>{name}</strong><Tag minimal>{count.toLocaleString(i18n.locale)}</Tag></section>)}</>:null}
    {wall?.overlapSegmentCount!==undefined?<section><strong>{cadWallOverlapSegmentCopy[i18n.locale]}</strong><Tag minimal>{wall.overlapSegmentCount.toLocaleString(i18n.locale)}</Tag></section>:null}
    {wall?.inventoryCoverage?<WallCoverage coverage={wall.inventoryCoverage} reasons={wall.inventoryReasons}/>:null}
    {source?.reviewSource?<AnchorButton small icon="share" target="_blank" rel="noopener" href={(wall?cadWallReviewHref:cadHatchReviewHref)({...source.reviewSource,sourceSha256:source.sourceSha256})} text={cadLabel.openDrawing}/>:null}
    {wallSource&&opening?.pairs.length?<details><summary>{openingTitle} ({opening.pairs.length.toLocaleString(i18n.locale)})</summary>
      <p>{openingSample} {opening.openingRowsSampled.toLocaleString(i18n.locale)} / {opening.openingTotal.toLocaleString(i18n.locale)} · {wallSample} {opening.scannedWallCandidates.toLocaleString(i18n.locale)} / {opening.totalWallCandidates.toLocaleString(i18n.locale)}</p>
      <ul>{opening.pairs.map(pair=><li key={pair.openingId}>
        <AnchorButton small minimal icon="locate" target="_blank" rel="noopener"
          href={cadWallOpeningReviewHref(wallSource,pair.openingHandle,pair.wallHandles)} text={`${pair.openingHandle} → ${pair.wallHandles.join(' / ')}`}/>
        <span>{hingeDistance} {formatDistance(pair.distanceRaw,pair.distanceMeters)}</span>
        {pair.projection?<div>
          <Tag minimal intent={pair.projection.position==='beyond_end'?Intent.WARNING:Intent.NONE}>
            {({within_span:inside,at_end:endpoint,beyond_end:outside})[pair.projection.position]}</Tag>
          {' '}{perpendicular} {formatDistance(pair.projection.offset.raw,pair.projection.offset.meters)}
          {pair.projection.position==='beyond_end'?` · ${longitudinal} ${formatDistance(pair.projection.beyondEnd.raw,pair.projection.beyondEnd.meters)}`:null}
        </div>:null}
        {' '}<Tag minimal>{openingStatus}</Tag>
      </li>)}</ul>
    </details>:null}
    {wallSource&&wall?.overlapEdgeSamples?.length?<details><summary>{edgeReview}</summary>
      <ul>{wall.overlapEdgeSamples.map(({handle,segmentIndex,candidateCount,peakConcurrentCandidates,peakRanges,peakRangeCount,points,ranges,rangeCount})=>{
        const distinctPeak=points&&peakRanges?.length&&ranges?.length&&
          (peakRangeCount!==rangeCount||peakRanges.some(([a,b],i)=>!ranges[i]||Math.abs(a-ranges[i][0])>1e-9||Math.abs(b-ranges[i][1])>1e-9));
        return <li key={`${handle}:${segmentIndex}`}>
        <AnchorButton small minimal icon="locate" target="_blank" rel="noopener" href={cadWallReviewHref(wallSource,[handle],points,ranges)} text={handle}/>
        <span>{segmentNumber} {(segmentIndex+1).toLocaleString(i18n.locale)} · {candidates} {candidateCount.toLocaleString(i18n.locale)}</span>
        {peakConcurrentCandidates!==undefined?<Tag minimal>{peakOverlap} {peakConcurrentCandidates.toLocaleString(i18n.locale)}</Tag>:null}
        {ranges&&rangeCount!==undefined&&rangeCount>ranges.length?<Tag minimal>{ranges.length} / {rangeCount}</Tag>:null}
        {distinctPeak?<AnchorButton small minimal icon="locate" target="_blank" rel="noopener" href={cadWallReviewHref(wallSource,[handle],points,peakRanges)} text={locatePeak}/>:null}
      </li>;})}</ul></details>:wallSource&&wall?.overlapSamples?.length?<details><summary>{cadWallOverlapSampleCopy[i18n.locale]}</summary>
      <ul>{wall.overlapSamples.map(handles=><li key={handles.join(':')}><AnchorButton small minimal icon="locate" target="_blank" rel="noopener"
        href={cadWallReviewHref(wallSource,handles)} text={handles.join(' / ')}/></li>)}</ul></details>:null}
    {source?<details><summary>{cadLabel.snapshot}</summary><dl><dt>{cadLabel.snapshot}</dt><dd><code>{source.snapshotId}</code></dd><dt>{cadLabel.drawingHash}</dt><dd><code>{source.sourceSha256}</code></dd></dl></details>:null}
    {work(label.assessment,value.assessment)}{value.assessment?.decision?<p>{value.assessment.decision.reason}</p>:null}
    {work(label.investigation,value.investigation)}
    {value.response?<section><strong>{label.response}</strong><Tag minimal>{value.response.state==="prepared"?label.proposalReady:value.response.state==="verified"?label.verified:value.response.state==="needs_human"?label.attention:value.response.state==="stopped"?goals.states.stopped:value.response.state==="canceling"?goals.states.stopping:["verifying","verification_pending"].includes(value.response.state)?label.verification:label.working}</Tag>
      {value.response.attention?<Callout intent={Intent.WARNING}>{label.attention}</Callout>:null}
    </section>:null}
    {work(label.verification,value.verification)}
    {value.resolution?<section><strong>{label.verified}</strong><ul>{value.resolution.criteria.map(criterion=><li key={criterion.id}>{criterion.text}<p>{criterion.reason}</p><details><summary>{label.evidence}</summary>{criterion.evidence.map(id=><code key={id}>{id}</code>)}</details></li>)}</ul></section>:null}
    {value.evidence?.length?<details><summary>{label.evidence} ({value.evidence.length})</summary><ol>{value.evidence.map(item=><li key={item.id}><time dateTime={item.observedAt}>{new Date(item.observedAt).toLocaleString(i18n.locale)}</time> · {item.applicationId} · {item.objectSetId}</li>)}</ol></details>:null}
  </div>;
}

/** Separate from finite Goals. Reads never start work; every write has an explicit native admission. */
export function AgentSituationPanel({agent,enabled,identity,initiallyOpen=false}:{agent:PlatformAgentDraftRecord|null;enabled:boolean;identity:string;initiallyOpen?:boolean}){
  const i18n=useI18n(),label=situationCopy[i18n.locale],goals=goalCopy[i18n.locale],setupLabel=monitorSetupCopy[i18n.locale],caseLabels=situationWorkCopy[i18n.locale], [open,setOpen]=useState(initiallyOpen);
  const cadLabel=cadReviewCopy[i18n.locale];
  const [wallTitle,,wallOverlap]=cadWallReviewCopy[i18n.locale];
  const state=useAgentSituations(agent,{enabled:enabled&&open,identity});
  const actions=useAgentSituationActions(agent,{enabled:enabled&&open,identity}),binding=runtimeAgentBindingFromDraft(agent);
  const scope=JSON.stringify([enabled,identity,agent?.agentId,binding?.projectId,binding?.resourceId]);
  const [setup,setSetup]=useState<{scope:string;kind:"create"}|{scope:string;kind:"policy";monitor:AgentSituationMonitor}|null>(null);
  useEffect(()=>setSetup(null),[scope]);
  const selected=state.monitors.find(monitor=>monitor.monitorId===state.monitorId),busy=actions.busy||actions.stopping;
  async function command(monitor:AgentSituationMonitor,command:"pause"|"resume"|"stop"|"reauthorize",closeAfter=false){
    const result=await actions.command(monitor,command);if(result){state.acceptMonitor(result);if(closeAfter)close();}else void state.refresh();
  }
  const close=()=>setSetup(old=>old?.scope===scope?null:old);
  if(!enabled||!agent)return null;
  return <details className="agent-situations" open={open} onToggle={event=>setOpen(event.currentTarget.open)}>
    <summary>{label.title}</summary>
    {open?<><div className="agent-situations__intro"><p>{label.help}</p><div><Button small minimal icon="plus" disabled={busy||agent.status!=="published"} title={agent.status!=="published"?setupLabel.publication:undefined} onClick={()=>setSetup({scope,kind:"create"})}>{setupLabel.create}</Button><Button small minimal icon="refresh" loading={state.loading} onClick={()=>void state.refresh()}>{label.refresh}</Button></div></div>
      {state.error||actions.error?<Callout intent={Intent.DANGER}>{state.error||actions.error}</Callout>:null}
      <h4>{label.monitors}</h4>
      <div className="agent-situations__monitors">{!state.monitors.length&&!state.loading?<p>{label.emptyMonitors}</p>:state.monitors.map(monitor=><article className={`agent-situations__monitor${state.monitorId===monitor.monitorId?" agent-situations__monitor--selected":""}`} key={monitor.monitorId}>
        <div><Button small minimal active={state.monitorId===monitor.monitorId} onClick={()=>state.selectMonitor(monitor.monitorId,monitor.source.applicationId)}>{monitor.name}</Button><Tag minimal round>{monitor.status==="active"?label.working:goals.states[monitor.status]}</Tag></div>
        <p>{monitor.objective}</p><span className="agent-situations__coverage" data-coverage={monitor.coverage}>{label.coverageStates[monitor.coverage]}</span>
      </article>)}</div>
      {state.monitorCursor?<Button small disabled={state.loading} onClick={()=>void state.moreMonitors()}>{label.more}</Button>:null}
      {selected?<div className="agent-situations__controls"><div><strong>{selected.name}</strong><Tag minimal>{setupLabel[selected.status]}</Tag><Tag minimal>{selected.policy?.mode==="auto"?setupLabel.automatic:setupLabel.observationOnly}</Tag></div>
        <Button small minimal icon="predictive-analysis" disabled={busy||selected.status==="stopped"} onClick={()=>setSetup({scope,kind:"policy",monitor:structuredClone(selected)})}>{setupLabel.policy}</Button>
        {selected.status!=="stopped"?<><Button small minimal icon={selected.status==="active"?"pause":"play"} disabled={busy} onClick={()=>void command(selected,selected.status==="active"?"pause":"resume")}>{selected.status==="active"?setupLabel.pause:setupLabel.resume}</Button>
          <Button small minimal icon="key" disabled={busy} onClick={()=>void command(selected,"reauthorize")}>{setupLabel.reauthorize}</Button>
          <Button small minimal icon="stop" intent="danger" loading={actions.stopping} disabled={actions.stopping} onClick={()=>void command(selected,"stop")}>{setupLabel.stop}</Button></>:null}
      </div>:null}
      {selected&&state.wallSource?<div>
        <WallCoverage {...state.wallSource.inventory}/>
        {state.wallSource.reviewSource&&state.wallSource.inventory.reasons.includes('units_unresolved')?
          <AnchorButton small icon="share" target="_blank" rel="noopener" href={cadWallUnitReviewHref(state.wallSource.reviewSource)}
            text={cadWallUnitReviewCopy[i18n.locale]}/>:null}
      </div>:null}
      {state.monitorId?<><h4>{label.cases}</h4>{!state.cases.length&&!state.loading?<p>{label.emptyCases}</p>:state.cases.map(value=><article className="agent-situations__case" key={value.caseId}>
        {value.visible?<><div><strong>{value.cadWallReview?wallTitle:value.cadReview?cadLabel.title:value.subject?.objectId}</strong><span>{value.cadWallReview?`${wallOverlap} ${value.cadWallReview.overlapCount.toLocaleString(i18n.locale)}`:value.cadReview?`${cadLabel.failures} ${value.cadReview.failureCount.toLocaleString(i18n.locale)}`:value.subject?.objectTypeId}</span></div><Tag minimal round intent={value.status==="needs_human"?Intent.WARNING:Intent.NONE}>{label.states[value.status]}</Tag><Button small minimal rightIcon="arrow-right" onClick={()=>void state.selectCase(value.caseId)}>{label.selectCase}</Button></>:<><p>{label.restricted}</p><Button small minimal icon="stop" onClick={()=>void state.selectCase(value.caseId)}>{caseLabels.controls}</Button></>}
      </article>)}{state.caseCursor?<Button small disabled={state.loading} onClick={()=>void state.moreCases()}>{label.more}</Button>:null}</>:null}
      {state.detail?<SituationDetail value={state.detail}/>:null}
      {state.detail&&selected?<AgentSituationCaseControls key={`${scope}:${selected.monitorId}:${state.detail.caseId}`} agent={agent} monitor={selected} value={state.detail} identity={identity} onUpdated={state.acceptCase} onRefresh={()=>void state.refresh()}/>:null}
      {setup?.scope===scope&&setup.kind==="create"?<AgentMonitorSetupDialog key={scope} agent={agent} identity={identity} actions={actions} onCreated={monitor=>{state.acceptMonitor(monitor);state.selectMonitor(monitor.monitorId,monitor.source.applicationId);}} onClose={close}/>:null}
      {setup?.scope===scope&&setup.kind==="policy"?<AgentMonitorPolicyDialog key={`${scope}:${setup.monitor.monitorId}:${setup.monitor.revision}`} agent={agent} identity={identity} monitor={setup.monitor} latestRevision={state.monitors.find(value=>value.monitorId===setup.monitor.monitorId)?.revision} actions={actions} onUpdated={state.acceptMonitor} onRefresh={()=>void state.refresh()} onClose={close} onStop={state.monitors.find(value=>value.monitorId===setup.monitor.monitorId)?.status!=="stopped"?()=>void command(state.monitors.find(value=>value.monitorId===setup.monitor.monitorId)??setup.monitor,"stop",true):undefined}/>:null}
    </>:null}
  </details>;
}
