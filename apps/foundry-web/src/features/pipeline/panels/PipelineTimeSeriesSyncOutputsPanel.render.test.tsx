import { createElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import type { PipelineLocalOutputRecord } from "#shared/pipeline";
import type { I18nApi } from "../../../i18n";
import { PipelineTimeSeriesSyncOutputsPanel } from "./PipelineTimeSeriesSyncOutputsPanel";

vi.mock("@blueprintjs/core", () => ({
  Button: ({ children, disabled }: { children?: ReactNode; disabled?: boolean }) => createElement("button", { disabled }, children),
  Callout: ({ children }: { children?: ReactNode }) => createElement("div", null, children),
  Checkbox: ({ checked, label }: { checked?: boolean; label?: ReactNode }) => createElement("label", null, createElement("input", { checked, readOnly: true, type: "checkbox" }), label),
  FormGroup: ({ children, label }: { children?: ReactNode; label?: ReactNode }) => createElement("label", null, label, children),
  HTMLSelect: ({ children, value }: { children?: ReactNode; value?: string }) => createElement("select", { value }, children),
  Icon: ({ icon }: { icon: string }) => createElement("span", { "data-icon": icon }),
  InputGroup: ({ value }: { value?: string }) => createElement("input", { readOnly: true, value })
}));

const i18n = { bool: String, locale: "en-US", number: String, status: String, t: (key: string) => key } as I18nApi;
const output: PipelineLocalOutputRecord = {
  id: "measurements",
  sourceNodeId: "source",
  targetName: "Measurements",
  createdAt: "2026-08-01T00:00:00.000Z",
  preview: {
    kind: "tabular", fileName: "m.csv", sizeBytes: 1, datasetName: "Measurements", rowCount: 1,
    columns: [
      { key: "series", label: "Series", type: "String" },
      { key: "time", label: "Time", type: "Timestamp" },
      { key: "value", label: "Value", type: "Double" }
    ],
    rows: [["A", "2026-08-01T00:00:00Z", "1"]]
  }
};

describe("PipelineTimeSeriesSyncOutputsPanel", () => {
  it("renders official column mappings and a ready contract", () => {
    const html = renderToStaticMarkup(
      <PipelineTimeSeriesSyncOutputsPanel
        definitions={[{
          syncId: "measurement-sync",
          title: "Measurements",
          sourceOutputId: "measurements",
          seriesIdColumnKey: "series",
          timestampColumnKey: "time",
          valueColumnKey: "value"
        }]}
        i18n={i18n}
        outputs={[output]}
        onBack={vi.fn()}
        onChange={vi.fn()}
        onCollapsedChange={vi.fn()}
      />
    );
    expect(html).toContain(i18n.t("pipeline.timeSeriesSync.seriesId"));
    expect(html).toContain(i18n.t("pipeline.timeSeriesSync.timestamp"));
    expect(html).toContain(i18n.t("pipeline.timeSeriesSync.value"));
    expect(html).toContain(i18n.t("pipeline.timeSeriesSync.ready"));
  });
});
