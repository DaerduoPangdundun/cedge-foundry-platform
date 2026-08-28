// @vitest-environment happy-dom

import { act } from "react";
import type { ButtonHTMLAttributes, InputHTMLAttributes, ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createI18n } from "../../../i18n";
import type { DataSource, ObjectType } from "../../../shared/types";
import { ObjectDataTab } from "./ObjectDataTab";
import type { ObjectBackingDatasourceRow, ObjectPropertyRow } from "./ObjectTypeDetailModel";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const { apiGetMock } = vi.hoisted(() => ({
  apiGetMock: vi.fn()
}));

vi.mock("../../../shared/api", () => ({
  apiGet: apiGetMock
}));

vi.mock("@blueprintjs/core", async () => {
  const React = await import("react");
  const Button = ({
    "aria-label": ariaLabel,
    children,
    className,
    disabled,
    onClick,
    text,
    type
  }: ButtonHTMLAttributes<HTMLButtonElement> & { text?: ReactNode }) => React.createElement(
    "button",
    { "aria-label": ariaLabel, className, disabled, onClick, type: type ?? "button" },
    children ?? text
  );
  const InputGroup = ({
    "aria-label": ariaLabel,
    onChange,
    placeholder,
    value
  }: InputHTMLAttributes<HTMLInputElement>) => React.createElement(
    "input",
    { "aria-label": ariaLabel, onInput: onChange, placeholder, value }
  );
  const passthrough = ({ children }: { children?: ReactNode }) => React.createElement("div", null, children);
  return {
    Button,
    Callout: passthrough,
    Dialog: ({ children, isOpen }: { children?: ReactNode; isOpen?: boolean }) => isOpen
      ? React.createElement("div", { role: "dialog" }, children)
      : null,
    DialogBody: passthrough,
    DialogFooter: ({ actions }: { actions?: ReactNode }) => React.createElement("div", null, actions),
    HTMLSelect: ({ children, ...props }: { children?: ReactNode }) => React.createElement("select", props, children),
    Icon: ({ icon }: { icon?: string }) => React.createElement("span", { "data-icon": icon }),
    InputGroup,
    Radio: ({ label, value }: { label?: ReactNode; value?: string }) => React.createElement("label", null,
      React.createElement("input", { type: "radio", value }),
      label
    ),
    RadioGroup: passthrough,
    Spinner: () => React.createElement("span", { "data-spinner": "true" }),
    Switch: ({ checked, disabled, onChange }: InputHTMLAttributes<HTMLInputElement>) => React.createElement(
      "input",
      { checked, disabled, onChange, type: "checkbox" }
    ),
    Tag: passthrough
  };
});

let root: Root | undefined;
let container: HTMLDivElement | undefined;

afterEach(() => {
  if (root) act(() => root?.unmount());
  container?.remove();
  root = undefined;
  container = undefined;
  apiGetMock.mockReset();
});

describe("ObjectDataTab", () => {
  it("loads project-scoped records and turns the search icon into a real query control", async () => {
    apiGetMock.mockResolvedValue({
      items: [{
        objectTypeId: "WeatherForecast",
        objectId: "forecast-1",
        properties: {
          areaName: "Singapore Strait",
          forecastKind: "wind"
        }
      }],
      total: 1,
      page: { limit: 50, nextCursor: null }
    });
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);

    await act(async () => {
    root?.render(
        <ObjectDataTab
          backingDatasources={[backingDatasource()]}
          dataSources={[datasource()]}
          displayName="Weather forecast"
          editsAllowed
          i18n={createI18n("en-US")}
          objectIndex={{
            status: "ready",
            activeOntologyVersionId: "ontology-v2",
            snapshotId: "object-index-snapshot-v2",
            snapshotOntologyVersionId: "ontology-v2",
            indexedAt: "2026-08-24T00:00:00.000Z"
          }}
          objectType={objectType()}
          projectId="project-maritime"
          properties={properties()}
          saving={false}
          sourceMappings={[]}
          onSaveConfig={vi.fn()}
        />
      );
      await Promise.resolve();
    });

    expect(apiGetMock).toHaveBeenCalledWith(
      "/api/objects?objectTypeId=WeatherForecast&projectId=project-maritime&limit=8"
    );
    expect(container.textContent).toContain("Singapore Strait");
    const indexEvidence = container.querySelector(".object-index-evidence-row");
    expect(indexEvidence?.textContent).toContain("Object Index evidence");
    expect(indexEvidence?.textContent).toContain("Object Index ready");
    expect(indexEvidence?.textContent).toContain("Object count1");
    expect(indexEvidence?.textContent).toContain("ontology-v2");
    expect(indexEvidence?.textContent).toContain("object-index-snapshot-v2");

    const searchButton = container.querySelector<HTMLButtonElement>('button[aria-label="Search"]');
    act(() => searchButton?.click());
    const searchInput = container.querySelector<HTMLInputElement>('input[aria-label="Search"]');
    expect(searchInput).not.toBeNull();

    await act(async () => {
      if (!searchInput) return;
      searchInput.value = "wind";
      searchInput.dispatchEvent(new Event("input", { bubbles: true }));
      await Promise.resolve();
    });

    expect(apiGetMock).toHaveBeenLastCalledWith(
      "/api/objects?objectTypeId=WeatherForecast&projectId=project-maritime&limit=8&q=wind"
    );

    const schemaButton = [...container.querySelectorAll<HTMLButtonElement>("button")]
      .find((button) => button.textContent === "Schema only");
    act(() => schemaButton?.click());

    expect(container.textContent).toContain("Schema view · no data rows");
    expect(container.textContent).not.toContain("Singapore Strait");

    const recordsButton = [...container.querySelectorAll<HTMLButtonElement>("button")]
      .find((button) => button.textContent === "Preview objects");
    act(() => recordsButton?.click());
    expect(container.textContent).toContain("Singapore Strait");
  });

  it("creates a governed object type draft request only from a mapped datasource candidate", async () => {
    apiGetMock.mockResolvedValue({ items: [], total: 0, page: { limit: 50, nextCursor: null } });
    const onSaveConfig = vi.fn();
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);

    await act(async () => {
      root?.render(
        <ObjectDataTab
          backingDatasources={[backingDatasource()]}
          dataSources={[
            datasource(),
            datasource("dataset-weather-next", "Weather replacement"),
            datasource("dataset-weather-unmapped", "Unmapped weather source")
          ]}
          displayName="Weather forecast"
          editsAllowed
          i18n={createI18n("en-US")}
          objectType={objectType()}
          projectId="project-maritime"
          properties={properties()}
          saving={false}
          sourceMappings={[{
            id: "mapping-weather-next",
            dataSourceId: "dataset-weather-next",
            targetObjectTypeId: "WeatherForecast",
            fields: []
          } as never]}
          onSaveConfig={onSaveConfig}
        />
      );
      await Promise.resolve();
    });

    const replaceButton = [...container.querySelectorAll<HTMLButtonElement>("button")]
      .find((button) => button.textContent === "Replace");
    act(() => replaceButton?.click());
    const unmappedCandidate = [...container.querySelectorAll<HTMLButtonElement>("button")]
      .find((button) => button.textContent?.includes("Unmapped weather source"));
    expect(unmappedCandidate?.disabled).toBe(true);
    expect(unmappedCandidate?.className).toContain("is-unmapped");
    const candidate = [...container.querySelectorAll<HTMLButtonElement>("button")]
      .find((button) => button.textContent?.includes("Weather replacement"));
    act(() => candidate?.click());
    const createDraftButton = [...container.querySelectorAll<HTMLButtonElement>("button")]
      .find((button) => button.textContent === "Create change draft");
    act(() => createDraftButton?.click());

    expect(onSaveConfig).toHaveBeenCalledWith(expect.objectContaining({
      id: "WeatherForecast",
      dataSources: ["dataset-weather-next"]
    }));
  });
});

function objectType(): ObjectType {
  return {
    id: "WeatherForecast",
    name: "Weather forecast",
    dataSources: ["dataset-weather"],
    objectCount: 1,
    objectCountStatus: "ready",
    properties: [
      { id: "areaName", type: "string" },
      { id: "forecastKind", type: "string" }
    ]
  } as unknown as ObjectType;
}

function datasource(id = "dataset-weather", name = "Weather source"): DataSource {
  return {
    id,
    name,
    label: name,
    description: `${name} datasource`,
    kind: "dataset",
    status: "ready",
    evidence: []
  } as DataSource;
}

function properties(): ObjectPropertyRow[] {
  return [
    {
      id: "areaName",
      name: "Area name",
      source: "areaName",
      sourceKind: "mapped",
      columnLabel: "areaName",
      type: "string",
      role: "property",
      isMapped: true
    },
    {
      id: "forecastKind",
      name: "Forecast kind",
      source: "forecastKind",
      sourceKind: "mapped",
      columnLabel: "forecastKind",
      type: "string",
      role: "property",
      isMapped: true
    }
  ] as ObjectPropertyRow[];
}

function backingDatasource(): ObjectBackingDatasourceRow {
  return {
    id: "dataset-weather",
    name: "Weather source",
    path: "/project-maritime/weather",
    description: "Project Files dataset",
    coverageCount: 2,
    status: "ready",
    statusIntent: "success",
    sourceKind: "project-dataset"
  };
}
