import { Button, Icon, InputGroup, Switch } from "@blueprintjs/core";
import type {
  PlatformAgentDraftRecord,
  PlatformAgentPublishedFunctionSummary,
  PlatformAgentPublishSettings
} from "#shared/agents";
import { useI18n } from "../../../i18n/context";

export type AgentPublishSuccessState = {
  agentName: string;
  version: number;
  publishedAt?: string;
  publishedFunction?: PlatformAgentPublishedFunctionSummary;
  knowledgeSources?: PlatformAgentPublishSettings["knowledgeSources"];
  liteUrl?: string;
};

function boundKnowledgeSources(settings: Pick<PlatformAgentPublishSettings, "knowledgeSources">): NonNullable<PlatformAgentPublishSettings["knowledgeSources"]> {
  return settings.knowledgeSources ?? [];
}

function knowledgeSourceTypeLabel(sourceType: NonNullable<PlatformAgentPublishSettings["knowledgeSources"]>[number]["sourceType"], i18n: ReturnType<typeof useI18n>): string {
  return sourceType === "dataset"
    ? i18n.t("agentStudio.knowledgeSourceType.dataset")
    : i18n.t("agentStudio.knowledgeSourceType.notepad");
}

function agentFunctionApiNameFromName(name: string, fallback = "agentFunction"): string {
  const words = name
    .normalize("NFKD")
    .replace(/[^a-zA-Z0-9]+/g, " ")
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  const value = words.map((word, index) => {
    const lower = word.toLowerCase();
    return index === 0 ? lower : `${lower.charAt(0).toUpperCase()}${lower.slice(1)}`;
  }).join("");
  return /^[A-Za-z_][A-Za-z0-9_]*$/.test(value) ? value : fallback;
}

function shareableAgentLiteUrl(liteUrl: string): string {
  if (typeof window === "undefined") return liteUrl;
  return new URL(liteUrl, window.location.origin).href;
}

function publishSettingsWithFunctionDefaults(
  settings: PlatformAgentPublishSettings,
  activeAgent: PlatformAgentDraftRecord | null,
  agentName: string,
  agentDescription: string
): PlatformAgentPublishSettings {
  const fallbackApiName = activeAgent?.agentId
    ? `agentFunction${activeAgent.agentId.replace(/[^A-Za-z0-9]/g, "").slice(0, 8) || "Draft"}`
    : "agentFunction";
  return {
    ...settings,
    function: {
      ...settings.function,
      enabled: true,
      ontologyId: settings.function.ontologyId || activeAgent?.projectId || "",
      functionName: settings.function.functionName || `${agentName} Function`,
      apiName: settings.function.apiName || agentFunctionApiNameFromName(agentName, fallbackApiName),
      description: settings.function.description || agentDescription
    }
  };
}

export function AgentPublishSettingsDialog({
  activeAgent,
  agentDescription,
  agentName,
  savingAgent,
  settings,
  onChange,
  onClose,
  onPublish,
  onSave
}: {
  activeAgent: PlatformAgentDraftRecord | null;
  agentDescription: string;
  agentName: string;
  savingAgent: boolean;
  settings: PlatformAgentPublishSettings;
  onChange: (settings: PlatformAgentPublishSettings) => void;
  onClose: () => void;
  onPublish: () => void;
  onSave: () => void;
}) {
  const i18n = useI18n();
  const functionSettings = settings.function;
  const functionEnabled = Boolean(functionSettings.enabled);
  const knowledgeSources = boundKnowledgeSources(settings);

  function updateFunctionSettings(patch: Partial<PlatformAgentPublishSettings["function"]>): void {
    onChange({
      ...settings,
      function: {
        ...functionSettings,
        ...patch
      }
    });
  }

  function setFunctionEnabled(enabled: boolean): void {
    if (!enabled) {
      updateFunctionSettings({ enabled: false });
      return;
    }
    onChange(publishSettingsWithFunctionDefaults(settings, activeAgent, agentName, agentDescription));
  }

  return (
    <div className="agent-studio-editor__publish-modal" role="presentation">
      <section aria-label={i18n.t("agentStudio.publishSettings")} className="agent-studio-editor__publish-dialog" role="dialog">
        <header>
          <span><Icon icon="cog" />{i18n.t("agentStudio.publishSettings")}</span>
          <Button aria-label={i18n.t("common.close")} icon="cross" minimal small onClick={onClose} />
        </header>
        <div className="agent-studio-editor__publish-dialog-body">
          <div className="agent-studio-editor__publish-status">
            <Icon icon="upload" />
            <span>
              <strong>{i18n.t("agentStudio.publishAgentTitle")}</strong>
              <small>{agentName}</small>
            </span>
          </div>
          {knowledgeSources.length ? (
            <div className="agent-studio-editor__publish-knowledge-summary">
              <Icon icon="document" />
              <strong>{i18n.t("agentStudio.publishKnowledgeSources")}</strong>
              <span>{i18n.t("agentStudio.publishKnowledgeSourcesSummary", { count: knowledgeSources.length })}</span>
              {knowledgeSources.map((source) => (
                <code key={source.sourceId}>
                  <small>{knowledgeSourceTypeLabel(source.sourceType, i18n)}</small>
                  {" "}
                  {source.title}
                </code>
              ))}
            </div>
          ) : null}
          <Switch
            checked={functionEnabled}
            label={i18n.t("agentStudio.publishFunctionToggle")}
            onChange={(event) => setFunctionEnabled(event.currentTarget.checked)}
          />
          {functionEnabled ? (
            <div className="agent-studio-editor__publish-form">
              <label>
                <span>{i18n.t("agentStudio.publishOntology")}</span>
                <InputGroup
                  value={functionSettings.ontologyId ?? ""}
                  onChange={(event) => updateFunctionSettings({ ontologyId: event.currentTarget.value })}
                />
              </label>
              <label>
                <span>{i18n.t("agentStudio.publishFunctionName")}</span>
                <InputGroup
                  value={functionSettings.functionName ?? ""}
                  onChange={(event) => updateFunctionSettings({ functionName: event.currentTarget.value })}
                />
              </label>
              <label>
                <span>{i18n.t("agentStudio.publishApiName")}</span>
                <InputGroup
                  value={functionSettings.apiName ?? ""}
                  onChange={(event) => updateFunctionSettings({ apiName: event.currentTarget.value })}
                />
              </label>
              <label className="agent-studio-editor__publish-description">
                <span>{i18n.t("agentStudio.publishFunctionDescription")}</span>
                <textarea
                  rows={3}
                  value={functionSettings.description ?? ""}
                  onChange={(event) => updateFunctionSettings({ description: event.currentTarget.value })}
                />
              </label>
            </div>
          ) : (
            <p className="agent-studio-editor__publish-note">{i18n.t("agentStudio.publishAgentOnlyNote")}</p>
          )}
        </div>
        <footer>
          <Button onClick={onSave}>{i18n.t("agentStudio.savePublishSettings")}</Button>
          <Button intent="primary" loading={savingAgent} onClick={onPublish}>
            {functionEnabled ? i18n.t("agentStudio.publishAgentAndFunction") : i18n.t("agentStudio.publishAgentOnly")}
          </Button>
        </footer>
      </section>
    </div>
  );
}

export function AgentPublishSuccessDialog({
  state,
  onClose,
  onCreateAction,
  onOpenOntologyResources
}: {
  state: AgentPublishSuccessState;
  onClose: () => void;
  onCreateAction?: () => void;
  onOpenOntologyResources?: () => void;
}) {
  const i18n = useI18n();
  const publishedFunction = state.publishedFunction;
  const knowledgeSources = boundKnowledgeSources(state);
  return (
    <div className="agent-studio-editor__publish-modal" role="presentation">
      <section aria-label={i18n.t("agentStudio.publishSuccessTitle")} className="agent-studio-editor__publish-dialog success" role="dialog">
        <header>
          <span><Icon icon="tick-circle" />{i18n.t("agentStudio.publishSuccessTitle")}</span>
          <Button aria-label={i18n.t("common.close")} icon="cross" minimal small onClick={onClose} />
        </header>
        <div className="agent-studio-editor__publish-dialog-body">
          <div className="agent-studio-editor__publish-status success">
            <Icon icon="tick" />
            <span>
              <strong>{state.agentName}</strong>
              <small>{i18n.t("agentStudio.publishSuccessVersion", {
                version: state.version,
                date: formatPublishDate(state.publishedAt, i18n)
              })}</small>
            </span>
          </div>
          {publishedFunction ? (
            <dl className="agent-studio-editor__publish-function-summary">
              <div>
                <dt>{i18n.t("agentStudio.publishFunctionName")}</dt>
                <dd>{publishedFunction.functionName}</dd>
              </div>
              <div>
                <dt>{i18n.t("agentStudio.publishApiName")}</dt>
                <dd>{publishedFunction.apiName}</dd>
              </div>
              <div>
                <dt>{i18n.t("agentStudio.publishOntology")}</dt>
                <dd>{publishedFunction.ontologyId}</dd>
              </div>
              <div>
                <dt>{i18n.t("agentStudio.publishFunctionVersion")}</dt>
                <dd>{publishedFunction.version}</dd>
              </div>
            </dl>
          ) : (
            <p className="agent-studio-editor__publish-note">{i18n.t("agentStudio.publishSuccessAgentOnly")}</p>
          )}
          {knowledgeSources.length ? (
            <div className="agent-studio-editor__publish-knowledge-summary success">
              <Icon icon="document" />
              <strong>{i18n.t("agentStudio.publishSuccessKnowledgeSources")}</strong>
              <span>{i18n.t("agentStudio.publishKnowledgeSourcesSummary", { count: knowledgeSources.length })}</span>
              {knowledgeSources.map((source) => (
                <code key={source.sourceId}>
                  <small>{knowledgeSourceTypeLabel(source.sourceType, i18n)}</small>
                  {" "}
                  {source.title}
                </code>
              ))}
            </div>
          ) : null}
        </div>
        <footer>
          {state.liteUrl ? (
            <Button
              icon="open-application"
              onClick={() => window.open(state.liteUrl, "_blank", "noopener,noreferrer")}
            >
              {i18n.t("agentStudio.publishSuccessOpenLite")}
            </Button>
          ) : null}
          {state.liteUrl ? (
            <Button
              icon="clipboard"
              onClick={() => { void navigator.clipboard?.writeText(shareableAgentLiteUrl(state.liteUrl ?? "")); }}
            >
              {i18n.t("agentStudio.publishSuccessCopyLite")}
            </Button>
          ) : null}
          {publishedFunction && onOpenOntologyResources ? (
            <Button icon="database" onClick={onOpenOntologyResources}>
              {i18n.t("agentStudio.publishSuccessOpenOntology")}
            </Button>
          ) : null}
          {publishedFunction && onCreateAction ? (
            <Button
              className="agent-studio-editor__publish-create-action"
              icon="endorsed"
              onClick={onCreateAction}
            >
              {i18n.t("agentStudio.publishSuccessCreateAction")}
            </Button>
          ) : null}
          <Button intent="primary" onClick={onClose}>{i18n.t("agentStudio.publishSuccessDone")}</Button>
        </footer>
      </section>
    </div>
  );
}

function formatPublishDate(value: string | undefined, i18n: ReturnType<typeof useI18n>): string {
  if (!value) return "";
  const timestamp = Date.parse(value);
  if (!Number.isFinite(timestamp)) return value;
  return i18n.dateTime(timestamp);
}
