import { Button, Callout, Icon, Spinner, Tag } from "@blueprintjs/core";
import { useEffect, useMemo, useState } from "react";
import type { PlatformAgentRunRecord, PlatformAgentSessionLogEvent } from "#shared/agents";
import { useI18n } from "../../../i18n/context";
import { exportAgentSessionLogs } from "../services/agentStudioPersistence";
import type { RuntimeAgentResourceBinding } from "../model/resourceBinding";
import { AgentSessionLogConfigurationPanel } from "./AgentSessionLogConfigurationPanel";
import "./AgentSessionLogsPanel.css";

type SessionGroup = {
  sessionRid: string;
  runs: PlatformAgentRunRecord[];
  events: PlatformAgentSessionLogEvent[];
  latestAt: string;
};

export function AgentSessionLogsPanel({ runs, loading, error, agentId, binding }: {
  runs: PlatformAgentRunRecord[];
  loading: boolean;
  error: string | null;
  agentId?: string | null;
  binding?: RuntimeAgentResourceBinding | null;
}) {
  const i18n = useI18n();
  const sessions = useMemo(() => groupedSessions(runs), [runs]);
  const [selectedRid, setSelectedRid] = useState("");
  const [exporting, setExporting] = useState(false);
  const [exportError, setExportError] = useState<string | null>(null);
  useEffect(() => {
    if (!sessions.some((session) => session.sessionRid === selectedRid)) {
      setSelectedRid(sessions[0]?.sessionRid ?? "");
    }
  }, [selectedRid, sessions]);
  const selected = sessions.find((session) => session.sessionRid === selectedRid) ?? null;
  const canExport = Boolean(agentId && binding && sessions.some((session) => session.events.length));

  async function handleExport(): Promise<void> {
    if (!agentId || !binding || !canExport) return;
    setExporting(true);
    setExportError(null);
    try {
      const response = await exportAgentSessionLogs({ agentId, binding, limit: 100 });
      downloadSessionLogs(response.events, agentId);
    } catch (exportFailure) {
      setExportError(exportFailure instanceof Error ? exportFailure.message : i18n.t("agentStudio.sessionLogs.exportFailed"));
    } finally {
      setExporting(false);
    }
  }

  return (
    <section className="agent-session-logs" aria-label={i18n.t("agentStudio.sessionLogs.title")}>
      <header>
        <span><Icon icon="history" /><h2>{i18n.t("agentStudio.sessionLogs.title")}</h2></span>
        <Button
          icon="download"
          minimal
          disabled={!canExport || exporting}
          loading={exporting}
          onClick={() => void handleExport()}
          title={i18n.t("agentStudio.sessionLogs.export")}
          aria-label={i18n.t("agentStudio.sessionLogs.export")}
        >
          {i18n.t("agentStudio.sessionLogs.export")}
        </Button>
      </header>
      <p>{i18n.t("agentStudio.sessionLogs.description")}</p>
      <Callout icon="shield" title={i18n.t("agentStudio.sessionLogs.sensitiveTitle")}>
        {i18n.t("agentStudio.sessionLogs.sensitiveHelp")}
      </Callout>
      <AgentSessionLogConfigurationPanel agentId={agentId} binding={binding} />
      {loading ? <div className="agent-session-logs__loading"><Spinner size={18} />{i18n.t("agentStudio.sessionLogs.loading")}</div> : null}
      {error ? <Callout intent="danger">{error}</Callout> : null}
      {exportError ? <Callout intent="danger">{exportError}</Callout> : null}
      {!loading && !error && !sessions.length ? <Callout icon="info-sign">{i18n.t("agentStudio.sessionLogs.empty")}</Callout> : null}
      {sessions.length ? (
        <div className="agent-session-logs__layout">
          <nav aria-label={i18n.t("agentStudio.sessionLogs.sessions")}>
            {sessions.map((session) => (
              <button className={session.sessionRid === selectedRid ? "active" : ""} key={session.sessionRid}
                onClick={() => setSelectedRid(session.sessionRid)} type="button">
                <strong>{compactRid(session.sessionRid)}</strong>
                <small>{i18n.t("agentStudio.sessionLogs.runCount", { count: i18n.number(session.runs.length) })}</small>
                <time>{formatTime(session.latestAt, i18n)}</time>
              </button>
            ))}
          </nav>
          {selected ? <SessionEventTimeline session={selected} /> : null}
        </div>
      ) : null}
    </section>
  );
}

function downloadSessionLogs(events: PlatformAgentSessionLogEvent[], agentId: string): void {
  const body = `${events.map((event) => JSON.stringify(event)).join("\n")}${events.length ? "\n" : ""}`;
  const blob = new Blob([body], { type: "application/x-ndjson" });
  const href = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = href;
  anchor.download = `${agentId.replace(/[^a-zA-Z0-9._-]+/g, "-").slice(0, 80) || "agent"}-session-logs.ndjson`;
  anchor.click();
  window.setTimeout(() => URL.revokeObjectURL(href), 0);
}

function SessionEventTimeline({ session }: { session: SessionGroup }) {
  const i18n = useI18n();
  return (
    <section className="agent-session-logs__timeline">
      <header><code>{session.sessionRid}</code><Tag minimal>{i18n.t("agentStudio.sessionLogs.eventCount", {
        count: i18n.number(session.events.length)
      })}</Tag></header>
      {session.events.length ? session.events.map((event, index) => (
        <article key={`${event.traceId}-${event.content.event_name}-${index}`}>
          <header>
            <Tag minimal intent={event.content.event_name === "execution_error" ? "danger" : "none"}>
              {event.content.event_name}
            </Tag>
            <time>{formatTime(event.time, i18n)}</time>
          </header>
          <dl>
            <div><dt>traceId</dt><dd><code>{event.traceId}</code></dd></div>
            <div><dt>uid</dt><dd>{event.uid}</dd></div>
            <div><dt>owning_rid</dt><dd><code>{event.owning_rid}</code></dd></div>
          </dl>
          <details><summary>{i18n.t("agentStudio.sessionLogs.payload")}</summary><pre>{JSON.stringify(event.content.payload, null, 2)}</pre></details>
        </article>
      )) : <Callout icon="info-sign">{i18n.t("agentStudio.sessionLogs.legacy")}</Callout>}
    </section>
  );
}

function groupedSessions(runs: PlatformAgentRunRecord[]): SessionGroup[] {
  const groups = new Map<string, PlatformAgentRunRecord[]>();
  runs.forEach((run) => {
    const rid = run.conversationId?.trim();
    if (!rid) return;
    groups.set(rid, [...(groups.get(rid) ?? []), run]);
  });
  return [...groups.entries()].map(([sessionRid, sessionRuns]) => ({
    sessionRid,
    runs: sessionRuns,
    events: sessionRuns.flatMap((run) => run.sessionLogEvents ?? []).sort((left, right) => left.time.localeCompare(right.time)),
    latestAt: sessionRuns.reduce((latest, run) => run.generatedAt > latest ? run.generatedAt : latest, "")
  })).sort((left, right) => right.latestAt.localeCompare(left.latestAt));
}

function compactRid(value: string): string {
  return value.length > 32 ? `...${value.slice(-24)}` : value;
}

function formatTime(value: string, i18n: ReturnType<typeof useI18n>): string {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? value : i18n.dateTime(date);
}
