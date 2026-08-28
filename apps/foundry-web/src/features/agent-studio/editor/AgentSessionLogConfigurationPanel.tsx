import {
  Button,
  Callout,
  FormGroup,
  HTMLSelect,
  InputGroup,
  Spinner,
  Switch,
  Tag
} from "@blueprintjs/core";
import { useEffect, useState } from "react";
import type {
  PlatformAgentSessionLogConfigurationResponse,
  PlatformAgentSessionLogSchemaFormat
} from "#shared/agents";
import { useI18n } from "../../../i18n/context";
import {
  getAgentSessionLogConfiguration,
  updateAgentSessionLogConfiguration
} from "../services/agentStudioPersistence";
import type { RuntimeAgentResourceBinding } from "../model/resourceBinding";
import "./AgentSessionLogConfigurationPanel.css";

export function AgentSessionLogConfigurationPanel({ agentId, binding }: {
  agentId?: string | null;
  binding?: RuntimeAgentResourceBinding | null;
}) {
  const i18n = useI18n();
  const [response, setResponse] = useState<PlatformAgentSessionLogConfigurationResponse | null>(null);
  const [enabled, setEnabled] = useState(false);
  const [streamId, setStreamId] = useState("");
  const [schemaFormat, setSchemaFormat] = useState<PlatformAgentSessionLogSchemaFormat>("palantir_internal");
  const [redactUserIds, setRedactUserIds] = useState(true);
  const [markingIds, setMarkingIds] = useState("");
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const bindingProjectId = binding?.projectId ?? "";
  const bindingResourceId = binding?.resourceId ?? "";
  const bindingResourceType = binding?.resourceType ?? "";

  useEffect(() => {
    let cancelled = false;
    if (!agentId || !binding) {
      setResponse(null);
      setError(null);
      return () => { cancelled = true; };
    }
    const controller = new AbortController();
    const timeout = window.setTimeout(() => controller.abort(), 8_000);
    setLoading(true);
    setError(null);
    void getAgentSessionLogConfiguration({ agentId, binding, signal: controller.signal })
      .then((next) => {
        if (cancelled) return;
        setResponse(next);
        const config = next.configuration;
        setEnabled(config?.enabled ?? false);
        setStreamId(config?.destination?.streamId ?? next.availableDestinations[0]?.streamId ?? "");
        setSchemaFormat(config?.schemaFormat ?? "palantir_internal");
        setRedactUserIds(config?.redactUserIds ?? true);
        setMarkingIds(config?.markingIds.join(", ") ?? "");
      })
      .catch((failure) => {
        if (!cancelled) {
          setError(failure instanceof Error && failure.name !== "AbortError"
            ? failure.message
            : i18n.t("agentStudio.sessionLogs.configurationLoadFailed"));
        }
      })
      .finally(() => {
        window.clearTimeout(timeout);
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
      controller.abort();
      window.clearTimeout(timeout);
    };
  }, [agentId, bindingProjectId, bindingResourceId, bindingResourceType, i18n]);

  if (!agentId || !binding) return null;

  async function handleSave(): Promise<void> {
    if (!agentId || !binding || !response) return;
    setSaving(true);
    setSaveError(null);
    try {
      const next = await updateAgentSessionLogConfiguration({
        agentId,
        binding,
        request: {
          enabled,
          schemaFormat,
          redactUserIds,
          markingIds: splitValues(markingIds),
          sourceExecutorProjectIds: [binding.projectId],
          destination: streamId ? { streamId } : null
        }
      });
      setResponse(next);
    } catch (failure) {
      setSaveError(failure instanceof Error ? failure.message : i18n.t("agentStudio.sessionLogs.configurationSaveFailed"));
    } finally {
      setSaving(false);
    }
  }

  const destinations = response?.availableDestinations ?? [];
  const sinkAvailable = response?.capability.streamSinkAvailable === true;
  return (
    <section className="agent-session-log-config" aria-label={i18n.t("agentStudio.sessionLogs.configurationTitle")}>
      <header>
        <div>
          <h3>{i18n.t("agentStudio.sessionLogs.configurationTitle")}</h3>
          <p>{i18n.t("agentStudio.sessionLogs.configurationDescription")}</p>
        </div>
        {response?.configuration ? <Tag minimal intent={response.configuration.enabled ? "success" : "none"}>
          {response.configuration.enabled ? i18n.t("agentStudio.sessionLogs.configured") : i18n.t("agentStudio.sessionLogs.disabled")}
        </Tag> : null}
      </header>
      {loading ? <div className="agent-session-log-config__loading"><Spinner size={16} />{i18n.t("agentStudio.sessionLogs.configurationLoading")}</div> : null}
      {error ? <Callout intent="warning">{error}</Callout> : null}
      {!loading && !error ? <>
        <Callout intent="warning" title={i18n.t("agentStudio.sessionLogs.localSinkTitle")}>
          {response?.capability.note ?? i18n.t("agentStudio.sessionLogs.localSinkHelp")}
        </Callout>
        {!sinkAvailable || !destinations.length ? <Callout icon="info-sign">
          {i18n.t("agentStudio.sessionLogs.noDestination")}
        </Callout> : null}
        <Switch checked={enabled} disabled={!sinkAvailable || !destinations.length} label={i18n.t("agentStudio.sessionLogs.enableExport")} onChange={(event) => setEnabled(event.currentTarget.checked)} />
        <FormGroup label={i18n.t("agentStudio.sessionLogs.destination")}>
          <HTMLSelect fill value={streamId} disabled={!destinations.length} onChange={(event) => setStreamId(event.currentTarget.value)}>
            <option value="">{i18n.t("agentStudio.sessionLogs.selectDestination")}</option>
            {destinations.map((destination) => <option key={destination.streamId} value={destination.streamId}>{destination.name} · {destination.streamId}</option>)}
          </HTMLSelect>
        </FormGroup>
        <FormGroup label={i18n.t("agentStudio.sessionLogs.schemaFormat")}>
          <HTMLSelect fill value={schemaFormat} onChange={(event) => setSchemaFormat(event.currentTarget.value as PlatformAgentSessionLogSchemaFormat)}>
            <option value="palantir_internal">{i18n.t("agentStudio.sessionLogs.schemaPalantir")}</option>
            <option disabled value="otel_protobuf">{i18n.t("agentStudio.sessionLogs.schemaOtel")}</option>
          </HTMLSelect>
        </FormGroup>
        <Switch checked={redactUserIds} label={i18n.t("agentStudio.sessionLogs.redactUserIds")} onChange={(event) => setRedactUserIds(event.currentTarget.checked)} />
        <FormGroup label={i18n.t("agentStudio.sessionLogs.markings")} helperText={i18n.t("agentStudio.sessionLogs.markingsHelp")}>
          <InputGroup value={markingIds} onChange={(event) => setMarkingIds(event.currentTarget.value)} placeholder={i18n.t("agentStudio.sessionLogs.markingsPlaceholder")} />
        </FormGroup>
        {saveError ? <Callout intent="danger">{saveError}</Callout> : null}
        <Button intent="primary" disabled={!sinkAvailable || !destinations.length || saving} loading={saving} onClick={() => void handleSave()}>
          {i18n.t("agentStudio.sessionLogs.saveConfiguration")}
        </Button>
      </> : null}
    </section>
  );
}

function splitValues(value: string): string[] {
  return Array.from(new Set(value.split(",").map((item) => item.trim()).filter(Boolean)));
}
