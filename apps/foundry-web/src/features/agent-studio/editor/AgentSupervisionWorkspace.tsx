import {useEffect,useState} from "react";
import {Button,Icon,Tab,Tabs,Tag} from "@blueprintjs/core";
import type {PlatformAgentDraftRecord} from "#shared/agents";
import type {AgentSupervisionController} from "../hooks/useAgentSupervision";
import {useI18n} from "../../../i18n/context";
import {AgentGoalPanel} from "./AgentGoalPanel";
import {AgentSituationPanel} from "./AgentSituationPanel";
import {AgentGoalSetupDialog} from "./AgentGoalSetupDialog";
import {goalCopy} from "./agentGoalCopy";
import {workspaceCopy} from "./agentWorkspaceCopy";
import {situationCopy} from "./agentSituationCopy";
import {goalSetupCopy} from "./agentGoalSetupCopy";
import "./AgentSupervisionWorkspace.css";

export function AgentSupervisionWorkspace({agent,controller,enabled,identity}:{agent:PlatformAgentDraftRecord|null;controller:AgentSupervisionController;enabled:boolean;identity:string}){
  const i18n=useI18n(),goals=goalCopy[i18n.locale],labels=workspaceCopy[i18n.locale],situations=situationCopy[i18n.locale],setup=goalSetupCopy[i18n.locale];
  const scope=JSON.stringify([identity,agent?.agentId,agent?.projectId,agent?.resourceId]);
  const [selection,setSelection]=useState<{scope:string;tab:string|number}>({scope,tab:"goal"}),goal=controller.view?.goal;
  const [setupScope,setSetupScope]=useState<string|null>(null);
  useEffect(()=>setSetupScope(null),[scope]);
  const tab=enabled&&selection.scope===scope?selection.tab:"goal";
  const canStop=goal&&!["completed","stopped"].includes(goal.status);
  return <section className="agent-supervision-workspace">
    <div className="agent-supervision-workspace__bar">
      <span className="agent-supervision-workspace__brand"><Icon icon="flow-branch" size={15}/>{labels.title}</span>
      <div>{goal?<Tag minimal round>{goals.states[goal.status]}</Tag>:null}
        {enabled&&(!goal||["completed","stopped"].includes(goal.status))?<Button small minimal icon="plus" disabled={controller.loading||controller.busy||controller.stopping||agent?.status!=="published"} title={agent?.status!=="published"?setup.publication:undefined} onClick={()=>setSetupScope(scope)}>{setup.newGoal}</Button>:null}
        {tab!=="goal"&&canStop?<Button small minimal intent="danger" icon="stop" loading={controller.stopping} disabled={controller.stopping} onClick={()=>void controller.command("stop")}>{goals.stop}</Button>:null}
      </div>
    </div>
    <Tabs id="agent-supervision-workspace" selectedTabId={tab} onChange={value=>setSelection({scope,tab:value})} renderActiveTabPanelOnly>
      <Tab id="goal" title={labels.goal} panel={<AgentGoalPanel controller={controller} showStatus={false}/>}/>
      {enabled?<Tab id="situations" title={situations.title} panel={<AgentSituationPanel agent={agent} enabled={enabled} identity={identity} initiallyOpen/>}/>:null}
    </Tabs>
    {setupScope===scope&&enabled&&agent?<AgentGoalSetupDialog key={scope} agent={agent} controller={controller} identity={identity} onClose={()=>setSetupScope(old=>old===scope?null:old)}/>:null}
  </section>;
}
