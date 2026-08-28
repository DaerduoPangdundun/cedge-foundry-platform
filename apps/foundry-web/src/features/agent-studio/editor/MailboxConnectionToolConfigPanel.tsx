import { HTMLSelect, Icon, NumericInput, Spinner, Tag } from "@blueprintjs/core";
import { useEffect, useMemo, useState } from "react";
import type { DataConnectionRegistryResponse } from "#shared/data-connection";
import type { PlatformProjectResourceRecord } from "../../../shared/types";
import { useI18n } from "../../../i18n/context";
import {
  loadDataConnectionProjectResources,
  loadDataConnectionRegistry
} from "../../data-connection/shared/services/dataConnectionClient";
import { ConnectorLogo } from "../../data-connection/source-creation/catalog/ConnectorLogo";
import type { QueryConnectionRecordsToolConfig } from "../model/types";
import { ToolConfigShell } from "./ToolConfigPanels";

type MailboxMirrorOption = {
  datasetResourceId: string;
  datasetResourceType: string;
  iconUrl?: string;
  label: string;
  provider: string;
  sourceId: string;
  sourceName: string;
  targetDatasetId: string;
  updatedAt: string;
};

type SemanticSourceType = NonNullable<DataConnectionRegistryResponse["sourceTypes"]>[number] & {
  semanticCapabilities?: string[];
};

function record(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};
}

function text(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

function mailboxMirrorOptions(
  registry: DataConnectionRegistryResponse,
  resources: PlatformProjectResourceRecord[]
): MailboxMirrorOption[] {
  const sourceTypes = (registry.sourceTypes ?? []) as SemanticSourceType[];
  const mailKinds = new Set(sourceTypes
    .filter((sourceType) => sourceType.semanticCapabilities?.includes("mail.read"))
    .map((sourceType) => sourceType.id));
  const mailSources = new Map(registry.sources
    .filter((source) => mailKinds.has(source.kind))
    .map((source) => [source.id, source]));
  return resources.flatMap((resource) => {
    const metadata = record(resource.metadata?.dataConnection);
    const sourceId = text(metadata.sourceId);
    const targetDatasetId = text(metadata.targetDatasetId);
    const source = mailSources.get(sourceId);
    if (!source || !targetDatasetId) return [];
    const sourceType = sourceTypes.find((candidate) => candidate.id === source.kind);
    return [{
      datasetResourceId: resource.resourceId,
      datasetResourceType: resource.resourceType,
      iconUrl: source.iconUrl ?? sourceType?.iconUrl,
      label: source.name,
      provider: sourceType?.vendor ?? source.system,
      sourceId,
      sourceName: source.name,
      targetDatasetId,
      updatedAt: resource.updatedAt
    }];
  }).sort((left, right) => left.label.localeCompare(right.label) || right.updatedAt.localeCompare(left.updatedAt));
}

export function MailboxConnectionToolConfigPanel({
  config,
  projectId,
  onBack,
  onChange,
  onDelete
}: {
  config: QueryConnectionRecordsToolConfig;
  projectId: string | null;
  onBack: () => void;
  onChange: (patch: Partial<QueryConnectionRecordsToolConfig>) => void;
  onDelete: () => void;
}) {
  const i18n = useI18n();
  const [registry, setRegistry] = useState<DataConnectionRegistryResponse | null>(null);
  const [resources, setResources] = useState<PlatformProjectResourceRecord[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const options = useMemo(() => registry ? mailboxMirrorOptions(registry, resources) : [], [registry, resources]);
  const selected = options.find((option) => option.datasetResourceId === config.datasetResourceId) ?? null;

  useEffect(() => {
    if (!projectId) return;
    const controller = new AbortController();
    setLoading(true);
    setError(null);
    Promise.all([
      loadDataConnectionRegistry(projectId, controller.signal),
      loadDataConnectionProjectResources(projectId, {
        resourceTypes: ["dataset"],
        signal: controller.signal
      })
    ]).then(([nextRegistry, nextResources]) => {
      if (controller.signal.aborted) return;
      setRegistry(nextRegistry);
      setResources(nextResources.items);
    }).catch((loadError) => {
      if (!controller.signal.aborted) setError(loadError instanceof Error ? loadError.message : String(loadError));
    }).finally(() => {
      if (!controller.signal.aborted) setLoading(false);
    });
    return () => controller.abort();
  }, [projectId]);

  useEffect(() => {
    if (config.datasetResourceId || options.length !== 1) return;
    const option = options[0];
    if (!option) return;
    onChange({
      datasetResourceId: option.datasetResourceId,
      datasetResourceType: option.datasetResourceType,
      sourceId: option.sourceId,
      sourceName: option.sourceName,
      targetDatasetId: option.targetDatasetId
    });
  }, [config.datasetResourceId, onChange, options]);

  function selectMailbox(resourceId: string): void {
    const option = options.find((candidate) => candidate.datasetResourceId === resourceId);
    onChange(option ? {
      datasetResourceId: option.datasetResourceId,
      datasetResourceType: option.datasetResourceType,
      sourceId: option.sourceId,
      sourceName: option.sourceName,
      targetDatasetId: option.targetDatasetId
    } : {
      datasetResourceId: "",
      sourceId: "",
      sourceName: "",
      targetDatasetId: ""
    });
  }

  return (
    <ToolConfigShell icon="inbox" title={i18n.t("agentStudio.mailboxTool.title")} onBack={onBack} onDelete={onDelete}>
      <div className="agent-studio-editor__mailbox-intro">
        <Icon icon="database" />
        <span>
          <strong>{i18n.t("agentStudio.mailboxTool.connectionFirst")}</strong>
          <small>{i18n.t("agentStudio.mailboxTool.connectionHelp")}</small>
        </span>
      </div>

      <label className="agent-studio-editor__config-field">
        <span>{i18n.t("agentStudio.mailboxTool.connection")}</span>
        <small>{i18n.t("agentStudio.mailboxTool.connectionDescription")}</small>
        {loading ? <span className="agent-studio-editor__mailbox-loading"><Spinner size={16} /> {i18n.t("agentStudio.mailboxTool.loading")}</span> : (
          <HTMLSelect
            fill
            value={config.datasetResourceId}
            onChange={(event) => selectMailbox(event.currentTarget.value)}
          >
            <option value="">{i18n.t("agentStudio.mailboxTool.chooseConnection")}</option>
            {options.map((option) => <option key={option.datasetResourceId} value={option.datasetResourceId}>{option.label} · {option.provider}</option>)}
          </HTMLSelect>
        )}
      </label>

      {selected ? (
        <div className="agent-studio-editor__mailbox-selected">
          <span className="agent-studio-editor__mailbox-logo"><ConnectorLogo icon="envelope" iconUrl={selected.iconUrl} /></span>
          <span><strong>{selected.label}</strong><small>{selected.provider}</small></span>
          <Tag minimal intent="success">{i18n.t("agentStudio.mailboxTool.governedMirror")}</Tag>
        </div>
      ) : null}
      {!loading && !options.length ? (
        <div className="agent-studio-editor__mailbox-empty">
          <Icon icon="warning-sign" />
          <span>{error ?? i18n.t("agentStudio.mailboxTool.noConnections")}</span>
        </div>
      ) : null}

      <label className="agent-studio-editor__config-field">
        <span>{i18n.t("agentStudio.mailboxTool.maximumMessages")}</span>
        <small>{i18n.t("agentStudio.mailboxTool.maximumMessagesHelp")}</small>
        <NumericInput fill min={1} max={50} value={config.maxRows} onValueChange={(value) => onChange({ maxRows: value })} />
      </label>
      <label className="agent-studio-editor__config-field">
        <span>{i18n.t("agentStudio.mailboxTool.freshness")}</span>
        <small>{i18n.t("agentStudio.mailboxTool.freshnessHelp")}</small>
        <HTMLSelect fill value={String(config.freshnessSeconds)} onChange={(event) => onChange({ freshnessSeconds: Number(event.currentTarget.value) })}>
          <option value="60">{i18n.t("agentStudio.mailboxTool.oneMinute")}</option>
          <option value="300">{i18n.t("agentStudio.mailboxTool.fiveMinutes")}</option>
          <option value="900">{i18n.t("agentStudio.mailboxTool.fifteenMinutes")}</option>
          <option value="3600">{i18n.t("agentStudio.mailboxTool.oneHour")}</option>
        </HTMLSelect>
      </label>
    </ToolConfigShell>
  );
}
