import {FormGroup,NumericInput} from "@blueprintjs/core";
import {useI18n} from "../../../i18n/context";
import type {GoalTeamBudgetDraft} from "../model/goalTeamSetup";
import {goalSetupCopy} from "./agentGoalSetupCopy";

export function AgentGoalBudgetFields({value,onChange,disabled,maxCalls=1000,maxWorkers=8,maxTokens=10000000,maxMinutes=1440}:{value:GoalTeamBudgetDraft;onChange:(patch:Partial<GoalTeamBudgetDraft>)=>void;disabled:boolean;maxCalls?:number;maxWorkers?:number;maxTokens?:number;maxMinutes?:number}){
  const label=goalSetupCopy[useI18n().locale];
  return <div className="agent-monitor-setup__grid">
    <FormGroup label={label.calls}><NumericInput fill aria-label={label.calls} min={3} max={maxCalls} value={value.calls} disabled={disabled} onValueChange={(_number,text)=>onChange({calls:text})}/></FormGroup>
    <FormGroup label={label.tokens}><NumericInput fill aria-label={label.tokens} min={3000} max={maxTokens} stepSize={1000} majorStepSize={10000} minorStepSize={100} value={value.tokens} disabled={disabled} onValueChange={(_number,text)=>onChange({tokens:text})}/></FormGroup>
    <FormGroup label={label.workers}><NumericInput fill aria-label={label.workers} min={1} max={maxWorkers} value={value.workers} disabled={disabled} onValueChange={(_number,text)=>onChange({workers:text})}/></FormGroup>
    <FormGroup label={label.minutes}><NumericInput fill aria-label={label.minutes} min={1/60} max={maxMinutes} value={value.minutes} disabled={disabled} onValueChange={(_number,text)=>onChange({minutes:text})}/></FormGroup>
  </div>;
}
