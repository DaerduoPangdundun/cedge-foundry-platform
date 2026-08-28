// @vitest-environment happy-dom

import { act } from "react";
import type { HTMLAttributes, ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { PlatformAgentRunRecord } from "#shared/agents";
import { createI18n } from "../../../i18n";
import { I18nProvider } from "../../../i18n/context";
import { AgentMonitoringPanel } from "./AgentMonitoringPanel";
import { AgentUsagePanel } from "./AgentUsagePanel";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

vi.mock("@blueprintjs/core", async () => {
  function Button(props: HTMLAttributes<HTMLButtonElement> & { loading?: boolean; icon?: string; minimal?: boolean; small?: boolean }) {
    const { loading: _loading, icon: _icon, minimal: _minimal, small: _small, ...buttonProps } = props;
    return <button {...buttonProps} />;
  }
  function Callout({ children, title }: { children?: ReactNode; title?: string }) {
    return <div>{title}{children}</div>;
  }
  function Icon({ icon }: { icon: string }) {
    return <span>{icon}</span>;
  }
  function Spinner() {
    return <span>loading</span>;
  }
  function Tag({ children }: { children?: ReactNode }) {
    return <span>{children}</span>;
  }
  return { Button, Callout, Icon, Spinner, Tag };
});

const mountedRoots: Array<{ root: Root; container: HTMLDivElement }> = [];

afterEach(() => {
  for (const { root, container } of mountedRoots.splice(0)) {
    act(() => root.unmount());
    container.remove();
  }
});

function run(overrides: Record<string, unknown>): PlatformAgentRunRecord {
  return overrides as unknown as PlatformAgentRunRecord;
}

function render(node: ReactNode): HTMLDivElement {
  const container = document.createElement("div");
  const root = createRoot(container);
  document.body.append(container);
  mountedRoots.push({ root, container });
  act(() => root.render(<I18nProvider value={createI18n("en-US")}>{node}</I18nProvider>));
  return container;
}

describe("Agent operational panels", () => {
  it("renders monitoring evidence from persisted runs", () => {
    const container = render(
      <AgentMonitoringPanel
        loading={false}
        error={null}
        runs={[run({
          runId: "run-123456789",
          createdAt: "2026-08-01T00:00:00.000Z",
          generatedAt: "2026-08-01T00:00:00.000Z",
          status: "completed",
          feedback: { rating: "helpful" },
          input: "Explain the decision",
          toolCalls: [],
          trace: [],
          sessionLogEvents: []
        })]}
      />
    );
    expect(container.textContent).toContain("Monitoring");
    expect(container.textContent).toContain("Runs");
    expect(container.textContent).toContain("Explain the decision");
    expect(container.textContent).toContain("User feedback");
    expect(container.textContent).toContain("Helpful");
  });

  it("keeps usage absent-data state explicit", () => {
    const container = render(
      <AgentUsagePanel
        runs={[]}
        diagnostics={null}
        runsLoading={false}
        runsError={null}
        diagnosticsLoading={false}
        diagnosticsError={null}
        onRefreshDiagnostics={() => undefined}
      />
    );
    expect(container.textContent).toContain("Usage");
    expect(container.textContent).toContain("No persisted runs are available for usage aggregation.");
    expect(container.textContent).toContain("Provider usage has not been loaded");
  });
});
