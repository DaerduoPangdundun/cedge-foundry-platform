// @vitest-environment happy-dom

import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { I18nApi } from "../../../i18n";
import { useProjectCreateMenuController } from "./useProjectCreateMenuController";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const mountedRoots: Root[] = [];
const i18n = { t: (key: string) => key } as I18nApi;

afterEach(() => {
  for (const root of mountedRoots.splice(0)) {
    act(() => root.unmount());
  }
});

describe("useProjectCreateMenuController", () => {
  it("opens the real project resource menu with Shift+N", () => {
    const refreshResourceTypes = vi.fn();
    let controller!: ReturnType<typeof useProjectCreateMenuController>;
    mountController((value) => { controller = value; }, refreshResourceTypes);

    act(() => {
      window.dispatchEvent(new KeyboardEvent("keydown", { key: "N", shiftKey: true }));
    });

    expect(controller.newResourceOpen).toBe(true);
    expect(controller.newResourceAnchor).toBe("toolbar");
    expect(refreshResourceTypes).toHaveBeenCalledTimes(1);
  });

  it("does not steal Shift+N while the user is typing", () => {
    const refreshResourceTypes = vi.fn();
    let controller!: ReturnType<typeof useProjectCreateMenuController>;
    mountController((value) => { controller = value; }, refreshResourceTypes);
    const input = document.createElement("input");
    document.body.append(input);

    act(() => {
      input.dispatchEvent(new KeyboardEvent("keydown", { bubbles: true, key: "N", shiftKey: true }));
    });

    expect(controller.newResourceOpen).toBe(false);
    expect(refreshResourceTypes).not.toHaveBeenCalled();
    input.remove();
  });
});

function mountController(
  onValue: (value: ReturnType<typeof useProjectCreateMenuController>) => void,
  onRefreshResourceTypes: () => void
) {
  const host = document.createElement("div");
  const root = createRoot(host);
  mountedRoots.push(root);
  act(() => {
    root.render(
      <Hook
        onRefreshResourceTypes={onRefreshResourceTypes}
        onValue={onValue}
      />
    );
  });
}

function Hook({
  onRefreshResourceTypes,
  onValue
}: {
  onRefreshResourceTypes: () => void;
  onValue: (value: ReturnType<typeof useProjectCreateMenuController>) => void;
}) {
  onValue(useProjectCreateMenuController({
    i18n,
    keyboardShortcutEnabled: true,
    onNewResource: vi.fn(),
    onRefreshResourceTypes,
    resourceTypeItems: []
  }));
  return null;
}
