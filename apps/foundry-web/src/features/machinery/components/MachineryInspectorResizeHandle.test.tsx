// @vitest-environment happy-dom

import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  MachineryInspectorResizeHandle,
  machineryInspectorMaximumWidth,
} from "./MachineryInspectorResizeHandle";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root | undefined;
let container: HTMLDivElement | undefined;

afterEach(() => {
  if (root) act(() => root?.unmount());
  container?.remove();
  root = undefined;
  container = undefined;
});

describe("MachineryInspectorResizeHandle", () => {
  it("protects the graph minimum width in persistent multi-panel layouts", () => {
    expect(machineryInspectorMaximumWidth(1280, false)).toBe(560);
    expect(machineryInspectorMaximumWidth(1321, false)).toBe(481);
    expect(machineryInspectorMaximumWidth(1700, true)).toBe(560);
    expect(machineryInspectorMaximumWidth(1800, true)).toBe(560);
  });

  it("resizes from the inspector's left edge and supports keyboard adjustment", () => {
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    const onResize = vi.fn();
    const onReset = vi.fn();
    act(() => root?.render(
      <MachineryInspectorResizeHandle
        label="Resize process details"
        maximumWidth={560}
        minimumWidth={300}
        onResize={onResize}
        onReset={onReset}
        width={360}
      />,
    ));

    const handle = container.querySelector<HTMLDivElement>('[role="separator"]');
    expect(handle?.getAttribute("aria-orientation")).toBe("vertical");
    expect(handle?.getAttribute("aria-valuenow")).toBe("360");
    if (!handle) return;

    act(() => {
      handle.dispatchEvent(new PointerEvent("pointerdown", {
        bubbles: true,
        button: 0,
        clientX: 900,
        pointerId: 7,
      }));
      handle.dispatchEvent(new PointerEvent("pointermove", {
        bubbles: true,
        clientX: 820,
        pointerId: 7,
      }));
      handle.dispatchEvent(new PointerEvent("pointerup", {
        bubbles: true,
        clientX: 820,
        pointerId: 7,
      }));
    });
    expect(onResize).toHaveBeenCalledWith(440);
    expect(handle.classList.contains("is-resizing")).toBe(false);

    act(() => handle.dispatchEvent(new KeyboardEvent("keydown", {
      bubbles: true,
      key: "ArrowLeft",
    })));
    expect(onResize).toHaveBeenLastCalledWith(376);

    act(() => handle.dispatchEvent(new MouseEvent("dblclick", { bubbles: true })));
    expect(onReset).toHaveBeenCalledTimes(1);
  });
});
