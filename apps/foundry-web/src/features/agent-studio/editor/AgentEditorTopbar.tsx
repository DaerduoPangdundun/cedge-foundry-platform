import { Button, Icon, Tag } from "@blueprintjs/core";
import { useMemo, useRef } from "react";
import type { PlatformAgentDraftRecord } from "#shared/agents";
import {
  useProductContextActions,
  useProductContextCrumb,
  useProductContextMenu
} from "../../../components/layout/ProductContextActions";
import { useI18n } from "../../../i18n/context";
import { studioCopy } from "../model/copy";
import type { AgentAutosaveState } from "../model/types";

type AgentEditorTopbarHandlers = {
  onAgentNameChange: (name: string) => void;
  onBackHome: () => void;
  onOpenPublishSettings: () => void;
  onPublishActiveAgent: () => void;
  onRunAgentTest: () => void;
  onSaveActiveAgent: () => void;
};

export function AgentEditorTopbar({
  activeAgent,
  agentName,
  autosaveError,
  autosaveState,
  savingAgent,
  testingAgent,
  onAgentNameChange,
  onBackHome,
  onOpenPublishSettings,
  onPublishActiveAgent,
  onRunAgentTest,
  onSaveActiveAgent
}: {
  activeAgent: PlatformAgentDraftRecord | null;
  agentName: string;
  autosaveError: string | null;
  autosaveState: AgentAutosaveState;
  savingAgent: boolean;
  testingAgent: boolean;
  onAgentNameChange: (name: string) => void;
  onBackHome: () => void;
  onOpenPublishSettings: () => void;
  onPublishActiveAgent: () => void;
  onRunAgentTest: () => void;
  onSaveActiveAgent: () => void;
}) {
  const i18n = useI18n();
  const copy = studioCopy(i18n);
  const handlersRef = useRef<AgentEditorTopbarHandlers>({
    onAgentNameChange,
    onBackHome,
    onOpenPublishSettings,
    onPublishActiveAgent,
    onRunAgentTest,
    onSaveActiveAgent
  });
  handlersRef.current = {
    onAgentNameChange,
    onBackHome,
    onOpenPublishSettings,
    onPublishActiveAgent,
    onRunAgentTest,
    onSaveActiveAgent
  };
  const autosaveLabel = autosaveState === "pending"
    ? i18n.t("agentStudio.autosavePending")
    : autosaveState === "saving"
      ? i18n.t("agentStudio.autosaveSaving")
      : autosaveState === "saved"
        ? i18n.t("agentStudio.autosaveSaved")
        : autosaveState === "error"
          ? i18n.t("agentStudio.autosaveFailed")
          : "";
  const autosaveIntent: "none" | "success" | "danger" = autosaveState === "error"
    ? "danger"
    : autosaveState === "saved"
      ? "success"
      : "none";

  const crumb = useMemo(() => (
    <div className="agent-studio-editor__titlebar">
          <button className="agent-studio-editor__crumb" type="button" onClick={() => handlersRef.current.onBackHome()}>
            <Icon icon="box" />
            <span>{activeAgent?.locationPath ?? "/Foundry Platform/Agents"}</span>
          </button>
          <Icon icon="chevron-right" size={12} />
          <input
            aria-label={i18n.t("agentStudio.nameLabel")}
            className="agent-studio-editor__title-input"
        onChange={(event) => handlersRef.current.onAgentNameChange(event.currentTarget.value)}
            title={i18n.t("agentStudio.nameLabel")}
            value={agentName}
          />
          <Button minimal small icon="star-empty" aria-label={i18n.t("agentStudio.favorite")} />
        </div>
  ), [activeAgent?.locationPath, agentName, i18n]);

  const menu = useMemo(() => (
    <div className="agent-studio-editor__menubar">
          <button type="button">{i18n.t("agentStudio.menuFile")} <Icon icon="caret-down" size={10} /></button>
          <button type="button">{copy.helpLabel} <Icon icon="caret-down" size={10} /></button>
          <span><Icon icon="group-objects" size={13} /> 1</span>
          <span>v{activeAgent?.version ?? 0}</span>
          {activeAgent ? <Tag minimal>{activeAgent.status}</Tag> : null}
      <Tag minimal>{i18n.t("agentStudio.notionalStrip")}</Tag>
        </div>
  ), [activeAgent?.status, activeAgent?.version, copy.helpLabel, i18n]);

  const actions = useMemo(() => (
    <div className="agent-studio-editor__actions">
        {autosaveState !== "idle" ? (
          <Tag minimal intent={autosaveIntent} title={autosaveError ?? undefined}>{autosaveLabel}</Tag>
        ) : null}
        <Button minimal small icon="undo" aria-label={i18n.t("agentStudio.undo")} />
        <Button minimal small icon="redo" aria-label={i18n.t("agentStudio.redo")} />
        <Button small text={copy.view} rightIcon="play" loading={testingAgent} onClick={() => handlersRef.current.onRunAgentTest()} />
        <Button
          small
          icon="floppy-disk"
          text={savingAgent ? i18n.t("agentStudio.saving") : copy.saveDraft}
          loading={savingAgent}
          onClick={() => handlersRef.current.onSaveActiveAgent()}
        />
        <div className="agent-studio-editor__publish-actions">
          <Button
            small
            intent="primary"
            icon="tick-circle"
            text={copy.publish}
            loading={savingAgent}
            onClick={() => handlersRef.current.onPublishActiveAgent()}
          />
          <Button
            className="agent-studio-editor__publish-settings-button"
            small
            intent="primary"
            icon="cog"
            aria-label={i18n.t("agentStudio.publishSettings")}
            title={i18n.t("agentStudio.publishSettings")}
            onClick={() => handlersRef.current.onOpenPublishSettings()}
          />
        </div>
        <Button minimal small icon="people" text={i18n.t("agentStudio.share")} />
        <Button minimal small icon="menu" aria-label={i18n.t("agentStudio.moreActions")} />
      </div>
  ), [autosaveError, autosaveIntent, autosaveLabel, autosaveState, copy.publish, copy.saveDraft, copy.view, i18n, savingAgent, testingAgent]);

  useProductContextCrumb(crumb);
  useProductContextMenu(menu);
  useProductContextActions(actions);

  return null;
}
