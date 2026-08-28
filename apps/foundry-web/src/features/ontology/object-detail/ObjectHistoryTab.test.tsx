// @vitest-environment happy-dom

import { act } from "react";
import type { ButtonHTMLAttributes, HTMLAttributes, ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { OntologyVersionsResponse } from "#shared/ontology";
import { createI18n } from "../../../i18n";
import { I18nProvider } from "../../../i18n/context";
import type { ObjectType } from "../../../shared/types";
import { ObjectHistoryTab } from "./ObjectHistoryTab";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const apiMocks = vi.hoisted(() => ({ apiGet: vi.fn(), apiPost: vi.fn() }));

vi.mock("../../../shared/api", () => apiMocks);
vi.mock("@blueprintjs/core", async () => {
  const React = await import("react");
  return {
    Alert: ({ children, confirmButtonText, isOpen }: { children?: ReactNode; confirmButtonText?: ReactNode; isOpen?: boolean }) => isOpen
      ? React.createElement("section", { role: "dialog" }, children, React.createElement("button", null, confirmButtonText))
      : null,
    Button: ({
      children,
      icon: _icon,
      intent: _intent,
      loading: _loading,
      minimal: _minimal,
      small: _small,
      text,
      ...props
    }: ButtonHTMLAttributes<HTMLButtonElement> & {
      icon?: string;
      intent?: string;
      loading?: boolean;
      minimal?: boolean;
      small?: boolean;
      text?: ReactNode;
    }) => React.createElement("button", props, children ?? text),
    Callout: ({ children, ...props }: HTMLAttributes<HTMLDivElement>) => React.createElement("section", props, children),
    Icon: ({ icon }: { icon?: string }) => React.createElement("span", { "data-icon": icon }),
    Intent: { WARNING: "warning" },
    NonIdealState: ({ description, title }: { description?: ReactNode; title?: ReactNode }) => React.createElement("div", null, title, description),
    Spinner: () => React.createElement("span", { role: "progressbar" }),
    Tag: ({ children }: { children?: ReactNode }) => React.createElement("span", null, children)
  };
});

let root: Root | undefined;
let container: HTMLDivElement | undefined;

afterEach(() => {
  if (root) act(() => root?.unmount());
  container?.remove();
  root = undefined;
  container = undefined;
  vi.clearAllMocks();
});

describe("ObjectHistoryTab", () => {
  it("renders saved events newest first and keeps version details and restore collapsed", async () => {
    apiMocks.apiGet.mockResolvedValue(versionsResponse());
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);

    await act(async () => {
      root?.render(
        <I18nProvider value={createI18n("en-US")}>
          <ObjectHistoryTab
            canEdit
            objectType={{ id: "Asset", name: "Asset", properties: [] } as unknown as ObjectType}
            projectId="project-a"
            workingStates={[]}
            onOpenReviewDraft={vi.fn()}
          />
        </I18nProvider>
      );
    });

    const events = Array.from(container.querySelectorAll(".object-history-event"));
    expect(events).toHaveLength(2);
    expect(events[0]?.textContent).toContain("ontology-v2");
    expect(events[1]?.textContent).toContain("ontology-v1");
    expect(container.querySelector(".object-history-event__details")).toBeNull();

    const oldVersionToggle = events[1]?.querySelector<HTMLButtonElement>('button[aria-expanded="false"]');
    act(() => oldVersionToggle?.click());

    expect(events[1]?.querySelector(".object-history-event__details")?.textContent).toContain("ontology-v1-hash");
    expect(events[1]?.querySelector(".object-history-event__details")?.textContent).toContain("Restoring stages this version");
    const restoreButton = Array.from(events[1]?.querySelectorAll("button") ?? [])
      .find((button) => button.textContent === "Restore object type");
    act(() => restoreButton?.click());
    expect(container.querySelector('[role="dialog"]')?.textContent).toContain("Restore this object type?");
  });
});

function versionsResponse(): OntologyVersionsResponse {
  return {
    ok: true,
    kind: "ontology_versions",
    generatedAt: "2026-08-24T00:00:00.000Z",
    versions: [
      version("ontology-v1", "superseded", "2026-08-22T00:00:00.000Z"),
      version("ontology-v2", "active", "2026-08-23T00:00:00.000Z")
    ]
  };
}

function version(
  versionId: string,
  state: "active" | "superseded",
  publishedAt: string
): OntologyVersionsResponse["versions"][number] {
  return {
    versionId,
    state,
    registryBaseVersion: "registry-v1",
    contentHash: `${versionId}-hash`,
    workingStateId: `${versionId}-working-state`,
    workingStateRevision: 1,
    publishedAt,
    publishedBy: "user-admin",
    affectedResources: [{ kind: "object_type", id: "Asset", label: "Asset" }],
    definitionCount: 1,
    sourceMappingIds: [],
    changeSet: {}
  };
}
