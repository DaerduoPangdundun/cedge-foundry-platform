// @ts-nocheck -- restored legacy Workshop UI baseline; migrate to canonical contracts before activation.
// @vitest-environment happy-dom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createI18n } from "../../../i18n";
import { I18nProvider } from "../../../i18n/context";
import { WorkshopPageBar } from "./WorkshopPageBar";

describe("WorkshopPageBar", () => {
  const mounted: Array<ReturnType<typeof createRoot>> = [];

  afterEach(() => {
    mounted.splice(0).forEach((root) => act(() => root.unmount()));
    document.body.innerHTML = "";
  });

  it("switches pages and exposes governed page editing controls", () => {
    const onAddPage = vi.fn();
    const onPageChange = vi.fn();
    const onRemovePage = vi.fn();
    const container = document.createElement("div");
    document.body.append(container);
    const root = createRoot(container);
    mounted.push(root);

    act(() => root.render(
      <I18nProvider value={createI18n("en-US")}>
        <WorkshopPageBar
          activePageId="overview"
          pages={[
            { id: "overview", title: "Integrated overview" },
            { id: "decision", title: "Decision lab" }
          ]}
          onAddPage={onAddPage}
          onPageChange={onPageChange}
          onRemovePage={onRemovePage}
          onRenamePage={vi.fn()}
        />
      </I18nProvider>
    ));

    const buttons = [...container.querySelectorAll("button")];
    act(() => buttons.find((button) => button.textContent === "Decision lab")?.click());
    act(() => container.querySelector<HTMLButtonElement>('[aria-label="Add page"]')?.click());
    act(() => container.querySelector<HTMLButtonElement>('[aria-label="Remove page"]')?.click());
    expect(onRemovePage).not.toHaveBeenCalled();
    const confirmRemove = [...document.querySelectorAll("button")].find((button) => button.textContent === "Remove page");
    act(() => confirmRemove?.click());

    expect(onPageChange).toHaveBeenCalledWith("decision");
    expect(onAddPage).toHaveBeenCalledOnce();
    expect(onRemovePage).toHaveBeenCalledWith("overview");
  });

  it("keeps page management in the builder panel and protects the only page", () => {
    const container = document.createElement("div");
    document.body.append(container);
    const root = createRoot(container);
    mounted.push(root);

    act(() => root.render(
      <I18nProvider value={createI18n("en-US")}>
        <WorkshopPageBar
          activePageId="overview"
          pages={[{ id: "overview", title: "Integrated overview" }]}
          onAddPage={vi.fn()}
          onPageChange={vi.fn()}
          onRemovePage={vi.fn()}
          onRenamePage={vi.fn()}
        />
      </I18nProvider>
    ));

    expect(container.textContent).toContain("Integrated overview");
    expect(container.querySelector('[aria-label="Add page"]')).not.toBeNull();
    expect(container.querySelector<HTMLButtonElement>('[aria-label="Remove page"]')?.disabled).toBe(true);
  });
});
