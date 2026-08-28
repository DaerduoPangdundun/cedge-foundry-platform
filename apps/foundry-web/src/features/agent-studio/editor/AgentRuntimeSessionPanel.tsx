import { Button, Icon, Tag } from "@blueprintjs/core";
import { useEffect, useMemo, useState } from "react";
import type {
  PlatformAgentRuntimeSessionEvent,
  PlatformAgentRuntimeSessionResponse,
  PlatformAgentSessionLogEvent
} from "#shared/agents";
import { useI18n } from "../../../i18n/context";
import "./AgentRuntimeSessionPanel.css";

const SESSION_EVENT_PAGE_SIZE = 100;

function eventTimeLabel(value: string, locale: string): string {
  const timestamp = Date.parse(value);
  return Number.isFinite(timestamp)
    ? new Intl.DateTimeFormat(locale, {
        hour: "2-digit",
        minute: "2-digit",
        second: "2-digit"
      }).format(timestamp)
    : value;
}

function record(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value)
    ? value as Record<string, unknown>
    : {};
}

function textAt(value: unknown, path: readonly (string | number)[]): string {
  let current: unknown = value;
  for (const part of path) {
    if (typeof part === "number") {
      if (!Array.isArray(current)) return "";
      current = current[part];
    } else {
      current = record(current)[part];
    }
  }
  return typeof current === "string" ? current : "";
}

function transcriptSummary(event: PlatformAgentSessionLogEvent): string {
  const payload = event.content.payload;
  if (event.content.event_name === "user_request") {
    return textAt(payload, ["user_query", "content", 0, "text", "content"]);
  }
  if (event.content.event_name === "final_response") {
    return textAt(payload, ["response", "content", 0, "text", "content"]);
  }
  if (event.content.event_name === "tool_call") {
    const toolName = textAt(payload, ["tool_name"]);
    const toolInput = record(payload.parsed_tool_input);
    return `${toolName}${Object.keys(toolInput).length ? ` ${JSON.stringify(toolInput)}` : ""}`;
  }
  if (event.content.event_name === "tool_call_result") {
    const result = record(payload.result);
    return textAt(result, ["llm_value"]) || textAt(result, ["error_message"]);
  }
  if (event.content.event_name === "execution_error") {
    return textAt(payload, ["error_name"]);
  }
  return textAt(payload, ["runtime_profile_id"]);
}

function runtimeEventSummary(event: PlatformAgentRuntimeSessionEvent): string {
  if (event.type === "model/request") {
    return `${event.payload.messageCount} messages / ${event.payload.stagedToolNames.length} tools`;
  }
  if (event.type === "model/response") {
    return event.payload.content || `${event.payload.toolCallCount} tool calls`;
  }
  if (event.type === "model/error") return event.payload.error;
  if (event.type === "tool/call") return `${event.payload.toolName} / ${event.payload.callId}`;
  if (event.type === "tool/result") return event.payload.summary;
  if (event.type === "message/append") return event.payload.message.content;
  if (event.type === "session/end") return event.payload.answer || event.payload.error || event.payload.status;
  if ("step" in event.payload) return `step ${event.payload.step}`;
  if ("turn" in event.payload) return `turn ${event.payload.turn}`;
  return "";
}

function runtimeProfileId(response: PlatformAgentRuntimeSessionResponse): string {
  const start = response.session.events.find((event) => event.type === "session/start");
  return start?.type === "session/start" ? start.payload.runtimeProfileId ?? "standard" : "standard";
}

function runtimeResumeSource(response: PlatformAgentRuntimeSessionResponse): string {
  const start = response.session.events.find((event) => event.type === "session/start");
  return start?.type === "session/start" ? start.payload.resume?.sourceId ?? "" : "";
}

export function AgentRuntimeSessionPanel({
  response
}: {
  response: PlatformAgentRuntimeSessionResponse;
}) {
  const i18n = useI18n();
  const [visibleEventCount, setVisibleEventCount] = useState(SESSION_EVENT_PAGE_SIZE);
  useEffect(() => setVisibleEventCount(SESSION_EVENT_PAGE_SIZE), [response.session.sessionId]);
  const transcript = useMemo(
    () => response.transcript.filter((event) => event.content.event_name !== "session_metadata"),
    [response.transcript]
  );
  const visibleEvents = response.session.events.slice(0, visibleEventCount);
  const remainingEvents = Math.max(0, response.session.events.length - visibleEvents.length);
  const resumeSource = runtimeResumeSource(response);

  return (
    <section className="agent-runtime-session" aria-label={i18n.t("agentStudio.runtimeSession")}>
      <header>
        <span>
          <Icon icon="data-lineage" />
          <strong>{i18n.t("agentStudio.runtimeSession")}</strong>
        </span>
        <Tag intent={response.status === "completed" ? "success" : "warning"} minimal>
          {response.status}
        </Tag>
      </header>
      <dl className="agent-runtime-session__lineage">
        <div>
          <dt>{i18n.t("agentStudio.runtimeSessionId")}</dt>
          <dd><code>{response.session.sessionId}</code></dd>
        </div>
        <div>
          <dt>{i18n.t("agentStudio.runtimeProfile")}</dt>
          <dd><code>{runtimeProfileId(response)}</code></dd>
        </div>
        <div>
          <dt>{i18n.t("agentStudio.runtimeSessionEvents")}</dt>
          <dd>{i18n.number(response.session.events.length)}</dd>
        </div>
        {resumeSource ? (
          <div>
            <dt>{i18n.t("agentStudio.runtimeResumeSource")}</dt>
            <dd><code>{resumeSource}</code></dd>
          </div>
        ) : null}
      </dl>

      <div className="agent-runtime-session__transcript">
        <h4>{i18n.t("agentStudio.runtimeTranscript")}</h4>
        {transcript.map((event, index) => (
          <article className={`is-${event.content.event_name}`} key={`${event.time}-${event.content.event_name}-${index}`}>
            <span>{event.content.event_name}</span>
            <p>{transcriptSummary(event) || i18n.t("agentStudio.runtimeSessionNoSummary")}</p>
            <time dateTime={event.time}>{eventTimeLabel(event.time, i18n.locale)}</time>
          </article>
        ))}
      </div>

      <div className="agent-runtime-session__events">
        <h4>{i18n.t("agentStudio.runtimeDurableEvents")}</h4>
        {visibleEvents.map((event) => (
          <details key={event.seq}>
            <summary>
              <code>#{event.seq}</code>
              <strong>{event.type}</strong>
              <span>{runtimeEventSummary(event)}</span>
              <time dateTime={event.time}>{eventTimeLabel(event.time, i18n.locale)}</time>
            </summary>
            <pre>{JSON.stringify(event.payload, null, 2)}</pre>
          </details>
        ))}
        {remainingEvents ? (
          <Button
            icon="more"
            minimal
            small
            text={i18n.t("agentStudio.runtimeSessionShowMore", { count: i18n.number(Math.min(remainingEvents, SESSION_EVENT_PAGE_SIZE)) })}
            onClick={() => setVisibleEventCount((count) => count + SESSION_EVENT_PAGE_SIZE)}
          />
        ) : null}
      </div>
    </section>
  );
}
