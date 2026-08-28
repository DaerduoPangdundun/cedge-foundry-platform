import { Button, Callout } from "@blueprintjs/core";
import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import type { WorkshopLayoutNode } from "#shared/workshop";

export function WorkshopNestedPreviewTabs({ emptyMessage, label, node, render }: {
  emptyMessage: string;
  label: string;
  node: Extract<WorkshopLayoutNode, { kind: "tabs" }>;
  render: (node: WorkshopLayoutNode) => JSX.Element;
}): JSX.Element {
  const [activeTabId, setActiveTabId] = useState(node.tabs[0]?.id ?? "");
  const tabRefs = useRef(new Map<string, HTMLButtonElement>());
  const activeTab = node.tabs.find((tab) => tab.id === activeTabId) ?? node.tabs[0];

  useEffect(() => {
    if (!node.tabs.some((tab) => tab.id === activeTabId)) setActiveTabId(node.tabs[0]?.id ?? "");
  }, [activeTabId, node.tabs]);

  function selectTab(nextTabId: string): void {
    setActiveTabId(nextTabId);
    window.requestAnimationFrame(() => tabRefs.current.get(nextTabId)?.focus());
  }

  function onKeyDown(event: KeyboardEvent<HTMLButtonElement>, currentTabId: string): void {
    const currentIndex = node.tabs.findIndex((tab) => tab.id === currentTabId);
    if (currentIndex < 0 || node.tabs.length < 2) return;
    const nextIndex = event.key === "ArrowRight" || event.key === "ArrowDown"
      ? (currentIndex + 1) % node.tabs.length
      : event.key === "ArrowLeft" || event.key === "ArrowUp"
        ? (currentIndex - 1 + node.tabs.length) % node.tabs.length
        : event.key === "Home" ? 0
          : event.key === "End" ? node.tabs.length - 1 : -1;
    if (nextIndex < 0) return;
    event.preventDefault();
    selectTab(node.tabs[nextIndex].id);
  }

  if (!activeTab) return <Callout intent="warning">{emptyMessage}</Callout>;
  return <div className="workshop-canonical__preview-tabs">
    <div className="workshop-canonical__preview-tab-list" role="tablist" aria-label={label}>
      {node.tabs.map((tab) => <Button
        active={tab.id === activeTab.id}
        aria-controls={`workshop-tab-panel-${tab.id}`}
        aria-selected={tab.id === activeTab.id}
        id={`workshop-tab-${tab.id}`}
        key={tab.id}
        onClick={() => setActiveTabId(tab.id)}
        onKeyDown={(event) => onKeyDown(event, tab.id)}
        ref={(element) => {
          if (element) tabRefs.current.set(tab.id, element);
          else tabRefs.current.delete(tab.id);
        }}
        role="tab"
        tabIndex={tab.id === activeTab.id ? 0 : -1}
        text={tab.title}
      />)}
    </div>
    <div
      aria-labelledby={`workshop-tab-${activeTab.id}`}
      className="workshop-canonical__preview-tab-panel"
      id={`workshop-tab-panel-${activeTab.id}`}
      role="tabpanel"
    >
      {render(activeTab.content)}
    </div>
  </div>;
}
