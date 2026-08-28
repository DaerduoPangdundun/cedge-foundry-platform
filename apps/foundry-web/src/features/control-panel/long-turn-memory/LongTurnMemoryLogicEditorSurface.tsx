import { LongTurnMemoryLogicDiagnosticsSection } from "./LongTurnMemoryLogicDiagnosticsSection";
import { LongTurnMemoryLogicEditorBar } from "./LongTurnMemoryLogicEditorBar";
import { LongTurnMemoryLogicEditorBody } from "./LongTurnMemoryLogicEditorBody";
import type { LongTurnMemoryLogicEditorSurfaceProps } from "./LongTurnMemoryLogicEditorTypes";

export function LongTurnMemoryLogicEditorSurface(props: LongTurnMemoryLogicEditorSurfaceProps) {
  const {
    activeLogicInput,
    latestLogicPreviewRun,
    logicDiagnosticsPanel,
    logicInputProblems,
    logicOutputBlock,
    logicPreviewIssueCount,
    logicPreviewJsonOutput,
    logicPreviewOutput,
    logicPreviewOutputValue,
    setActiveLogicInput,
    setLogicDiagnosticsPanel
  } = props;

  return (
    <section className="aip-control-long-turn-logic-editor">
      <LongTurnMemoryLogicEditorBar
        logicFileName={props.logicFileName}
        logicPreviewIssueCount={logicPreviewIssueCount}
        publishLogicFunction={props.publishLogicFunction}
        setLogicSideTool={props.setLogicSideTool}
      />
      <LongTurnMemoryLogicEditorBody {...props} />
      <LongTurnMemoryLogicDiagnosticsSection
        activeLogicInput={activeLogicInput}
        latestLogicPreviewRun={latestLogicPreviewRun}
        logicDiagnosticsPanel={logicDiagnosticsPanel}
        logicInputProblems={logicInputProblems}
        logicOutputBlock={logicOutputBlock}
        logicPreviewIssueCount={logicPreviewIssueCount}
        logicPreviewJsonOutput={logicPreviewJsonOutput}
        logicPreviewOutput={logicPreviewOutput}
        logicPreviewOutputValue={logicPreviewOutputValue}
        setActiveLogicInput={setActiveLogicInput}
        setLogicDiagnosticsPanel={setLogicDiagnosticsPanel}
      />
    </section>
  );
}
