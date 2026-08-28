import { describe, expect, it } from "vitest";
import { sqlStudioMetadataCompletions } from "./sqlStudioMetadataCompletions";

describe("SQL Studio metadata completions", () => {
  it("offers official history, snapshots, and refs only for Iceberg tables", () => {
    expect(sqlStudioMetadataCompletions([
      {
        name: "port_readiness",
        path: "/Project/analytics_tables/port_readiness",
        rid: "ri.foundry.main.dataset.port-readiness",
        tableFormat: "iceberg"
      },
      {
        name: "legacy_export",
        path: "/Project/analytics_tables/legacy_export",
        rid: "ri.foundry.main.dataset.legacy-export",
        tableFormat: "parquet"
      },
      {
        name: "unclassified_mirror",
        path: "/Project/raw_data/unclassified_mirror",
        rid: "ri.foundry.main.dataset.unclassified-mirror"
      }
    ])).toEqual([
      {
        label: "port_readiness.history",
        detail: "Iceberg snapshot history metadata table · /Project/analytics_tables/port_readiness",
        filterText: "port_readiness /Project/analytics_tables/port_readiness ri.foundry.main.dataset.port-readiness history metadata",
        insertText: "`/Project/analytics_tables/port_readiness`.history"
      },
      {
        label: "port_readiness.snapshots",
        detail: "Iceberg snapshots metadata table · /Project/analytics_tables/port_readiness",
        filterText: "port_readiness /Project/analytics_tables/port_readiness ri.foundry.main.dataset.port-readiness snapshots metadata",
        insertText: "`/Project/analytics_tables/port_readiness`.snapshots"
      },
      {
        label: "port_readiness.refs",
        detail: "Iceberg branch and tag references metadata table · /Project/analytics_tables/port_readiness",
        filterText: "port_readiness /Project/analytics_tables/port_readiness ri.foundry.main.dataset.port-readiness refs metadata",
        insertText: "`/Project/analytics_tables/port_readiness`.refs"
      }
    ]);
  });
});
