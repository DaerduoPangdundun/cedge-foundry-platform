import { Button, Icon, InputGroup } from "@blueprintjs/core";
import { useState } from "react";
import type { PlatformAgentConversationSettings } from "#shared/agents";
import { useI18n } from "../../../i18n/context";

export function AgentConversationStartersSection({
  conversation,
  onChange
}: {
  conversation?: PlatformAgentConversationSettings;
  onChange: (conversation: PlatformAgentConversationSettings) => void;
}) {
  const i18n = useI18n();
  const [draftPrompt, setDraftPrompt] = useState("");
  const suggestedPrompts = conversation?.suggestedPrompts ?? [];

  function addSuggestedPrompt(): void {
    const prompt = draftPrompt.trim();
    if (!prompt || suggestedPrompts.includes(prompt)) return;
    onChange({
      ...conversation,
      suggestedPrompts: [...suggestedPrompts, prompt]
    });
    setDraftPrompt("");
  }

  function updateSuggestedPrompt(index: number, value: string): void {
    onChange({
      ...conversation,
      suggestedPrompts: suggestedPrompts.map((prompt, promptIndex) => (
        promptIndex === index ? value : prompt
      ))
    });
  }

  function removeSuggestedPrompt(index: number): void {
    onChange({
      ...conversation,
      suggestedPrompts: suggestedPrompts.filter((_, promptIndex) => promptIndex !== index)
    });
  }

  return (
    <section className="agent-studio-editor__config-section compact">
      <header>
        <strong>{i18n.t("agentStudio.conversationExperience")}</strong>
        <span><Icon icon="chat" size={12} /></span>
        <Icon icon="chevron-up" />
      </header>
      <p>{i18n.t("agentStudio.conversationExperienceDescription")}</p>

      <label className="agent-studio-editor__config-field">
        <span>{i18n.t("agentStudio.inputPlaceholderLabel")}</span>
        <InputGroup
          aria-label={i18n.t("agentStudio.inputPlaceholderLabel")}
          fill
          placeholder={i18n.t("agentStudio.commandPlaceholder")}
          value={conversation?.inputPlaceholder ?? ""}
          onChange={(event) => onChange({
            ...conversation,
            inputPlaceholder: event.currentTarget.value
          })}
        />
      </label>

      <div className="agent-studio-editor__conversation-starters">
        <strong>{i18n.t("agentStudio.suggestedPrompts")}</strong>
        <p>{i18n.t("agentStudio.suggestedPromptsDescription")}</p>
        {suggestedPrompts.map((prompt, index) => (
          <div className="agent-studio-editor__conversation-starter-row" key={index}>
            <InputGroup
              aria-label={i18n.t("agentStudio.suggestedPromptLabel", { index: index + 1 })}
              fill
              value={prompt}
              onChange={(event) => updateSuggestedPrompt(index, event.currentTarget.value)}
            />
            <Button
              aria-label={i18n.t("agentStudio.removeSuggestedPrompt", { index: index + 1 })}
              icon="trash"
              minimal
              small
              onClick={() => removeSuggestedPrompt(index)}
            />
          </div>
        ))}
        <div className="agent-studio-editor__conversation-starter-row">
          <InputGroup
            aria-label={i18n.t("agentStudio.newSuggestedPrompt")}
            fill
            placeholder={i18n.t("agentStudio.suggestedPromptPlaceholder")}
            value={draftPrompt}
            onChange={(event) => setDraftPrompt(event.currentTarget.value)}
            onKeyDown={(event) => {
              if (event.key !== "Enter" || event.nativeEvent.isComposing) return;
              event.preventDefault();
              addSuggestedPrompt();
            }}
          />
          <Button
            aria-label={i18n.t("agentStudio.addSuggestedPrompt")}
            disabled={!draftPrompt.trim()}
            icon="plus"
            minimal
            small
            onClick={addSuggestedPrompt}
          />
        </div>
      </div>
    </section>
  );
}
