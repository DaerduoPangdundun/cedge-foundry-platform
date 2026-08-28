import { describe, expect, it } from "vitest";
import type { PlatformApplicationSummary } from "#shared/applications";
import type { I18nApi } from "../../i18n";
import type { FileExplorerRecord, FoundryData } from "../../shared/types";
import {
  buildHomeRows,
  buildRecentOperationalApplications,
  homeOperationalApplicationsState,
  operationalApplicationForApprovalTask
} from "./Overview";

const i18n = {
  locale: "en-US",
  number: (value: number) => String(value),
  t: (key: string, values?: Record<string, unknown>) => {
    const messages: Record<string, string> = {
      "app.title": "workspace",
      "home.rowOperatingLayerDetail": "Operating layer",
      "home.rowDataConnectionName": "Data Connection",
      "home.rowSourceMappings": `${values?.count ?? 0} source mappings`,
      "home.rowConfigWorkspaceName": "Speed Config Workspace",
      "home.rowDraftRecords": `${values?.count ?? 0} draft records`,
      "home.timeJustNow": "just now",
      "common.notReported": "Not reported"
    };
    return messages[key] ?? key;
  }
} as I18nApi;

describe("buildHomeRows", () => {
  it("does not inject an unscoped Agent Studio tutorial session in the home recents", () => {
    const rows = buildHomeRows({
      foundryConfig: {
        generatedAt: new Date().toISOString(),
        summary: { total: 0 }
      }
    } as FoundryData, i18n);

    expect(rows[0]).toMatchObject({
      id: "project-workspace-operating-layer",
      icon: "folder-open",
      name: "workspace",
      detail: "Operating layer",
      tab: "projects"
    });
    expect(rows).not.toContainEqual(expect.objectContaining({
      id: "file-gena-aip-agents-long-turn-memory"
    }));
    expect(JSON.stringify(rows)).not.toContain("agent-with-long-term-memory");
    expect(JSON.stringify(rows)).not.toContain("aip-agent-long-term-memory");
    expect(JSON.stringify(rows)).not.toContain("howtoaddlongturnmemory");
  });

  it("uses the current Files project as the home project row", () => {
    const project: FileExplorerRecord = {
      id: "official-demo-project",
      kind: "project",
      name: "Cedge Overseas Workspace",
      description: "Current project from Files",
      portfolio: "Global rollout",
      role: "owner",
      lastViewed: new Date().toISOString(),
      icon: "folder-open",
      section: "files"
    };

    const rows = buildHomeRows({
      foundryConfig: {
        generatedAt: new Date().toISOString(),
        summary: { total: 0 }
      }
    } as FoundryData, i18n, project);

    expect(rows[0]).toMatchObject({
      id: "project-official-demo-project",
      icon: "folder-open",
      name: "Cedge Overseas Workspace",
      detail: "Current project from Files",
      tab: "projects",
      section: "files",
      payload: project,
      selectionType: "workspaceProject"
    });
  });
});

describe("buildRecentOperationalApplications", () => {
  it("keeps only the newest operational application entry", () => {
    const applications = [
      {
        applicationId: "workshop:older",
        producer: "workshop",
        status: "published",
        projectId: "project-one",
        resourceId: "workshop-one",
        resourceType: "runtime-workshop",
        publishedAt: "2026-07-20T00:00:00.000Z",
        updatedAt: "2026-07-20T00:00:00.000Z"
      },
      {
        applicationId: "workshop:newest",
        producer: "workshop",
        status: "published",
        projectId: "project-one",
        resourceId: "workshop-two",
        resourceType: "runtime-workshop",
        publishedAt: "2026-07-21T00:00:00.000Z",
        updatedAt: "2026-07-22T00:00:00.000Z"
      }
    ] as PlatformApplicationSummary[];

    expect(buildRecentOperationalApplications(applications)).toEqual([applications[1]]);
  });

  it("keeps the operator's current operational application ahead of a newer experimental publication", () => {
    const applications = [
      {
        applicationId: "workshop:canonical",
        producer: "workshop",
        status: "published",
        projectId: "project-one",
        resourceId: "workshop-one",
        resourceType: "runtime-workshop",
        publishedAt: "2026-07-20T00:00:00.000Z"
      },
      {
        applicationId: "workshop:experimental",
        producer: "workshop",
        status: "published",
        projectId: "project-one",
        resourceId: "workshop-one",
        resourceType: "runtime-workshop",
        publishedAt: "2026-07-22T00:00:00.000Z"
      }
    ] as PlatformApplicationSummary[];

    expect(buildRecentOperationalApplications(applications, "workshop:canonical"))
      .toEqual([applications[0]]);
  });
});

describe("homeOperationalApplicationsState", () => {
  it("does not report an empty catalog before a project scope exists", () => {
    expect(homeOperationalApplicationsState(false, null, 0)).toBe("project_required");
  });

  it("keeps project-scoped discovery in a loading state until the registry resolves", () => {
    expect(homeOperationalApplicationsState(true, null, 0)).toBe("loading");
  });

  it("reports empty only after the scoped registry has resolved", () => {
    const registry = { apps: [] } as unknown as NonNullable<FoundryData["applicationRegistry"]>;
    expect(homeOperationalApplicationsState(true, registry, 0)).toBe("empty");
    expect(homeOperationalApplicationsState(true, registry, 1)).toBe("ready");
  });
});

describe("operationalApplicationForApprovalTask", () => {
  it("resolves a governed task to the application with matching scope and Action reference", () => {
    const applications = [
      {
        applicationId: "workshop:other",
        producer: "workshop",
        status: "published",
        projectId: "project-one",
        resourceId: "other-workshop",
        resourceType: "runtime-workshop",
        references: { actionTypes: ["review-readiness"] }
      },
      {
        applicationId: "workshop:readiness",
        producer: "workshop",
        status: "published",
        projectId: "project-one",
        resourceId: "readiness-workshop",
        resourceType: "runtime-workshop",
        references: { actionTypes: ["review-readiness"] }
      }
    ] as PlatformApplicationSummary[];

    expect(operationalApplicationForApprovalTask(applications, {
      projectId: "project-one",
      resourceId: "readiness-workshop",
      resourceType: "runtime-workshop",
      actionTypeId: "review-readiness"
    })?.applicationId).toBe("workshop:readiness");
  });

  it("fails closed instead of guessing when multiple applications match only the Action", () => {
    const applications = ["one", "two"].map((id) => ({
      applicationId: `workshop:${id}`,
      producer: "workshop",
      status: "published",
      projectId: "project-one",
      resourceId: `${id}-workshop`,
      resourceType: "runtime-workshop",
      references: { actionTypes: ["review-readiness"] }
    })) as PlatformApplicationSummary[];

    expect(operationalApplicationForApprovalTask(applications, {
      projectId: "project-one",
      actionTypeId: "review-readiness"
    })).toBeNull();
  });
});
