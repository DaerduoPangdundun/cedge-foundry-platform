// @vitest-environment happy-dom

import { act, type ButtonHTMLAttributes, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  MachineryGraphViewport,
  machineryShowsMetricCards,
} from "./MachineryGraphViewport";

vi.mock("../../../i18n/context", async () => {
  const { createI18n } = await import("../../../i18n");
  return { useI18n: () => createI18n("en-US") };
});

vi.mock("@blueprintjs/core", async () => {
  const React = await import("react");
  return {
    Button: ({
      icon: _icon,
      minimal: _minimal,
      small: _small,
      text,
      ...props
    }: ButtonHTMLAttributes<HTMLButtonElement> & { text?: ReactNode } & Record<string, unknown>) =>
      React.createElement("button", { ...props, type: "button" }, text),
    ButtonGroup: ({
      children,
      minimal: _minimal,
      ...props
    }: { children?: ReactNode } & Record<string, unknown>) =>
      React.createElement("div", props, children),
  };
});

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root | undefined;
let container: HTMLDivElement | undefined;

afterEach(() => {
  if (root) act(() => root?.unmount());
  container?.remove();
  root = undefined;
  container = undefined;
});

describe("MachineryGraphViewport", () => {
  it("cycles zoom while keeping metric cards gated to the official close-up view", () => {
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    act(() => root?.render(
      <MachineryGraphViewport
        initialZoom={0.5}
        renderGraph={(zoom) => <span data-testid="zoom">{zoom.toFixed(2)}</span>}
      />,
    ));

    expect(container.querySelector('[data-testid="zoom"]')?.textContent).toBe("0.50");
    expect(machineryShowsMetricCards(0.5)).toBe(false);
    const zoomIn = container.querySelector<HTMLButtonElement>('button[aria-label="Zoom in"]');
    for (let index = 0; index < 5; index += 1) act(() => zoomIn?.click());
    expect(container.querySelector('[data-testid="zoom"]')?.textContent).toBe("1.25");
    expect(machineryShowsMetricCards(1)).toBe(false);
    expect(machineryShowsMetricCards(1.2)).toBe(true);
    expect(container.querySelector(".machinery-graph-zoom-value")?.textContent).toBe("125%");
    expect(container.querySelector<HTMLButtonElement>('button[aria-label="Fit graph"]')?.title).toBe("Fit graph");
    const toolbarButtons = [...container.querySelectorAll(".machinery-graph-zoom-controls button")];
    expect(toolbarButtons.map((button) => button.getAttribute("aria-label"))).toEqual([
      "Zoom out",
      "Zoom in",
      "Fit graph",
      "Open graph fullscreen",
    ]);
    expect(container.querySelector(".machinery-graph-zoom-controls")?.getAttribute("role")).toBe("toolbar");
    expect(container.querySelector(".machinery-graph-controls-layer .machinery-graph-zoom-controls")).not.toBeNull();
  });

  it("sizes the scaled surface from the rendered graph bounds", () => {
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    act(() => root?.render(
      <MachineryGraphViewport
        canvasHeight={940}
        canvasWidth={3320}
        renderGraph={() => <span>graph</span>}
      />,
    ));

    const bounds = container.querySelector<HTMLElement>(".machinery-graph-scaled-bounds");
    const content = container.querySelector<HTMLElement>(".machinery-graph-scaled-content");
    expect(bounds?.style.width).toBe("3320px");
    expect(bounds?.style.height).toBe("940px");
    expect(bounds?.style.getPropertyValue("--machinery-grid-size")).toBe("20px");
    expect(content?.style.width).toBe("3320px");
    expect(content?.style.height).toBe("940px");
  });

  it("zooms with the wheel around the pointer position", () => {
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    act(() => root?.render(
      <MachineryGraphViewport
        initialZoom={0.5}
        renderGraph={(zoom) => <span data-testid="zoom">{zoom.toFixed(2)}</span>}
      />,
    ));

    const viewport = container.querySelector<HTMLDivElement>(".machinery-graph-viewport");
    expect(viewport).not.toBeNull();
    if (!viewport) return;
    viewport.scrollLeft = 240;
    viewport.scrollTop = 120;
    const wheel = new WheelEvent("wheel", {
      bubbles: true,
      cancelable: true,
      clientX: 100,
      clientY: 80,
      deltaY: -100,
    });
    act(() => viewport.dispatchEvent(wheel));

    expect(wheel.defaultPrevented).toBe(true);
    expect(container.querySelector('[data-testid="zoom"]')?.textContent).toBe("0.61");
    expect(viewport.scrollLeft).toBeGreaterThan(240);
    expect(viewport.scrollTop).toBeGreaterThan(120);
  });

  it("pans by dragging blank canvas without hijacking interactive nodes", () => {
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    act(() => root?.render(
      <MachineryGraphViewport
        renderGraph={() => <button type="button">State-like control</button>}
      />,
    ));

    const viewport = container.querySelector<HTMLDivElement>(".machinery-graph-viewport");
    const blankCanvas = container.querySelector<HTMLDivElement>(".machinery-graph-scaled-bounds");
    const control = container.querySelector<HTMLButtonElement>(".machinery-graph-scaled-content button");
    expect(viewport).not.toBeNull();
    expect(blankCanvas).not.toBeNull();
    if (!viewport || !blankCanvas || !control) return;
    viewport.scrollLeft = 300;
    viewport.scrollTop = 200;

    const panStart = new PointerEvent("pointerdown", {
        bubbles: true,
        button: 0,
        cancelable: true,
        clientX: 100,
        clientY: 80,
        pointerId: 1,
      });
    act(() => {
      blankCanvas.dispatchEvent(panStart);
      blankCanvas.dispatchEvent(new PointerEvent("pointermove", {
        bubbles: true,
        clientX: 60,
        clientY: 40,
        pointerId: 1,
      }));
      blankCanvas.dispatchEvent(new PointerEvent("pointerup", {
        bubbles: true,
        clientX: 60,
        clientY: 40,
        pointerId: 1,
      }));
    });

    expect(viewport.scrollLeft).toBe(340);
    expect(viewport.scrollTop).toBe(240);
    expect(viewport.classList.contains("is-panning")).toBe(false);
    expect(panStart.defaultPrevented).toBe(true);

    act(() => {
      control.dispatchEvent(new PointerEvent("pointerdown", {
        bubbles: true,
        button: 0,
        clientX: 100,
        clientY: 80,
        pointerId: 2,
      }));
      control.dispatchEvent(new PointerEvent("pointermove", {
        bubbles: true,
        clientX: 40,
        clientY: 20,
        pointerId: 2,
      }));
    });
    expect(viewport.scrollLeft).toBe(340);
    expect(viewport.scrollTop).toBe(240);
  });

  it("fits the initial graph to the measured viewport when requested", () => {
    const originalWidth = Object.getOwnPropertyDescriptor(HTMLElement.prototype, "clientWidth");
    const originalHeight = Object.getOwnPropertyDescriptor(HTMLElement.prototype, "clientHeight");
    Object.defineProperty(HTMLElement.prototype, "clientWidth", {
      configurable: true,
      get() { return this.classList.contains("machinery-graph-viewport") ? 720 : 0; },
    });
    Object.defineProperty(HTMLElement.prototype, "clientHeight", {
      configurable: true,
      get() { return this.classList.contains("machinery-graph-viewport") ? 400 : 0; },
    });
    try {
      container = document.createElement("div");
      document.body.appendChild(container);
      root = createRoot(container);
      act(() => root?.render(
        <MachineryGraphViewport
          fitOnMount
          initialZoom={0.5}
          renderGraph={(zoom) => <span data-testid="zoom">{zoom.toFixed(2)}</span>}
        />,
      ));

      expect(container.querySelector('[data-testid="zoom"]')?.textContent).toBe("0.30");
      act(() => container?.querySelector<HTMLButtonElement>('button[aria-label="Zoom in"]')?.click());
      expect(container.querySelector('[data-testid="zoom"]')?.textContent).toBe("0.45");
      act(() => root?.render(
        <MachineryGraphViewport
          canvasWidth={3200}
          fitOnMount
          initialZoom={0.5}
          renderGraph={(zoom) => <span data-testid="zoom">{zoom.toFixed(2)}</span>}
        />,
      ));
      expect(container.querySelector('[data-testid="zoom"]')?.textContent).toBe("0.45");
    } finally {
      if (originalWidth) Object.defineProperty(HTMLElement.prototype, "clientWidth", originalWidth);
      else delete (HTMLElement.prototype as unknown as { clientWidth?: number }).clientWidth;
      if (originalHeight) Object.defineProperty(HTMLElement.prototype, "clientHeight", originalHeight);
      else delete (HTMLElement.prototype as unknown as { clientHeight?: number }).clientHeight;
    }
  });

  it("keeps a readable authoring zoom while preserving explicit fit-to-overview", () => {
    const originalWidth = Object.getOwnPropertyDescriptor(HTMLElement.prototype, "clientWidth");
    const originalHeight = Object.getOwnPropertyDescriptor(HTMLElement.prototype, "clientHeight");
    Object.defineProperty(HTMLElement.prototype, "clientWidth", {
      configurable: true,
      get() { return this.classList.contains("machinery-graph-viewport") ? 720 : 0; },
    });
    Object.defineProperty(HTMLElement.prototype, "clientHeight", {
      configurable: true,
      get() { return this.classList.contains("machinery-graph-viewport") ? 400 : 0; },
    });
    try {
      container = document.createElement("div");
      document.body.appendChild(container);
      root = createRoot(container);
      act(() => root?.render(
        <MachineryGraphViewport
          canvasHeight={800}
          canvasWidth={3200}
          fitOnMount
          fitOnMountMinimumZoom={0.85}
          renderGraph={(zoom) => <span data-testid="zoom">{zoom.toFixed(2)}</span>}
        />,
      ));

      expect(container.querySelector('[data-testid="zoom"]')?.textContent).toBe("0.85");
      act(() => container?.querySelector<HTMLButtonElement>('button[aria-label="Fit graph"]')?.click());
      expect(container.querySelector('[data-testid="zoom"]')?.textContent).toBe("0.30");
    } finally {
      if (originalWidth) Object.defineProperty(HTMLElement.prototype, "clientWidth", originalWidth);
      else delete (HTMLElement.prototype as unknown as { clientWidth?: number }).clientWidth;
      if (originalHeight) Object.defineProperty(HTMLElement.prototype, "clientHeight", originalHeight);
      else delete (HTMLElement.prototype as unknown as { clientHeight?: number }).clientHeight;
    }
  });

  it("enters and exits fullscreen without losing the graph viewport state", async () => {
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    act(() => root?.render(
      <MachineryGraphViewport
        renderGraph={(zoom) => <span data-testid="zoom">{zoom.toFixed(2)}</span>}
      />,
    ));

    const viewport = container.querySelector<HTMLDivElement>(".machinery-graph-viewport");
    expect(viewport).not.toBeNull();
    let fullscreenElement: Element | null = null;
    const fullscreenElementDescriptor = Object.getOwnPropertyDescriptor(document, "fullscreenElement");
    const exitFullscreenDescriptor = Object.getOwnPropertyDescriptor(document, "exitFullscreen");
    Object.defineProperty(document, "fullscreenElement", {
      configurable: true,
      get: () => fullscreenElement,
    });
    const requestFullscreen = vi.fn(async () => {
      fullscreenElement = viewport;
      document.dispatchEvent(new Event("fullscreenchange"));
    });
    Object.defineProperty(viewport, "requestFullscreen", {
      configurable: true,
      value: requestFullscreen,
    });
    const exitFullscreen = vi.fn(async () => {
      fullscreenElement = null;
      document.dispatchEvent(new Event("fullscreenchange"));
    });
    Object.defineProperty(document, "exitFullscreen", {
      configurable: true,
      value: exitFullscreen,
    });

    const enter = container.querySelector<HTMLButtonElement>(
      '[aria-label="Open graph fullscreen"]',
    );
    await act(async () => enter?.click());
    expect(requestFullscreen).toHaveBeenCalledTimes(1);
    expect(container.querySelector('[aria-label="Exit graph fullscreen"]')).not.toBeNull();

    const exit = container.querySelector<HTMLButtonElement>(
      '[aria-label="Exit graph fullscreen"]',
    );
    await act(async () => exit?.click());
    expect(exitFullscreen).toHaveBeenCalledTimes(1);
    expect(container.querySelector('[aria-label="Open graph fullscreen"]')).not.toBeNull();
    expect(container.querySelector('[data-testid="zoom"]')?.textContent).toBe("1.00");

    if (fullscreenElementDescriptor) Object.defineProperty(document, "fullscreenElement", fullscreenElementDescriptor);
    else delete (document as unknown as { fullscreenElement?: Element | null }).fullscreenElement;
    if (exitFullscreenDescriptor) Object.defineProperty(document, "exitFullscreen", exitFullscreenDescriptor);
    else delete (document as unknown as { exitFullscreen?: () => Promise<void> }).exitFullscreen;
  });
});
