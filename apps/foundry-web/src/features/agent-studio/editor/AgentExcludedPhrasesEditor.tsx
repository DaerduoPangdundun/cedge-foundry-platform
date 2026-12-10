import { TextArea } from "@blueprintjs/core";
import type { PlatformAgentOutputContract } from "#shared/agents";
import { useI18n } from "../../../i18n/context";

export function AgentExcludedPhrasesEditor({ contract, onChange }: {
  contract: PlatformAgentOutputContract; onChange: (contract: PlatformAgentOutputContract) => void;
}) {
  const i18n = useI18n();
  const field = contract.fields.find(item => item.name === contract.answerField && item.type === "string");
  if (!field) return null;
  return <div className="agent-studio-editor__config-field">
    <label htmlFor="agent-excluded-phrases">{i18n.t("agentStudio.excludedPhrases")}</label>
    <TextArea id="agent-excluded-phrases" fill rows={4} value={(field.excludedPhrases ?? []).join("\n")}
      onChange={event => onChange({ ...contract, fields: contract.fields.map(item => item === field
        ? { ...item, excludedPhrases: event.currentTarget.value.split("\n") } : item) })} />
    <p>{i18n.t("agentStudio.excludedPhrasesHelp")}</p>
  </div>;
}
