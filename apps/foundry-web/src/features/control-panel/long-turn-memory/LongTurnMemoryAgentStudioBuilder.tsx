import { LongTurnMemoryAgentBuilderConfigPanel } from "./LongTurnMemoryAgentBuilderConfigPanel";
import { LongTurnMemoryAgentPreviewPanel } from "./LongTurnMemoryAgentPreviewPanel";
import { LongTurnMemoryAgentStudioRunConsole } from "./LongTurnMemoryAgentStudioRunConsole";
import type { LongTurnMemoryAgentStudioBuilderProps } from "./LongTurnMemoryAgentStudioBuilderTypes";

export function LongTurnMemoryAgentStudioBuilder(props: LongTurnMemoryAgentStudioBuilderProps) {
  return (
    <div className="aip-control-long-turn-agent-studio-builder">
      <LongTurnMemoryAgentBuilderConfigPanel {...props} />
      <LongTurnMemoryAgentStudioRunConsole
        agentAnswerCopied={props.agentAnswerCopied}
        agentAnswerUseful={props.agentAnswerUseful}
        agentQueryRun={props.agentQueryRun}
        agentQuerySourceCount={props.agentQuerySourceCount}
        agentQuerySources={props.agentQuerySources}
        agentTestPrompt={props.agentTestPrompt}
        agentTestRun={props.agentTestRun}
        agentTestRunning={props.agentTestRunning}
        agentTestRuns={props.agentTestRuns}
        copyAgentAnswer={props.copyAgentAnswer}
        draftAgentName={props.draftAgentName}
        publishedAgentSummary={props.publishedAgentSummary}
        recommendationSources={props.recommendationSources}
        runPublishedAgentTest={props.runPublishedAgentTest}
        setAgentAnswerUseful={props.setAgentAnswerUseful}
        setAgentStudioMode={props.setAgentStudioMode}
        setAgentTestPrompt={props.setAgentTestPrompt}
        setAgentTestRun={props.setAgentTestRun}
        setAgentTestRunning={props.setAgentTestRunning}
      />
      <LongTurnMemoryAgentPreviewPanel {...props} />
    </div>
  );
}
