// @vitest-environment happy-dom
import { act, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { PlatformAgentRunRecord } from "#shared/agents";
import { createI18n } from "../../../i18n";
import { I18nProvider } from "../../../i18n/context";
import { AgentSessionLogsPanel } from "./AgentSessionLogsPanel";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const roots: Array<{ container: HTMLDivElement; root: Root }> = [];

vi.mock("@blueprintjs/core", () => ({
  Button: ({ children }: { children?: ReactNode }) => <button>{children}</button>,
  Callout: ({ children, title }: { children?: ReactNode; title?: ReactNode }) => <div role="status"><strong>{title}</strong>{children}</div>,
  Icon: () => null,
  Spinner: () => <span>loading</span>,
  Tag: ({ children }: { children?: ReactNode }) => <span>{children}</span>
}));

afterEach(() => {
  for (const { container, root } of roots.splice(0)) {
    act(() => root.unmount());
    container.remove();
  }
});

describe("AgentSessionLogsPanel", () => {
  it("groups governed structured events by session and exposes correlation fields", () => {
    const container = document.createElement("div");
    document.body.append(container);
    const root = createRoot(container);
    roots.push({ container, root });
    act(() => root.render(<I18nProvider value={createI18n("en-US")}>
      <AgentSessionLogsPanel runs={[run()]} loading={false} error={null} />
    </I18nProvider>));

    expect(container.textContent).toContain("Session logs");
    expect(container.textContent).toContain("session.123e4567-e89b-42d3-a456-426614174000");
    expect(container.textContent).toContain("session_metadata");
    expect(container.textContent).toContain("trace-one");
    expect(container.textContent).toContain("user-one");
    expect(container.textContent).toContain("agent-resource-one");
  });
});

function run(): PlatformAgentRunRecord {
  return {
    ok: true,
    kind: "agent_run",
    createdAt: "2026-08-01T00:00:00.000Z",
    generatedAt: "2026-08-01T00:00:01.000Z",
    runId: "run-one",
    conversationId: "ri.aip-agents..session.123e4567-e89b-42d3-a456-426614174000",
    agentId: "agent-one",
    projectId: "project-one",
    resourceId: "agent-resource-one",
    resourceType: "runtime-agent",
    projectBinding: { projectId: "project-one", resourceId: "agent-resource-one", resourceType: "runtime-agent" },
    status: "completed",
    input: "hello",
    answer: "world",
    toolCalls: [],
    trace: [],
    validation: { ok: true, generatedAt: "2026-08-01T00:00:00.000Z", summary: { variables: 0, objectSetVariables: 0, savedObjectSets: 0, errors: 0, warnings: 0 }, issues: [] },
    llm: { used: false, dryRun: true, model: "test" },
    audit: { actor: "user-one", persisted: true, variables: 0, objectSets: 0, toolCalls: 0, resultRefs: [] },
    sessionLogEvents: [{
      time: "2026-08-01T00:00:01.000Z",
      uid: "user-one",
      traceId: "trace-one",
      owning_rid: "agent-resource-one",
      content: { event_name: "session_metadata", payload: {
        session_rid: "ri.aip-agents..session.123e4567-e89b-42d3-a456-426614174000"
      } }
    }]
  };
}
