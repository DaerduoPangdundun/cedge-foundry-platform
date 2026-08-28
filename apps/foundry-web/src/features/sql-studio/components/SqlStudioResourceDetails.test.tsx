// @vitest-environment happy-dom

import "../SqlStudioPanels.test-mocks";
import { act, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { SqlStudioTable } from "#shared/sql-studio";
import { createI18n } from "../../../i18n";
import { SqlStudioResourceDetails } from "./SqlStudioResourceDetails";

const i18n = createI18n("en-US");
const icebergTable: SqlStudioTable = {
  id: "port_calls",
  name: "Port Calls",
  path: "/Singapore/analytics_tables/Port Calls",
  folder: "analytics_tables",
  rid: "ri.foundry.main.dataset.port-calls",
  tableFormat: "iceberg",
  columns: [
    { id: "port_call_id", label: "port_call_id", type: "string", nullable: false },
    { id: "vessel_name", label: "vessel_name", type: "string" },
    { id: "arrival_time", label: "arrival_time", type: "timestamp" },
    { id: "berth", label: "berth", type: "string" },
    { id: "readiness", label: "readiness", type: "boolean" },
    { id: "terminal_note", label: "terminal_note", type: "string", comment: "Terminal operations note" }
  ],
  rows: [],
  createdAt: "2026-07-29T00:00:00Z",
  updatedAt: "2026-07-30T00:00:00Z",
  rowCount: 48,
  sizeLabel: "18 KB"
};

let container: HTMLDivElement | null = null;
let root: Root | null = null;

function render(node: ReactNode) {
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  act(() => root?.render(node));
}

function resourceDetails(overrides: Partial<Parameters<typeof SqlStudioResourceDetails>[0]> = {}) {
  return (
    <SqlStudioResourceDetails
      i18n={i18n}
      sourceMode="datasources"
      table={icebergTable}
      onClose={() => undefined}
      onCopyMetadata={() => undefined}
      onInsertMetadataRelation={() => undefined}
      onInsertTable={() => undefined}
      onOpenDataset={() => undefined}
      {...overrides}
    />
  );
}

afterEach(() => {
  act(() => root?.unmount());
  container?.remove();
  root = null;
  container = null;
});

describe("SqlStudioResourceDetails", () => {
  it("renders the complete schema and filters columns by name, type, or comment", () => {
    render(resourceDetails());

    for (const column of icebergTable.columns) {
      expect(container?.textContent).toContain(column.label);
    }

    const input = container?.querySelector<HTMLInputElement>('input[aria-label="Search columns"]');
    expect(input).not.toBeNull();
    act(() => {
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
      setter?.call(input, "operations note");
      input?.dispatchEvent(new Event("input", { bubbles: true }));
    });

    expect(container?.textContent).toContain("terminal_note");
    expect(container?.textContent).not.toContain("vessel_name");
    expect(container?.textContent).toContain("1 / 6");
  });

  it("exposes only authoritative Iceberg metadata relations and forwards insertion", () => {
    const onInsertMetadataRelation = vi.fn();
    render(resourceDetails({ onInsertMetadataRelation }));

    expect(container?.textContent).toContain("Port Calls.history");
    expect(container?.textContent).toContain("Port Calls.snapshots");
    expect(container?.textContent).toContain("Port Calls.refs");

    const refsButton = container?.querySelector<HTMLButtonElement>(
      'button[aria-label="Insert metadata table Port Calls.refs"]'
    );
    act(() => refsButton?.click());
    expect(onInsertMetadataRelation).toHaveBeenCalledWith("refs");
  });

  it("does not advertise Iceberg metadata for a non-Iceberg dataset", () => {
    render(resourceDetails({ table: { ...icebergTable, tableFormat: "parquet" } }));
    expect(container?.textContent).not.toContain("Iceberg metadata tables");
    expect(container?.textContent).not.toContain("Port Calls.history");
  });
});
