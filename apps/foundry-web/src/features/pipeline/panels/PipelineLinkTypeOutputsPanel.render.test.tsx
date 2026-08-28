import { createElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import type { PipelineLocalOutputRecord } from "#shared/pipeline";
import type { I18nApi } from "../../../i18n";
import { PipelineLinkTypeOutputsPanel } from "./PipelineLinkTypeOutputsPanel";

vi.mock("@blueprintjs/core", () => ({
  Button: ({ children, disabled }: { children?: ReactNode; disabled?: boolean }) => createElement("button", { disabled }, children),
  Callout: ({ children }: { children?: ReactNode }) => createElement("div", null, children),
  FormGroup: ({ children, label }: { children?: ReactNode; label?: ReactNode }) => createElement("label", null, label, children),
  HTMLSelect: ({ children, disabled, value }: { children?: ReactNode; disabled?: boolean; value?: string }) => createElement("select", { disabled, value }, children),
  Icon: ({ icon }: { icon: string }) => createElement("span", { "data-icon": icon }),
  InputGroup: ({ disabled, value }: { disabled?: boolean; value?: string }) => createElement("input", { disabled, value, readOnly: true })
}));

const output = (id: string): PipelineLocalOutputRecord => ({
  id,
  sourceNodeId: `source-${id}`,
  targetName: id,
  createdAt: "2026-08-01T00:00:00.000Z",
  preview: {
    kind: "tabular",
    fileName: `${id}.csv`,
    sizeBytes: 1,
    columns: [{ key: `${id}_id`, label: `${id} ID`, type: "String" }],
    rows: [],
    rowCount: 0,
    datasetName: id
  },
  ontologyOutput: { objectTypeId: id, objectTypeName: id, primaryKeyColumnKey: `${id}_id` }
});

const i18n = {
  locale: "en-US",
  number: (value: number) => String(value),
  status: (value: string) => value,
  t: (key: string) => key
} as I18nApi;

describe("PipelineLinkTypeOutputsPanel", () => {
  it("keeps Add disabled until two real Object type outputs exist", () => {
    const html = renderToStaticMarkup(
      <PipelineLinkTypeOutputsPanel
        i18n={i18n}
        links={[]}
        outputs={[output("Vessel")]}
        onBack={vi.fn()}
        onChange={vi.fn()}
        onCollapsedChange={vi.fn()}
      />
    );
    expect(html).toContain("disabled");
    expect(html).toContain(i18n.t("pipeline.linkOutput.requiresTwoObjects"));
  });

  it("renders a Pipeline-level editor when two Object type outputs exist", () => {
    const html = renderToStaticMarkup(
      <PipelineLinkTypeOutputsPanel
        i18n={i18n}
        links={[]}
        outputs={[output("Vessel"), output("Port")]}
        onBack={vi.fn()}
        onChange={vi.fn()}
        onCollapsedChange={vi.fn()}
      />
    );
    expect(html).toContain(i18n.t("pipeline.linkOutput.add"));
    expect(html).not.toContain(i18n.t("pipeline.linkOutput.requiresTwoObjects"));
  });

  it("renders the join-table mapping editor for a many-to-many Dataset link", () => {
    const memberships = output("Memberships");
    delete memberships.ontologyOutput;
    memberships.preview.columns = [
      { key: "vessel_ref", label: "Vessel", type: "String" },
      { key: "port_ref", label: "Port", type: "String" }
    ];
    const html = renderToStaticMarkup(
      <PipelineLinkTypeOutputsPanel
        i18n={i18n}
        links={[{
          id: "vessel-port-memberships",
          label: "Vessel port memberships",
          fromOutputId: "Vessel",
          toOutputId: "Port",
          fromSide: { displayName: "Ports", apiName: "ports" },
          toSide: { displayName: "Vessels", apiName: "vessels" },
          joinMethod: "dataset",
          cardinality: "many_to_many",
          backingOutputId: "Memberships",
          fromColumnKey: "vessel_ref",
          toColumnKey: "port_ref",
          fromPropertyColumnKey: "Vessel_id",
          toPropertyColumnKey: "Port_id"
        }]}
        outputs={[output("Vessel"), output("Port"), memberships]}
        onBack={vi.fn()}
        onChange={vi.fn()}
        onCollapsedChange={vi.fn()}
      />
    );
    expect(html).toContain(i18n.t("pipeline.linkOutput.datasetJoinHelp"));
    expect(html).toContain(i18n.t("pipeline.linkOutput.backingOutput"));
    expect(html).toContain("vessel_ref");
  });
});
