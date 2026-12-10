import { HTMLSelect, Icon } from "@blueprintjs/core";
import { AgentExcludedPhrasesEditor } from "./AgentExcludedPhrasesEditor";
import type { PlatformAgentExecutionMode, PlatformAgentGovernanceSettings, PlatformAgentOutputContract } from "#shared/agents";
import { useI18n } from "../../../i18n/context";
import { studioCopy } from "../model/copy";

export function AgentGuardrailsSection({
  agentGovernance,
  executionMode,
  outputContract,
  onAgentGovernanceChange,
  onExecutionModeChange,
  onOutputContractChange
}: {
  agentGovernance: PlatformAgentGovernanceSettings;
  executionMode: PlatformAgentExecutionMode;
  outputContract: PlatformAgentOutputContract | null;
  onAgentGovernanceChange: (patch: Partial<PlatformAgentGovernanceSettings>) => void;
  onExecutionModeChange: (mode: PlatformAgentExecutionMode) => void;
  onOutputContractChange: (contract: PlatformAgentOutputContract | null) => void;
}) {
  const i18n = useI18n();
  const copy = studioCopy(i18n);

  return (
    <section className="agent-studio-editor__config-section compact">
      <header>
        <strong>{copy.guardrails}</strong>
        <span><Icon icon="info-sign" size={12} /></span>
        <Icon icon="chevron-up" />
      </header>
      <div className="agent-studio-editor__config-field agent-studio-editor__execution-mode">
        <label htmlFor="agent-execution-mode">
          <Icon icon="flow-review" size={13} />
          <strong>{i18n.t("agentStudio.executionMode")}</strong>
        </label>
        <HTMLSelect
          aria-label={i18n.t("agentStudio.executionMode")}
          fill
          id="agent-execution-mode"
          value={executionMode}
          onChange={(event) => onExecutionModeChange(event.currentTarget.value as PlatformAgentExecutionMode)}
        >
          <option value="tool_loop">{i18n.t("agentStudio.executionMode.toolLoop")}</option>
          <option value="evidence_first">{i18n.t("agentStudio.executionMode.evidenceFirst")}</option>
        </HTMLSelect>
        <p>{executionMode === "evidence_first"
          ? i18n.t("agentStudio.executionMode.evidenceFirstDescription")
          : i18n.t("agentStudio.executionMode.toolLoopDescription")}</p>
      </div>
      <div className="agent-studio-editor__toggle-row">
        <strong>{i18n.t("agentStudio.structuredOutput")}</strong>
        <label>
          <input
            checked={Boolean(outputContract)}
            onChange={(event) => onOutputContractChange(event.currentTarget.checked ? defaultStructuredOutputContract() : null)}
            type="checkbox"
          />
          <span />
        </label>
      </div>
      <p>{outputContract
        ? i18n.t("agentStudio.structuredOutputEnabledDescription", { count: outputContract.fields.length })
        : i18n.t("agentStudio.structuredOutputDisabledDescription")}</p>
      {outputContract && !outputContract.evidenceProfile && <AgentExcludedPhrasesEditor contract={outputContract} onChange={onOutputContractChange} />}
      <div className="agent-studio-editor__toggle-row">
        <strong>{copy.citations}</strong>
        <label>
          <input
            checked={agentGovernance.citationsRequired}
            onChange={(event) => onAgentGovernanceChange({ citationsRequired: event.currentTarget.checked })}
            type="checkbox"
          />
          <span />
        </label>
      </div>
      <div className="agent-studio-editor__toggle-row">
        <strong>{copy.approval}</strong>
        <label>
          <input
            checked={agentGovernance.approvalRequiredForWrites}
            onChange={(event) => onAgentGovernanceChange({ approvalRequiredForWrites: event.currentTarget.checked })}
            type="checkbox"
          />
          <span />
        </label>
      </div>
      <div className="agent-studio-editor__toggle-row">
        <strong>{copy.feedback}</strong>
        <label>
          <input
            checked={agentGovernance.feedbackEnabled}
            onChange={(event) => onAgentGovernanceChange({ feedbackEnabled: event.currentTarget.checked })}
            type="checkbox"
          />
          <span />
        </label>
      </div>
      <p>{i18n.t("agentStudio.citationsDescription")}</p>
    </section>
  );
}

function defaultStructuredOutputContract(): PlatformAgentOutputContract {
  return {
    mode: "structured",
    answerField: "answer",
    displayFields: ["reviewStatus"],
    maxRepairAttempts: 1,
    failureMode: "incomplete",
    fields: [
      { name: "answer", type: "string", required: true, description: "Concise user-visible answer." },
      { name: "reviewStatus", type: "string", required: true, enum: ["review_required", "approved", "not_applicable"] }
    ]
  };
}
