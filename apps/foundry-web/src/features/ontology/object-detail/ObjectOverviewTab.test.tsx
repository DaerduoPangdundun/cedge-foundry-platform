// @vitest-environment happy-dom

import { act } from "react";
import type { ButtonHTMLAttributes, HTMLAttributes, ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createI18n } from "../../../i18n";
import type { LinkType, ObjectType, QueryPattern } from "../../../shared/types";
import { ObjectOverviewTab } from "./ObjectOverviewTab";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

vi.mock("@blueprintjs/core", async () => {
  const React = await import("react");

  function Button({ children, onClick, text, type, ...props }: ButtonHTMLAttributes<HTMLButtonElement> & { text?: ReactNode }) {
    return React.createElement("button", { ...props, onClick, type: type ?? "button" }, children ?? text);
  }

  function Icon({ icon, ...props }: HTMLAttributes<HTMLSpanElement> & { icon?: string }) {
    return React.createElement("span", { "data-icon": icon, ...props });
  }

  function Callout({ children, title }: { children?: ReactNode; title?: ReactNode }) {
    return React.createElement("div", { role: "status" }, title, children);
  }

  function Spinner() {
    return React.createElement("span", { role: "progressbar" });
  }

  function Tag({ children }: { children?: ReactNode }) {
    return React.createElement("span", null, children);
  }

  function NonIdealState({ description, title }: { description?: ReactNode; title?: ReactNode }) {
    return React.createElement("div", null, title, description);
  }

  return {
    Button,
    Callout,
    Icon,
    Intent: {
      DANGER: "danger",
      NONE: "none",
      PRIMARY: "primary",
      SUCCESS: "success",
      WARNING: "warning"
    },
    NonIdealState,
    Spinner,
    Tag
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

describe("ObjectOverviewTab", () => {
  it("routes the property and action New buttons to real create workflows", () => {
    const onCreateProperty = vi.fn();
    const onCreateAction = vi.fn();
    const onCreateLinkType = vi.fn();
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);

    act(() => {
      root?.render(
        <ObjectOverviewTab
          actionRows={[]}
          approvalActionCount={0}
          backingDatasources={[]}
          configuredProperties={[]}
          displayName="Weather observation"
          generatedActionCount={0}
          i18n={createI18n("en-US")}
          objectType={{
            id: "weather-observation",
            name: "Weather observation",
            properties: []
          } as unknown as ObjectType}
          relatedLinks={[]}
          relatedPatterns={[]}
          requiredPropertyCount={0}
          validationStatus="validated"
          onCreateAction={onCreateAction}
          onCreateLinkType={onCreateLinkType}
          onCreateProperty={onCreateProperty}
          onOpenProperty={vi.fn()}
          onSelect={vi.fn()}
        />
      );
    });

    const newButtons = Array.from(container.querySelectorAll("button"))
      .filter((button) => button.textContent === "New");
    expect(newButtons).toHaveLength(3);

    act(() => newButtons[0]?.click());
    act(() => newButtons[1]?.click());
    act(() => newButtons[2]?.click());

    expect(onCreateProperty).toHaveBeenCalledOnce();
    expect(onCreateAction).toHaveBeenCalledOnce();
    expect(onCreateLinkType).toHaveBeenCalledOnce();
  });

  it("does not present an action without a navigable payload as clickable", () => {
    const onSelect = vi.fn();
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);

    act(() => {
      root?.render(
        <ObjectOverviewTab
          actionRows={[{
            id: "unresolved-action",
            title: "Unresolved action",
            description: "The catalog reference has not resolved.",
            toolboxes: []
          }]}
          approvalActionCount={0}
          backingDatasources={[]}
          configuredProperties={[]}
          displayName="Weather observation"
          generatedActionCount={0}
          i18n={createI18n("en-US")}
          objectType={{
            id: "weather-observation",
            name: "Weather observation",
            properties: []
          } as unknown as ObjectType}
          relatedLinks={[]}
          relatedPatterns={[]}
          requiredPropertyCount={0}
          validationStatus="validated"
          onCreateAction={vi.fn()}
          onCreateLinkType={vi.fn()}
          onCreateProperty={vi.fn()}
          onOpenProperty={vi.fn()}
          onSelect={onSelect}
        />
      );
    });

    const actionButton = Array.from(container.querySelectorAll<HTMLButtonElement>("button"))
      .find((button) => button.textContent?.includes("Unresolved action"));

    expect(actionButton?.disabled).toBe(true);
    act(() => actionButton?.click());
    expect(onSelect).not.toHaveBeenCalled();
  });

  it("distinguishes primary-key and required-property markers", () => {
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);

    act(() => {
      root?.render(
        <ObjectOverviewTab
          actionRows={[]}
          approvalActionCount={0}
          backingDatasources={[]}
          configuredProperties={[
            propertyRow({ id: "observationId", name: "Observation ID", primary: true, required: true }),
            propertyRow({ id: "observedAt", name: "Observed at", primary: false, required: true })
          ]}
          displayName="Weather observation"
          generatedActionCount={0}
          i18n={createI18n("en-US")}
          objectType={{
            id: "weather-observation",
            name: "Weather observation",
            properties: []
          } as unknown as ObjectType}
          relatedLinks={[]}
          relatedPatterns={[]}
          requiredPropertyCount={2}
          validationStatus="validated"
          onCreateAction={vi.fn()}
          onCreateLinkType={vi.fn()}
          onCreateProperty={vi.fn()}
          onOpenProperty={vi.fn()}
          onSelect={vi.fn()}
        />
      );
    });

    const primaryRow = Array.from(container.querySelectorAll(".object-resource-row"))
      .find((row) => row.textContent?.includes("Observation ID"));
    const requiredRow = Array.from(container.querySelectorAll(".object-resource-row"))
      .find((row) => row.textContent?.includes("Observed at"));

    expect(primaryRow?.querySelector('.object-resource-marker[data-icon="key"]')?.getAttribute("title")).toBe("Primary key");
    expect(primaryRow?.querySelector('.object-resource-marker[data-icon="asterisk"]')).toBeNull();
    expect(requiredRow?.querySelector('.object-resource-marker[data-icon="asterisk"]')?.getAttribute("title")).toBe("Required");
    expect(requiredRow?.querySelector('.object-resource-marker[data-icon="key"]')).toBeNull();
  });

  it("renders the current object in the link graph and updates zoom state", () => {
    const onSelect = vi.fn();
    const objectType = {
      id: "WeatherForecast",
      name: "Weather forecast",
      properties: []
    } as unknown as ObjectType;
    const link = {
      id: "forecast-area",
      name: "Forecast area",
      label: { "en-US": "Forecast area" },
      description: {},
      from: objectType.id,
      to: "ForecastArea",
      cardinality: "many_to_one",
      dataSources: [],
      resolverTools: [],
      implemented: true
    } as unknown as LinkType;
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);

    act(() => {
      root?.render(
        <ObjectOverviewTab
          actionRows={[]}
          approvalActionCount={0}
          backingDatasources={[]}
          configuredProperties={[]}
          displayName="Weather forecast"
          generatedActionCount={0}
          i18n={createI18n("en-US")}
          objectType={objectType}
          relatedLinks={[link]}
          relatedPatterns={[]}
          requiredPropertyCount={0}
          validationStatus="validated"
          onCreateAction={vi.fn()}
          onCreateLinkType={vi.fn()}
          onCreateProperty={vi.fn()}
          onOpenProperty={vi.fn()}
          onSelect={onSelect}
        />
      );
    });

    expect(container.querySelector(".object-resource-link-graph")?.textContent).toContain("Weather forecast");
    expect(container.querySelector(".object-resource-link-graph")?.textContent).toContain("ForecastArea");
    const canvas = container.querySelector(".object-resource-link-canvas");
    const zoomIn = container.querySelector<HTMLButtonElement>('button[aria-label="Zoom in"]');
    expect(canvas?.getAttribute("data-zoom")).toBe("1.0");

    act(() => zoomIn?.click());
    expect(canvas?.getAttribute("data-zoom")).toBe("1.1");

    const linkButton = Array.from(container.querySelectorAll("button"))
      .find((button) => button.textContent?.includes("Forecast area"));
    act(() => linkButton?.click());
    expect(onSelect).toHaveBeenCalledWith({ type: "link", id: link.id, payload: link });
  });

  it("falls back to a query pattern label or id when its legacy name is absent", () => {
    const pattern = {
      id: "vessel-compliance",
      label: { default: "Vessel compliance", translations: {} },
      description: { default: "Governed traversal", translations: {} },
      traverses: ["VesselPositionObservation"]
    } as unknown as QueryPattern;
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);

    act(() => {
      root?.render(
        <ObjectOverviewTab
          actionRows={[]}
          approvalActionCount={0}
          backingDatasources={[]}
          configuredProperties={[]}
          displayName="Weather forecast"
          generatedActionCount={0}
          i18n={createI18n("en-US")}
          objectType={{ id: "WeatherForecast", name: "Weather forecast", properties: [] } as unknown as ObjectType}
          relatedLinks={[]}
          relatedPatterns={[pattern]}
          requiredPropertyCount={0}
          validationStatus="validated"
          onCreateAction={vi.fn()}
          onCreateLinkType={vi.fn()}
          onCreateProperty={vi.fn()}
          onOpenProperty={vi.fn()}
          onSelect={vi.fn()}
        />
      );
    });

    const dependentButton = Array.from(container.querySelectorAll<HTMLButtonElement>(".object-dependent-items button"))
      .find((button) => button.textContent?.includes("Vessel compliance"));
    expect(dependentButton?.querySelector("strong")?.textContent).toBe("Vessel compliance");
    expect(dependentButton?.textContent).toContain("Governed traversal");
  });

  it("renders audited usage telemetry instead of dependency counts and flags partial coverage", () => {
    const onOpenUsage = vi.fn();
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);

    act(() => {
      root?.render(
        <ObjectOverviewTab
          actionRows={[]}
          approvalActionCount={0}
          backingDatasources={[]}
          configuredProperties={[]}
          displayName="Weather forecast"
          generatedActionCount={0}
          i18n={createI18n("en-US")}
          objectType={{ id: "WeatherForecast", name: "Weather forecast", properties: [] } as unknown as ObjectType}
          relatedLinks={[]}
          relatedPatterns={[]}
          requiredPropertyCount={0}
          telemetry={{
            ok: true,
            kind: "ontology_object_usage",
            projectId: "project-one",
            objectTypeId: "WeatherForecast",
            windowDays: 30,
            windowStart: "2026-07-25T00:00:00.000Z",
            windowEnd: "2026-08-24T00:00:00.000Z",
            reads: 7,
            writes: 2,
            interactions: 9,
            activeUsers: 3,
            coverage: {
              windowDays: 30,
              windowStart: "2026-07-25T00:00:00.000Z",
              windowEnd: "2026-08-24T00:00:00.000Z",
              complete: false,
              truncated: false,
              eventCount: 9
            },
            daily: [{ date: "2026-08-24", reads: 7, writes: 2, interactions: 9, activeUsers: 3 }],
            users: [],
            applications: []
          }}
          validationStatus="validated"
          onCreateAction={vi.fn()}
          onCreateLinkType={vi.fn()}
          onCreateProperty={vi.fn()}
          onOpenProperty={vi.fn()}
          onOpenUsage={onOpenUsage}
          onSelect={vi.fn()}
        />
      );
    });

    const usageCard = container.querySelector(".object-resource-card--usage-summary");
    expect(usageCard?.textContent).toContain("Observed activity only");
    expect(usageCard?.textContent).toContain("Reads 7");
    expect(usageCard?.textContent).toContain("Writes 2");
    expect(usageCard?.textContent).toContain("Interactions 9");
    expect(usageCard?.textContent).toContain("Active users 3");
    expect(usageCard?.textContent).not.toContain("Query patterns");

    const seeMore = Array.from(usageCard?.querySelectorAll("button") ?? [])
      .find((button) => button.textContent === "See more");
    act(() => seeMore?.click());
    expect(onOpenUsage).toHaveBeenCalledOnce();
  });
});

function propertyRow(overrides: {
  id: string;
  name: string;
  primary: boolean;
  required: boolean;
}) {
  return {
    apiName: overrides.id,
    columnLabel: "",
    developmentStatus: "active" as const,
    displayVisibility: "normal" as const,
    id: overrides.id,
    isMapped: true,
    name: overrides.name,
    primary: overrides.primary,
    required: overrides.required,
    role: overrides.primary ? "Primary key" : "Required",
    source: overrides.id,
    sourceKind: "mapped" as const,
    title: false,
    type: "string"
  };
}
