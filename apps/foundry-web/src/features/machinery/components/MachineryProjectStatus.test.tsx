// @vitest-environment happy-dom

import { act, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { MachineryProjectBindingStatus } from "../services/machineryProjectClient";
import { MachineryProjectStatus } from "./MachineryProjectStatus";

vi.mock("../../../i18n/context", async () => {
  const { createI18n } = await import("../../../i18n");
  return { useI18n: () => createI18n("en-US") };
});

vi.mock("@blueprintjs/core", async () => {
  const React = await import("react");
  return {
    Callout: ({ children, icon }: { children?: ReactNode; icon?: string }) =>
      React.createElement("div", { "data-icon": icon }, children),
    Icon: ({ icon, size, ...props }: { icon?: string; size?: number } & Record<string, unknown>) =>
      React.createElement("span", { ...props, "data-icon": icon, "data-size": size }),
    Tag: ({ children, minimal: _minimal, round: _round, ...props }: { children?: ReactNode } & Record<string, unknown>) =>
      React.createElement("span", props, children),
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

describe("MachineryProjectStatus", () => {
  it("uses aligned resource icons while tags communicate binding readiness", () => {
    const status: MachineryProjectBindingStatus = {
      processBindings: [{ id: "process", label: "Port call", detail: "PortCall.status", ready: true }],
      logBindings: [{ id: "log", label: "Port call log", detail: "Missing timestamp", ready: false }],
      linkBindings: [],
      actionBindings: [],
      dataBindingsReady: false,
      actionBindingsReady: false,
      issues: [],
    };
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);

    act(() => root?.render(<MachineryProjectStatus status={status} />));

    expect(container.querySelector(
      '.machinery-binding-status-heading-icon [data-icon="link"][data-size="14"]',
    )).not.toBeNull();
    expect(container.querySelector(
      '.machinery-binding-row-icon.is-ready [data-icon="cube"][data-size="13"]',
    )).not.toBeNull();
    expect(container.querySelector(
      '.machinery-binding-row-icon.has-issue [data-icon="database"][data-size="13"]',
    )).not.toBeNull();
    expect(container.querySelector(
      '.machinery-binding-row-icon.has-issue [data-icon="play"][data-size="13"]',
    )).not.toBeNull();
    expect(container.querySelectorAll(".machinery-binding-row-tag")).toHaveLength(3);
  });
});
