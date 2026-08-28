import { describe, expect, it } from "vitest";
import {
  dataConnectionRegistryLoadState,
  dataConnectionPipelineUrl,
  dataConnectionRouteProjectId,
  dataConnectionSqlStudioUrl
} from "./DataConnectionApp";

describe("Data Connection registry state", () => {
  it("keeps an absent registry in an explicit loading state", () => {
    expect(dataConnectionRegistryLoadState(null, null)).toBe("loading");
  });

  it("exposes registry failures instead of projecting an empty source list", () => {
    expect(dataConnectionRegistryLoadState(null, "Data Connection registry failed to load")).toBe("error");
  });

  it("renders the workspace only from an authoritative registry", () => {
    expect(dataConnectionRegistryLoadState({} as never, "stale error")).toBe("ready");
  });

  it("builds a SQL Studio table route without stale source route parameters", () => {
    expect(dataConnectionSqlStudioUrl(
      "windchill_wrs_core_entityset_docmgmt_documents",
      "official-demo-project",
      "http://127.0.0.1:5174/foundry/?section=dataConnection&sourceId=source-windchill-wrs-core&sourceTab=editSyncs&syncId=sync-docs"
    )).toBe(
      "/foundry/?section=sqlStudio&projectId=official-demo-project&sqlTable=windchill_wrs_core_entityset_docmgmt_documents"
    );
  });

  it("preserves the route project when opening SQL Studio before project context is restored", () => {
    expect(dataConnectionSqlStudioUrl(
      "windchill_wrs_core_entityset_prodmgmt_parts",
      null,
      "http://127.0.0.1:5174/foundry/?section=dataConnection&projectId=project-demo-3149a44b&sourceId=source-windchill-wrs-core&sourceTab=virtualTables"
    )).toBe(
      "/foundry/?section=sqlStudio&projectId=project-demo-3149a44b&sqlTable=windchill_wrs_core_entityset_prodmgmt_parts"
    );
  });

  it("overwrites stale SQL Studio route projects with the current project", () => {
    expect(dataConnectionSqlStudioUrl(
      "windchill_wrs_core_entityset_prodmgmt_parts",
      "current-project",
      "http://127.0.0.1:5174/foundry/?section=dataConnection&projectId=old-project&sourceId=source-windchill-wrs-core&sourceTab=virtualTables"
    )).toBe(
      "/foundry/?section=sqlStudio&projectId=current-project&sqlTable=windchill_wrs_core_entityset_prodmgmt_parts"
    );
  });

  it("resolves the project context from the route while Data Connection is restoring", () => {
    expect(dataConnectionRouteProjectId(
      null,
      "http://127.0.0.1:5174/foundry/?section=dataConnection&projectId=project-demo-3149a44b",
      null
    )).toBe("project-demo-3149a44b");
    expect(dataConnectionRouteProjectId(
      null,
      "http://127.0.0.1:5174/foundry/?section=dataConnection",
      { foundryProjectId: "project-demo-3149a44b" }
    )).toBe("project-demo-3149a44b");
  });

  it("builds a Pipeline handoff route for a concrete sync", () => {
    expect(dataConnectionPipelineUrl(
      "source-windchill-wrs-core",
      "project-item-fd8ddd10",
      "sync-windchill-data-admin-metadata",
      "http://127.0.0.1:5174/foundry/?section=dataConnection&sourceId=source-windchill-wrs-core&sourceTab=editSyncs&syncId=old-sync"
    )).toBe(
      "/foundry/?section=pipeline&sourceId=source-windchill-wrs-core&syncId=sync-windchill-data-admin-metadata&projectId=project-item-fd8ddd10"
    );
  });

  it("clears stale sync routes for source-level Pipeline handoff", () => {
    expect(dataConnectionPipelineUrl(
      "source-windchill-wrs-core",
      "project-item-fd8ddd10",
      null,
      "http://127.0.0.1:5174/foundry/?section=dataConnection&sourceId=source-windchill-wrs-core&sourceTab=editSyncs&syncId=old-sync"
    )).toBe(
      "/foundry/?section=pipeline&sourceId=source-windchill-wrs-core&projectId=project-item-fd8ddd10"
    );
  });

  it("preserves the route project when opening Pipeline before project context is restored", () => {
    expect(dataConnectionPipelineUrl(
      "source-windchill-wrs-core",
      null,
      null,
      "http://127.0.0.1:5174/foundry/?section=dataConnection&projectId=project-demo-3149a44b&sourceId=source-windchill-wrs-core&sourceTab=virtualTables"
    )).toBe(
      "/foundry/?section=pipeline&sourceId=source-windchill-wrs-core&projectId=project-demo-3149a44b"
    );
  });

  it("overwrites stale Pipeline route projects with the current project", () => {
    expect(dataConnectionPipelineUrl(
      "source-windchill-wrs-core",
      "current-project",
      null,
      "http://127.0.0.1:5174/foundry/?section=dataConnection&projectId=old-project&sourceId=source-windchill-wrs-core&sourceTab=virtualTables"
    )).toBe(
      "/foundry/?section=pipeline&sourceId=source-windchill-wrs-core&projectId=current-project"
    );
  });
});
