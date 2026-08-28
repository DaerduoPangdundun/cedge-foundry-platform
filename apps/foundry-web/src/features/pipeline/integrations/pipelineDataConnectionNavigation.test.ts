import { describe, expect, it } from "vitest";
import {
  dataConnectionHrefFromPipelineUrl,
  dataConnectionSourceHrefFromPipelineUrl
} from "./pipelineDataConnectionNavigation";

describe("dataConnectionHrefFromPipelineUrl", () => {
  it("keeps project context while leaving a pipeline source handoff", () => {
    expect(dataConnectionHrefFromPipelineUrl(
      "http://127.0.0.1:5174/foundry/?section=pipeline&projectId=official-demo-project&sourceId=source-windchill-wrs-core"
    )).toBe("/foundry/?section=dataConnection&projectId=official-demo-project");
  });

  it("removes pipeline resource scope before opening Data Connection", () => {
    expect(dataConnectionHrefFromPipelineUrl(
      "http://127.0.0.1:5174/foundry/?section=pipeline&projectId=p1&resourceId=r1&resourceType=data-pipeline&resourceName=Orders#panel"
    )).toBe("/foundry/?section=dataConnection&projectId=p1#panel");
  });

  it("opens a concrete Data Connection source from a pipeline node", () => {
    expect(dataConnectionSourceHrefFromPipelineUrl(
      "http://127.0.0.1:5174/foundry/?section=pipeline&projectId=p1&sourceId=old-source&resourceId=r1",
      "source-windchill-wrs-core",
      "exploreSource"
    )).toBe("/foundry/?section=dataConnection&projectId=p1&sourceId=source-windchill-wrs-core&sourceTab=exploreSource");
  });

  it("restores project context from workspace history state when the shell hides projectId", () => {
    expect(dataConnectionSourceHrefFromPipelineUrl(
      "http://127.0.0.1:5174/foundry/?section=pipeline&sourceId=old-source&resourceId=r1",
      "source-windchill-wrs-core",
      "connectionSettings",
      undefined,
      { foundryProjectId: "p1" }
    )).toBe("/foundry/?section=dataConnection&sourceId=source-windchill-wrs-core&projectId=p1&sourceTab=connectionSettings");
  });

  it("opens a concrete Data Connection source settings tab from a pipeline node", () => {
    expect(dataConnectionSourceHrefFromPipelineUrl(
      "http://127.0.0.1:5174/foundry/?section=pipeline&projectId=p1&sourceId=old-source&resourceId=r1",
      "source-windchill-wrs-core",
      "connectionSettings"
    )).toBe("/foundry/?section=dataConnection&projectId=p1&sourceId=source-windchill-wrs-core&sourceTab=connectionSettings");
  });

  it("opens a concrete sync in the source sync editor context", () => {
    expect(dataConnectionSourceHrefFromPipelineUrl(
      "http://127.0.0.1:5174/foundry/?section=pipeline&projectId=p1&sourceId=old-source&syncId=old-sync&resourceId=r1",
      "source-windchill-wrs-core",
      "editSyncs",
      "sync-windchill-documents-content"
    )).toBe("/foundry/?section=dataConnection&projectId=p1&sourceId=source-windchill-wrs-core&syncId=sync-windchill-documents-content&sourceTab=editSyncs");
  });
});
