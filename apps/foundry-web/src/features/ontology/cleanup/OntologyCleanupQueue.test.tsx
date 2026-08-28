// @vitest-environment happy-dom

import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createI18n } from "../../../i18n";
import { I18nProvider } from "../../../i18n/context";
import type { ObjectType } from "../../../shared/types";
import { OntologyCleanupQueue } from "./OntologyCleanupQueue";
import type { CleanupCandidate } from "./OntologyCleanupModel";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

vi.mock("@blueprintjs/core", async () => {
  const React = await import("react");
  const passthrough = ({
    children,
    className
  }: {
    children?: React.ReactNode;
    className?: string;
  }) => React.createElement("div", { className }, children);
  return {
    Button: ({
      className,
      onClick,
      text
    }: {
      className?: string;
      onClick?: () => void;
      text?: React.ReactNode;
    }) => React.createElement("button", { className, onClick }, text),
    Callout: ({ children, title }: { children?: React.ReactNode; title?: React.ReactNode }) =>
      React.createElement("aside", null, React.createElement("strong", null, title), children),
    Card: passthrough,
    Checkbox: ({ checked, label, onChange }: { checked?: boolean; label?: React.ReactNode; onChange?: () => void }) =>
      React.createElement("label", null, React.createElement("input", { checked, onChange, type: "checkbox" }), label),
    HTMLTable: ({ children }: { children?: React.ReactNode }) => React.createElement("table", null, children),
    Icon: () => null,
    NonIdealState: ({
      className,
      description,
      title
    }: {
      className?: string;
      description?: React.ReactNode;
      title?: React.ReactNode;
    }) => React.createElement("div", { className }, React.createElement("h2", null, title), description),
    Popover: ({ children, content }: { children?: React.ReactNode; content?: React.ReactNode }) =>
      React.createElement("div", null, children, content),
    Tag: passthrough
  };
});

let root: Root | undefined;
let container: HTMLDivElement | undefined;

afterEach(() => {
  if (root) act(() => root?.unmount());
  container?.remove();
  root = undefined;
  container = undefined;
});

describe("OntologyCleanupQueue", () => {
  it("keeps a valid empty result empty and explains incomplete usage coverage", () => {
    const zhI18n = createI18n("zh-CN");
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);

    act(() => {
      root?.render(
        <I18nProvider value={zhI18n}>
          <OntologyCleanupQueue
            candidates={[]}
            objectTypes={[objectType("Asset"), objectType("Vessel")]}
            usageCoverage={{
              windowDays: 30,
              windowStart: "2026-06-30T00:00:00.000Z",
              windowEnd: "2026-07-30T00:00:00.000Z",
              complete: false,
              truncated: false,
              eventCount: 0
            }}
            onAction={async () => undefined}
            onOpenSettings={() => undefined}
          />
        </I18nProvider>
      );
    });

    expect(container.textContent).toContain(zhI18n.t("cleanup.usageCoverage.pendingTitle"));
    expect(container.textContent).toContain("0 / 2");
    expect(container.textContent).toContain(zhI18n.t("cleanup.emptyTitle"));
    expect(container.textContent).not.toContain("Asset");
    expect(container.textContent).not.toContain("Vessel");
    expect(container.querySelector(".ontology-cleanup-toolbar__settings")).not.toBeNull();
    expect(container.querySelector(".ontology-cleanup-empty button")).toBeNull();
  });

  it("filters acted-on candidates by their recorded cleanup action", () => {
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    const candidates: CleanupCandidate[] = [
      candidate("SnoozedAsset", "snoozed"),
      candidate("DeprecatedAsset", "deprecated"),
      candidate("PendingAsset")
    ];

    act(() => {
      root?.render(
        <I18nProvider value={createI18n("en-US")}>
          <OntologyCleanupQueue
            candidates={candidates}
            objectTypes={candidates.map((item) => item.objectType)}
            onAction={async () => undefined}
            onOpenSettings={() => undefined}
          />
        </I18nProvider>
      );
    });

    const deprecatedFilter = [...container.querySelectorAll("label")]
      .find((label) => label.textContent === "Deprecated")
      ?.querySelector<HTMLInputElement>('input[type="checkbox"]');
    act(() => deprecatedFilter?.click());

    expect(container.textContent).toContain("DeprecatedAsset");
    expect(container.textContent).not.toContain("SnoozedAsset");
    expect(container.textContent).not.toContain("PendingAsset");
    expect(container.textContent).toContain("1 / 3");
  });

  it("preserves hidden selections while selecting all visible candidates", async () => {
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    const candidates: CleanupCandidate[] = [
      candidate("SnoozedAsset", "snoozed"),
      candidate("DeprecatedAsset", "deprecated"),
      candidate("PendingAsset")
    ];
    let actedIds: string[] = [];

    act(() => {
      root?.render(
        <I18nProvider value={createI18n("en-US")}>
          <OntologyCleanupQueue
            candidates={candidates}
            objectTypes={candidates.map((item) => item.objectType)}
            onAction={async (_action, selected) => {
              actedIds = selected.map((item) => item.objectType.id);
            }}
            onOpenSettings={() => undefined}
          />
        </I18nProvider>
      );
    });

    const firstRowCheckbox = container.querySelector<HTMLInputElement>("tbody input[type=checkbox]");
    act(() => firstRowCheckbox?.click());
    const deprecatedFilter = [...container.querySelectorAll("label")]
      .find((label) => label.textContent === "Deprecated")
      ?.querySelector<HTMLInputElement>('input[type="checkbox"]');
    act(() => deprecatedFilter?.click());
    const visibleSelectAll = container.querySelector<HTMLInputElement>("thead input[type=checkbox]");
    act(() => visibleSelectAll?.click());

    const snoozeButton = [...container.querySelectorAll("button")]
      .find((button) => button.textContent === "Snooze");
    await act(async () => {
      snoozeButton?.click();
      await Promise.resolve();
    });

    expect(actedIds).toEqual(["SnoozedAsset", "DeprecatedAsset"]);
  });
});

function candidate(id: string, lastAction?: CleanupCandidate["lastAction"]): CleanupCandidate {
  return {
    objectType: objectType(id),
    flags: [{ id: "missing_description", priority: "low" }],
    priority: "low",
    ...(lastAction ? { lastAction } : {})
  };
}

function objectType(id: string): ObjectType {
  return {
    id,
    label: id,
    description: "",
    category: "entity",
    primaryKey: "id",
    displayField: "id",
    dataSources: [],
    properties: [],
    tools: []
  };
}
