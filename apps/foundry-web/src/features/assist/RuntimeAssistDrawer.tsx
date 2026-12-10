import { Button, Spinner, Tag } from "@blueprintjs/core";
import { ChatBot } from "@carbon/icons-react";
import { lazy, Suspense, type FormEvent, type KeyboardEvent, useEffect, useRef, useState } from "react";
import type { AdminContactAccount } from "../../components/support/AdminContactDialog";
import { apiPost } from "../../shared/api";
import { withProjectIdQuery } from "../../shared/project-query";
import { useI18n } from "../../i18n/context";
import { runtimeAssistName, runtimeWorkspaceName } from "../../shared/runtime-ui";
import type { AssistMessage, AssistResponse, ConfigStatus, FoundryData, SectionId, Selection } from "../../shared/types";
import { collectToolIds, count, statusIntent } from "../../shared/utils";
import { runtimeAssistQuestionEvent, type RuntimeAssistRequest } from "./runtimeAssistRequests";
import "./RuntimeAssistDrawer.css";

const AdminContactDialog = lazy(() =>
  import("../../components/support/AdminContactDialog").then((module) => ({ default: module.AdminContactDialog }))
);

function currentProjectIdFromLocation(): string | null {
  if (typeof window === "undefined") return null;
  return new URL(window.location.href).searchParams.get("projectId");
}

export function RuntimeAssistDrawer({
  account,
  data,
  open,
  railExpanded,
  request,
  section,
  selection,
  status,
  onClose
}: {
  account?: AdminContactAccount | null;
  data: FoundryData;
  open: boolean;
  railExpanded: boolean;
  request?: RuntimeAssistRequest | null;
  section: SectionId;
  selection: Selection;
  status: ConfigStatus;
  onClose: () => void;
}) {
  const i18n = useI18n();
  const assistName = runtimeAssistName(data.runtime, i18n);
  const workspaceName = runtimeWorkspaceName(data.runtime, i18n);
  const [draft, setDraft] = useState("");
  const [adminContactOpen, setAdminContactOpen] = useState(false);
  const [useLlm, setUseLlm] = useState(true);
  const [sending, setSending] = useState(false);
  const [assistRequest, setAssistRequest] = useState<RuntimeAssistRequest | null>(null);
  const processedRequestIdRef = useRef<string | null>(null);
  const [messages, setMessages] = useState<AssistMessage[]>(() => [
    {
      id: "welcome",
      role: "assistant",
      content: i18n.t("assist.welcome")
    }
  ]);

  const contextLines = [
    `${i18n.t("assist.contextSection")}: ${section}`,
    `${i18n.t("assist.contextStatus")}: ${i18n.status(status)}`,
    `${i18n.t("assist.contextSelection")}: ${selection ? `${selection.type} / ${selection.displayId ?? selection.id}` : i18n.t("common.notAvailable")}`,
    `${i18n.t("common.objects", { count: count(data.ontology?.objectTypes) })}`,
    `${i18n.t("common.actions", { count: count(data.actions?.actionTypes) })}`,
    `${i18n.t("common.tools", { count: collectToolIds(data.toolboxes?.toolboxes).length })}`
  ];

  const suggestions = [
    i18n.t("assist.suggestionExplain"),
    i18n.t("assist.suggestionRisk"),
    i18n.t("assist.suggestionCode"),
    i18n.t("assist.suggestionNext")
  ];

  async function sendMessage(question: string) {
    const trimmed = question.trim();
    if (!trimmed || sending) return;
    const userMessage: AssistMessage = {
      id: `user-${Date.now()}`,
      role: "user",
      content: trimmed
    };
    const pendingId = `assistant-${Date.now()}`;
    setMessages((current) => [
      ...current,
      userMessage,
      { id: pendingId, role: "assistant", content: i18n.t("assist.thinking"), pending: true }
    ]);
    setDraft("");
    setSending(true);
    try {
      const response = await apiPost<AssistResponse>(withProjectIdQuery("/api/ask", currentProjectIdFromLocation()), {
        question: [
          trimmed,
          "",
          `Current ${workspaceName} context:`,
          ...contextLines
        ].join("\n"),
        useLlm,
        limit: 8
      });
      setMessages((current) => current.map((message) => message.id === pendingId
        ? {
          id: pendingId,
          role: "assistant",
          content: response.answer + (response.llmError ? `\n\n${i18n.t("assist.llmFallback")}: ${response.llmError}` : ""),
          response
        }
        : message));
    } catch (err) {
      setMessages((current) => current.map((message) => message.id === pendingId
        ? {
          id: pendingId,
          role: "assistant",
          content: err instanceof Error ? err.message : i18n.t("assist.failed"),
          error: true
        }
        : message));
    } finally {
      setSending(false);
    }
  }

  useEffect(() => {
    function handleAssistQuestion(event: Event) {
      const request = (event as CustomEvent<RuntimeAssistRequest>).detail;
      if (request?.question) setAssistRequest(request);
    }
    window.addEventListener(runtimeAssistQuestionEvent, handleAssistQuestion);
    return () => window.removeEventListener(runtimeAssistQuestionEvent, handleAssistQuestion);
  }, []);

  useEffect(() => {
    if (request?.question) setAssistRequest(request);
  }, [request]);

  useEffect(() => {
    if (!open || !assistRequest || sending || processedRequestIdRef.current === assistRequest.id) return;
    processedRequestIdRef.current = assistRequest.id;
    void sendMessage(assistRequest.question);
  }, [assistRequest, open, sending]);

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void sendMessage(draft);
  }

  function handleComposerKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if ((event.ctrlKey || event.metaKey) && event.key === "Enter") {
      event.preventDefault();
      void sendMessage(draft);
    }
  }

  return (
    <>
      {open ? <button aria-label={i18n.t("assist.close")} className="assist-backdrop" onClick={onClose} type="button" /> : null}
      <aside aria-hidden={!open} className={`${open ? "assist-drawer open" : "assist-drawer"} ${railExpanded ? "rail-expanded" : "rail-collapsed"}`}>
        <div className="assist-header">
          <div className="assist-brand">
            <div className="assist-logo">
              <ChatBot size={20} aria-hidden="true" />
            </div>
            <div>
              <div className="eyebrow">{i18n.t("assist.eyebrow")}</div>
              <h2>{assistName}</h2>
            </div>
          </div>
          <Button aria-label={i18n.t("assist.close")} icon="cross" minimal onClick={onClose} />
        </div>

        <div className="assist-context">
          {contextLines.map((line) => (
            <Tag key={line} minimal>
              {line}
            </Tag>
          ))}
        </div>

        <div className="assist-suggestions">
          <Button minimal onClick={() => setAdminContactOpen(true)} type="button">
            {i18n.t("adminContact.topBar")}
          </Button>
          {suggestions.map((suggestion) => (
            <button key={suggestion} onClick={() => void sendMessage(suggestion)} type="button">
              {suggestion}
            </button>
          ))}
        </div>

        <div className="assist-messages">
          {messages.map((message) => (
            <article className={`assist-message ${message.role} ${message.error ? "error" : ""}`} key={message.id}>
              <div className="assist-message__meta">
                <span>{message.role === "user" ? i18n.t("assist.you") : assistName}</span>
                {message.pending ? <Spinner size={14} /> : null}
              </div>
              <p>{message.content}</p>
              {message.response ? (
                <div className="assist-result-meta">
                  <Tag minimal intent={statusIntent(message.response.riskLevel)}>
                    {message.response.riskLevel ?? i18n.t("status.unknown")}
                  </Tag>
                  <Tag minimal>{message.response.intent ?? i18n.t("common.notAvailable")}</Tag>
                  <Tag minimal>{message.response.llmUsed ? "LLM" : "local"}</Tag>
                </div>
              ) : null}
              {message.response?.toolCalls?.length ? (
                <div className="assist-artifacts">
                  {message.response.toolCalls.slice(0, 4).map((tool, index) => (
                    <div className="assist-artifact" key={`${tool.name}-${index}`}>
                      <strong>{tool.name ?? i18n.t("assist.toolCall")}</strong>
                      <small>{tool.resultSummary ?? tool.permission ?? ""}</small>
                    </div>
                  ))}
                </div>
              ) : null}
              {message.response?.nextActions?.length ? (
                <div className="assist-next-actions">
                  {message.response.nextActions.slice(0, 4).map((action) => (
                    <Tag icon="tick" key={action} minimal>
                      {action}
                    </Tag>
                  ))}
                </div>
              ) : null}
            </article>
          ))}
        </div>

        <form className="assist-composer" onSubmit={handleSubmit}>
          <label className="assist-llm-toggle">
            <input checked={useLlm} onChange={(event) => setUseLlm(event.currentTarget.checked)} type="checkbox" />
            <span>{i18n.t("assist.useLlm")}</span>
          </label>
          <textarea
            disabled={sending}
            onChange={(event) => setDraft(event.currentTarget.value)}
            onKeyDown={handleComposerKeyDown}
            placeholder={i18n.t("assist.placeholder")}
            rows={3}
            value={draft}
          />
          <div className="assist-composer__actions">
            <span>{i18n.t("assist.submitHint")}</span>
            <Button disabled={!draft.trim()} icon="send-message" intent="primary" loading={sending} type="submit">
              {i18n.t("assist.send")}
            </Button>
          </div>
        </form>
      </aside>
      {adminContactOpen ? (
        <Suspense fallback={null}>
          <AdminContactDialog account={account} open source="platform-assistant" onOpenChange={setAdminContactOpen} />
        </Suspense>
      ) : null}
    </>
  );
}
