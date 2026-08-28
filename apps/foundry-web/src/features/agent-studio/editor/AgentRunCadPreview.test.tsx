// @vitest-environment happy-dom

import { act } from "react";
import type { HTMLAttributes, ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { gzipSync } from "node:zlib";
import { createI18n } from "../../../i18n";
import type { I18nApi } from "../../../i18n/core";
import { I18nProvider } from "../../../i18n/context";
import type { CadPreviewArtifact } from "./AgentRunToolResultModel";
import { AgentRunCadPreview } from "./AgentRunCadPreview";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

vi.mock("@blueprintjs/core", async () => {
  function Button(
    props: HTMLAttributes<HTMLButtonElement> & {
      loading?: boolean;
      minimal?: boolean;
      small?: boolean;
      text?: ReactNode;
      icon?: string;
    }
  ) {
    const { loading: _loading, minimal: _minimal, small: _small, text, icon, children, ...buttonProps } = props;
    return (
      <button {...buttonProps}>
        {icon ? <span>{icon}</span> : null}
        {text ?? children}
      </button>
    );
  }
  function Icon({ icon }: { icon: string }) {
    return <span>{icon}</span>;
  }
  function Checkbox(
    props: HTMLAttributes<HTMLInputElement> & {
      checked?: boolean;
      label?: ReactNode;
      onChange?: (event: { target: { checked: boolean } }) => void;
    }
  ) {
    const { label, onChange: _onChange, ...inputProps } = props;
    return (
      <label>
        <input type="checkbox" {...inputProps} onChange={(event) => props.onChange?.(event)} />
        {label}
      </label>
    );
  }
  return { Button, Icon, Checkbox };
});

const mountedRoots: Array<{ root: Root; container: HTMLDivElement }> = [];

afterEach(() => {
  for (const { root, container } of mountedRoots.splice(0)) {
    act(() => root.unmount());
    container.remove();
  }
});

type SceneEntity = [string, string, number, number, unknown[]];
type SceneBlock = [string, string, [number, number], SceneEntity[]];

function gzipScene(scene: Record<string, unknown>): string {
  return gzipSync(JSON.stringify(scene), { level: 9 }).toString("base64");
}

function sceneWithInserts(): Record<string, unknown> {
  const leaf: SceneEntity[] = [["h-leaf", "LINE", 2, 7, ["L", 200, 200, 220, 220]]];
  const nested: SceneBlock[] = [["b-nested", "nested", [0, 0], [["h-in", "LINE", 1, 7, ["L", -5, -5, 5, 5]]]]];
  return {
    version: "cad-scene.v1",
    drawingId: "cad-drawing:test",
    sha256: "a".repeat(64),
    fileName: "floor.dwg",
    relativePath: "drawings/floor.dwg",
    layers: ["WALL", "FIRE", "EQUIP"],
    model: [
      ["h-line", "LINE", 0, 7, ["L", 0, 0, 100, 0]] as SceneEntity,
      ["h-circle", "CIRCLE", 1, 3, ["C", 50, 50, 20]] as SceneEntity,
      ["h-insert", "INSERT", 0, 7, ["I", "b-nested", 300, 300, 1, 1, 0, 1, 1, 0, 0]] as SceneEntity
    ] as SceneEntity[],
    blocks: [
      ["b-nested", "nested", [0, 0], nested[0]![3]] as SceneBlock,
      ["b-leaf", "leaf", [0, 0], leaf] as SceneBlock
    ]
  };
}

function artifact(data: string): CadPreviewArtifact {
  return {
    kind: "cad_scene",
    version: "cad-scene.v1",
    encoding: "gzip+base64",
    data,
    drawingId: "cad-drawing:test",
    drawingSourceSha256: "a".repeat(64),
    fileName: "floor.dwg",
    relativePath: "drawings/floor.dwg",
    modelEntityCount: 3,
    reachableEntityCount: 4,
    layerCount: 3,
    blockCount: 2,
    compressedBytes: data.length,
    uncompressedBytes: 256,
    complete: true
  };
}

function renderPreview(preview: CadPreviewArtifact): HTMLDivElement {
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  mountedRoots.push({ root, container });
  const i18n: I18nApi = createI18n("en-US");
  act(() => {
    root.render(
      <I18nProvider value={i18n}>
        <AgentRunCadPreview preview={preview} />
      </I18nProvider>
    );
  });
  return container;
}

function interactionEvent(type: string, values: Record<string, number>): Event {
  const event = new Event(type, { bubbles: true, cancelable: true });
  for (const [name, value] of Object.entries(values)) Object.defineProperty(event, name, { value });
  return event;
}

async function settle() {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 120));
  });
}

describe("AgentRunCadPreview", () => {
  it("shows a loading placeholder before the scene decodes", () => {
    const container = renderPreview(artifact(gzipScene(sceneWithInserts())));
    expect(container.textContent).toContain("Loading CAD scene");
  });

  it("renders the governed scene header, summary, and source digest", async () => {
    const container = renderPreview(artifact(gzipScene(sceneWithInserts())));
    await settle();
    const text = container.textContent ?? "";
    expect(text).toContain("drawings/floor.dwg");
    expect(text).toContain("complete scene");
    expect(text).toContain("4");
    expect(text).toContain("a".repeat(64));
    expect(container.querySelector("[aria-label='CAD vector canvas']")).not.toBeNull();
    expect(container.textContent).not.toContain("Loading CAD scene");
  });

  it("reports protocol violations instead of rendering an untrusted scene", async () => {
    const broken = gzipScene({ ...sceneWithInserts(), version: "cad-scene.v9" });
    const container = renderPreview(artifact(broken));
    await settle();
    expect(container.textContent).toContain("Unsupported CAD scene protocol.");
    expect(container.querySelector("[aria-label='CAD vector canvas']")).toBeNull();
  });

  it("expands into a modal viewer with the full layer list and closes again", async () => {
    const container = renderPreview(artifact(gzipScene(sceneWithInserts())));
    await settle();
    const expand = Array.from(container.querySelectorAll("button")).find((button) =>
      button.textContent?.includes("Expand drawing")
    );
    expect(expand).toBeDefined();
    act(() => {
      expand!.click();
    });
    const dialog = container.querySelector("[role='dialog']");
    expect(dialog).not.toBeNull();
    expect((dialog?.textContent ?? "").includes("Layers")).toBe(true);
    const checkboxes = Array.from(dialog?.querySelectorAll("input[type='checkbox']") ?? []);
    expect(checkboxes.map((box) => (box as HTMLInputElement).checked)).toEqual([true, true, true]);
    const close = Array.from(dialog?.querySelectorAll("button") ?? []).find(
      (button) => button.getAttribute("aria-label") === "Close" || button.textContent === "Close"
    );
    expect(close).toBeDefined();
    act(() => {
      close!.click();
    });
    expect(container.querySelector("[role='dialog']")).toBeNull();
  });

  it("keeps the compact viewer free of the layer sidebar", async () => {
    const container = renderPreview(artifact(gzipScene(sceneWithInserts())));
    await settle();
    expect(container.querySelectorAll("input[type='checkbox']").length).toBe(0);
  });

  it("presents wheel zoom immediately before the deferred vector redraw", async () => {
    const container = renderPreview(artifact(gzipScene(sceneWithInserts())));
    await settle();
    const canvas = container.querySelector("canvas")!;
    const interaction = container.querySelector<HTMLElement>("[aria-label='CAD vector interaction surface']")!;
    const initialTransform = canvas.style.transform;
    const initialPresentationScale = Number(canvas.dataset.presentationScale);
    const wheel = interactionEvent("wheel", {
      deltaY: -120,
      deltaMode: 0,
      clientX: 120,
      clientY: 80
    });
    act(() => interaction.dispatchEvent(wheel));
    expect(wheel.defaultPrevented).toBe(true);
    expect(canvas.dataset.interaction).toBe("wheel");
    expect(Number(canvas.dataset.presentationScale)).toBeGreaterThan(initialPresentationScale);
    expect(canvas.style.transform).not.toBe(initialTransform);
    expect(canvas.style.transform).toContain("translate3d(");
  });

  it("presents pointer panning without waiting for a React redraw", async () => {
    const container = renderPreview(artifact(gzipScene(sceneWithInserts())));
    await settle();
    const canvas = container.querySelector("canvas")!;
    const interaction = container.querySelector<HTMLElement>("[aria-label='CAD vector interaction surface']")!;
    const initialTransform = canvas.style.transform;
    interaction.setPointerCapture = vi.fn();
    act(() => {
      interaction.dispatchEvent(interactionEvent("pointerdown", { pointerId: 1, clientX: 50, clientY: 60 }));
      interaction.dispatchEvent(interactionEvent("pointermove", { pointerId: 1, clientX: 92, clientY: 88 }));
    });
    expect(canvas.dataset.interaction).toBe("pan");
    expect(canvas.style.transform).not.toBe(initialTransform);
    expect(canvas.style.transform).toContain("translate3d(");
  });
});
