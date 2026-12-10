import { Button, Icon } from "@blueprintjs/core";
import { useState } from "react";
import { useI18n } from "../../../i18n/context";
import type { AgentConversationSummary } from "../model/types";

function conversationUpdatedAtLabel(value: string, locale: string): string {
  const timestamp = Date.parse(value);
  if (!Number.isFinite(timestamp)) return "";
  return new Intl.DateTimeFormat(locale, {
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit"
  }).format(timestamp);
}

export function ConversationHistoryPanel({
  activeConversationId,
  conversations,
  disabled,
  onCollapsePanel,
  onCreateConversation,
  onDeleteConversation,
  onSelectConversation
}: {
  activeConversationId: string;
  conversations: AgentConversationSummary[];
  disabled: boolean;
  onCollapsePanel: () => void;
  onCreateConversation: () => void;
  onDeleteConversation: (conversationId: string) => boolean | void | Promise<boolean | void>;
  onSelectConversation: (conversationId: string) => void;
}) {
  const i18n = useI18n();
  const [deletingConversationId, setDeletingConversationId] = useState<string | null>(null);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  async function deleteConversation(conversationId: string): Promise<void> {
    if (disabled || deletingConversationId) return;
    setDeletingConversationId(conversationId);
    setDeleteError(null);
    try {
      const deleted = await onDeleteConversation(conversationId);
      if (deleted === false) setDeleteError(i18n.t("agentStudio.runStatus.failed"));
    } catch (error) {
      setDeleteError(error instanceof Error ? error.message : String(error));
    } finally {
      setDeletingConversationId((current) => (current === conversationId ? null : current));
    }
  }

  return (
    <section className="agent-studio-conversations" aria-label={i18n.t("agentStudio.conversations")}>
      <header className="agent-studio-conversations__header">
        <div>
          <h2>{i18n.t("agentStudio.conversations")}</h2>
          <small>{i18n.t("agentStudio.conversationsHelp")}</small>
        </div>
        <Button
          aria-label={i18n.t("agentStudio.collapseConfiguration")}
          icon="double-chevron-left"
          minimal
          onClick={onCollapsePanel}
          small
        />
      </header>
      <Button
        className="agent-studio-conversations__new"
        disabled={disabled || deletingConversationId !== null}
        fill
        icon="add"
        intent="primary"
        onClick={onCreateConversation}
        text={i18n.t("agentStudio.newConversation")}
      />
      <div className="agent-studio-conversations__list">
        {deleteError ? <p role="alert">{deleteError}</p> : null}
        {conversations.map((conversation) => {
          const active = conversation.conversationId === activeConversationId;
          const deleting = conversation.conversationId === deletingConversationId;
          const updatedAt = conversationUpdatedAtLabel(conversation.updatedAt, i18n.locale);
          return (
            <div
              className={`agent-studio-conversations__item${active ? " active" : ""}`}
              key={conversation.conversationId}
            >
              <button
                aria-current={active ? "page" : undefined}
                className="agent-studio-conversations__select"
                disabled={disabled || deletingConversationId !== null}
                onClick={() => onSelectConversation(conversation.conversationId)}
                type="button"
              >
                <Icon icon="chat" />
                <span className="agent-studio-conversations__label">
                  <span className="agent-studio-conversations__title">
                    {conversation.title || i18n.t("agentStudio.untitledConversation")}
                  </span>
                  <small className="agent-studio-conversations__meta">
                    <time dateTime={conversation.updatedAt}>{updatedAt}</time>
                    <span>· {i18n.number(conversation.turnCount)}</span>
                  </small>
                </span>
              </button>
              <Button
                aria-label={`${i18n.t("agentStudio.deleteConversation")}: ${conversation.title || i18n.t("agentStudio.untitledConversation")}`}
                className="agent-studio-conversations__delete"
                disabled={disabled || deletingConversationId !== null}
                icon="trash"
                loading={deleting}
                minimal
                onClick={() => void deleteConversation(conversation.conversationId)}
                small
              />
            </div>
          );
        })}
      </div>
    </section>
  );
}
