// @vitest-environment happy-dom

import { act } from "react";
import type { HTMLAttributes } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { PlatformObjectRecord } from "#shared/objects";
import { createI18n } from "../../../../i18n";
import { I18nProvider } from "../../../../i18n/context";
import type { LogicParameterDefinition, ObjectType } from "../../../../shared/types";
import { LogicRunInputField } from "./LogicRunInputField";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

vi.mock("@blueprintjs/core", async () => {
  const React = await import("react");
  function Icon({ icon }: { icon: string }) {
    return <span data-icon={icon} />;
  }
  return { Icon };
});

const mountedRoots: Array<{ root: Root; container: HTMLDivElement }> = [];

afterEach(() => {
  for (const { root, container } of mountedRoots.splice(0)) {
    act(() => root.unmount());
    container.remove();
  }
});

describe("LogicRunInputField", () => {
  it("serializes multiple selected ontology records as an object-set array", () => {
    const onInputDraftChange = vi.fn();
    const { container } = renderField({
      input: vesselObservationInput,
      objectRecords: vesselObservations,
      value: "",
      onInputDraftChange
    });

    click(buttonByText(container, "Select an object set"));
    click(buttonByText(container, "Observation 101"));
    expect(onInputDraftChange).toHaveBeenLastCalledWith(
      "observations",
      JSON.stringify([expectedObject(vesselObservations[0]!)], null, 2)
    );

    rerenderField(container, {
      input: vesselObservationInput,
      objectRecords: vesselObservations,
      value: onInputDraftChange.mock.lastCall?.[1] as string,
      onInputDraftChange
    });
    click(buttonByText(container, "Observation 102"));

    expect(JSON.parse(onInputDraftChange.mock.lastCall?.[1] as string)).toEqual([
      expectedObject(vesselObservations[0]!),
      expectedObject(vesselObservations[1]!)
    ]);
  });

  it("serializes a single ontology object and closes the picker", () => {
    const onInputDraftChange = vi.fn();
    const { container } = renderField({
      input: { ...vesselObservationInput, type: "object" },
      objectRecords: vesselObservations,
      value: "",
      onInputDraftChange
    });

    click(buttonByText(container, "Select a Vessel position observation"));
    click(buttonByText(container, "Observation 101"));

    expect(JSON.parse(onInputDraftChange.mock.lastCall?.[1] as string)).toEqual(
      expectedObject(vesselObservations[0]!)
    );
    expect(container.querySelector('[role="listbox"]')).toBeNull();
  });
});

type FieldProps = {
  input: LogicParameterDefinition;
  objectRecords: PlatformObjectRecord[];
  value: string;
  onInputDraftChange: (inputId: string, value: string) => void;
};

function renderField(props: FieldProps) {
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  mountedRoots.push({ root, container });
  renderInto(root, props);
  return { container, root };
}

function rerenderField(container: HTMLDivElement, props: FieldProps) {
  const mounted = mountedRoots.find((item) => item.container === container);
  if (!mounted) throw new Error("Expected mounted input field.");
  renderInto(mounted.root, props);
}

function renderInto(root: Root, props: FieldProps) {
  act(() => {
    root.render(
      <I18nProvider value={createI18n("en-US")}>
        <LogicRunInputField
          {...props}
          objectTypes={[vesselObservationType]}
        />
      </I18nProvider>
    );
  });
}

function buttonByText(container: HTMLElement, text: string): HTMLButtonElement {
  const button = Array.from(container.querySelectorAll("button"))
    .find((candidate) => candidate.textContent?.includes(text));
  if (!button) throw new Error(`Expected button containing "${text}".`);
  return button;
}

function click(element: HTMLElement) {
  act(() => element.click());
}

function expectedObject(record: PlatformObjectRecord) {
  return {
    objectTypeId: record.objectTypeId,
    objectId: record.objectId
  };
}

const vesselObservationInput: LogicParameterDefinition = {
  id: "observations",
  label: "Vessel position observations",
  objectTypeId: "VesselPositionObservation",
  required: true,
  type: "object_set"
};

const vesselObservationType: ObjectType = {
  id: "VesselPositionObservation",
  name: "VesselPositionObservation",
  label: "Vessel position observation",
  description: "A governed vessel position observation.",
  category: "maritime",
  primaryKey: "observationId",
  displayField: "name",
  dataSources: [],
  properties: [
    { id: "observationId", label: "Observation ID", required: true, type: "string" },
    { id: "name", label: "Name", type: "string" }
  ],
  tools: []
};

const vesselObservations: PlatformObjectRecord[] = [
  {
    objectTypeId: "VesselPositionObservation",
    objectId: "observation-101",
    displayName: "Observation 101",
    properties: { observationId: "observation-101", name: "Observation 101" }
  },
  {
    objectTypeId: "VesselPositionObservation",
    objectId: "observation-102",
    displayName: "Observation 102",
    properties: { observationId: "observation-102", name: "Observation 102" }
  }
];
