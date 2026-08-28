// @vitest-environment happy-dom

import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createI18n } from "../../i18n";
import { I18nProvider } from "../../i18n/context";
import type { ObjectType, Selection } from "../../shared/types";
import { ObjectPreviewDock } from "./ObjectPreviewDock";

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const apiGetMock = vi.hoisted(() => vi.fn());

vi.mock("../../shared/api", () => ({
  apiGet: apiGetMock
}));

vi.mock("@blueprintjs/core", async () => {
  const React = await vi.importActual<typeof import("react")>("react");
  return {
    Button: ({ children, active: _active, icon: _icon, minimal: _minimal, rightIcon: _rightIcon, ...props }: React.ButtonHTMLAttributes<HTMLButtonElement> & Record<string, unknown>) =>
      React.createElement("button", props, children),
    HTMLTable: ({ children, ...props }: React.TableHTMLAttributes<HTMLTableElement>) =>
      React.createElement("table", props, children),
    Icon: ({ icon }: { icon: string }) => React.createElement("span", { "data-icon": icon }),
    InputGroup: ({ leftIcon: _leftIcon, small: _small, ...props }: React.InputHTMLAttributes<HTMLInputElement> & Record<string, unknown>) =>
      React.createElement("input", props),
    Tag: ({ children }: { children?: React.ReactNode }) => React.createElement("span", { className: "bp5-tag" }, children)
  };
});

const mountedRoots: Array<{ container: HTMLDivElement; root: Root }> = [];

afterEach(() => {
  for (const { container, root } of mountedRoots.splice(0)) {
    act(() => root.unmount());
    container.remove();
  }
  apiGetMock.mockReset();
  vi.useRealTimers();
});

describe("ObjectPreviewDock", () => {
  it("loads preview rows from current project object records", async () => {
    apiGetMock.mockResolvedValue({
      ok: true,
      kind: "object_query",
      generatedAt: "2026-06-21T00:00:00.000Z",
      objectTypeId: "Monster",
      total: 1,
      items: [{
        objectTypeId: "Monster",
        objectId: "M4",
        displayName: "Swamp Thing",
        properties: {
          "Monster Id": "M4",
          Name: "Swamp Thing",
          Type: "swamp creature"
        }
      }],
      page: { limit: 8, nextCursor: null }
    });

    const container = renderDock({ projectId: "official-demo-project" });
    await flushEffects();
    expandDock(container);

    expect(apiGetMock).toHaveBeenCalledWith(
      "/api/objects?objectTypeId=Monster&projectId=official-demo-project&limit=8",
      { signal: expect.any(AbortSignal) }
    );
    expect(container.textContent).toContain("Swamp Thing");
    expect(container.textContent).toContain("swamp creature");
    expect(container.textContent).not.toContain("Hardcoded Sample");
  });

  it("does not synthesize sample rows without a project scope", async () => {
    const container = renderDock({ projectId: null });
    await flushEffects();
    expandDock(container);

    expect(apiGetMock).not.toHaveBeenCalled();
    expect(container.textContent).not.toContain("Hardcoded Sample");
    expect(container.textContent).toContain("No preview objects loaded.");
  });

  it("starts collapsed so empty and populated previews stay tucked away", async () => {
    apiGetMock.mockResolvedValue({
      ok: true,
      kind: "object_query",
      generatedAt: "2026-06-21T00:00:00.000Z",
      objectTypeId: "Monster",
      total: 1,
      items: [{
        objectTypeId: "Monster",
        objectId: "M4",
        displayName: "Swamp Thing",
        properties: {
          "Monster Id": "M4",
          Name: "Swamp Thing",
          Type: "swamp creature"
        }
      }],
      page: { limit: 8, nextCursor: null }
    });

    const container = renderDock({ projectId: "official-demo-project" });
    await flushEffects();

    expect(container.querySelector(".object-preview-dock")?.className).toContain("is-collapsed");
    expect(container.textContent).toContain("Monster");
    expect(container.textContent).toContain("Preview objects");
    expect(container.textContent).toContain("Preview table");
    expect(container.textContent).not.toContain("Swamp Thing");
    expect(container.textContent).not.toContain("No preview objects loaded.");
  });

  it("renders fixed object and table modes as status labels instead of fake buttons", async () => {
    apiGetMock.mockResolvedValue({ items: [], total: 0, page: { limit: 8, nextCursor: null } });
    const container = renderDock({ projectId: "official-demo-project" });
    await flushEffects();

    const modeLabels = Array.from(container.querySelectorAll(".preview-mode-label"))
      .map((label) => label.textContent);
    expect(modeLabels).toEqual(["Preview objects", "Preview table"]);
    expect(Array.from(container.querySelectorAll("button")).some((button) =>
      button.textContent === "Preview objects" || button.textContent === "Preview table"
    )).toBe(false);
  });

  it("searches object records through the project-scoped API and shows the live total", async () => {
    vi.useFakeTimers();
    apiGetMock
      .mockResolvedValueOnce({ items: [], total: 5398, page: { limit: 8, nextCursor: null } })
      .mockResolvedValueOnce({
        total: 1,
        items: [{
          objectTypeId: "Monster",
          objectId: "d_source:1",
          displayName: "1995-01",
          properties: { "Monster Id": "d_source:1", Name: "1995-01", Type: "official" }
        }],
        page: { limit: 8, nextCursor: null }
      });

    const container = renderDock({ projectId: "official-demo-project" });
    await flushEffects();
    expect(container.textContent).toContain("5,398");

    const searchButton = container.querySelector('button[aria-label="Search preview rows"]');
    expect(searchButton).not.toBeNull();
    act(() => searchButton?.dispatchEvent(new MouseEvent("click", { bubbles: true })));
    const input = container.querySelector('input[aria-label="Search preview rows"]') as HTMLInputElement | null;
    expect(input).not.toBeNull();
    await act(async () => {
      if (input) {
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(input, "d_source:1");
        input.dispatchEvent(new Event("input", { bubbles: true }));
      }
      await vi.advanceTimersByTimeAsync(150);
    });

    expect(apiGetMock).toHaveBeenLastCalledWith(
      "/api/objects?objectTypeId=Monster&projectId=official-demo-project&limit=8&q=d_source%3A1",
      { signal: expect.any(AbortSignal) }
    );
  });

  it("labels paged object totals as lower bounds", async () => {
    apiGetMock.mockResolvedValue({
      items: [],
      total: 9,
      totalMode: "lower_bound",
      page: { limit: 8, nextCursor: "next-page" }
    });
    const container = renderDock({ projectId: "official-demo-project" });
    await flushEffects();
    expect(container.textContent).toContain("≥9");
  });
});

function renderDock({ projectId }: { projectId?: string | null }): HTMLDivElement {
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  mountedRoots.push({ container, root });
  act(() => {
    root.render(
      <I18nProvider value={createI18n("en-US")}>
        <ObjectPreviewDock
          objectType={monsterObjectType}
          projectId={projectId}
          section="ontology"
          onSelect={vi.fn<(selection: Selection) => void>()}
        />
      </I18nProvider>
    );
  });
  return container;
}

async function flushEffects(): Promise<void> {
  await act(async () => {
    await Promise.resolve();
  });
}

function expandDock(container: HTMLDivElement): void {
  const buttons = Array.from(container.querySelectorAll("button"));
  const expandButton = buttons.at(-1);
  if (!expandButton) throw new Error("Expected preview dock expand button.");
  act(() => {
    expandButton.click();
  });
}

const monsterObjectType: ObjectType = {
  id: "Monster",
  name: "Monster",
  label: "Monster",
  description: "Project monster records",
  category: "demo",
  primaryKey: "Monster Id",
  displayField: "Name",
  dataSources: ["project-monsters"],
  properties: [
    { id: "Monster Id", label: "Monster Id", type: "string", required: true },
    { id: "Name", label: "Name", type: "string" },
    { id: "Type", label: "Type", type: "string" }
  ],
  tools: [],
  sampleIds: ["Hardcoded Sample"]
};
