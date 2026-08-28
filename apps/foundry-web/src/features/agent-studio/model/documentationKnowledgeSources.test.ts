import { afterEach, describe, expect, it, vi } from "vitest";
import { createEmptyNotepadDocumentContent } from "#shared/notepad";
import type { PlatformProjectResourceRecord } from "../../../shared/types";
import {
  loadProjectKnowledgeSources,
  projectKnowledgeSourceFromResource
} from "./documentationKnowledgeSources";

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("documentationKnowledgeSources", () => {
  it("projects registered Notepad metadata into Agent Studio documentation source fields", () => {
    const source = projectKnowledgeSourceFromResource(projectResource({
      name: "Acme Co. Support Guidelines",
      metadata: {
        aipAssist: true,
        documentationTitle: "Acme Refund and Escalation Guidelines",
        description: "Refund, tone, and escalation guidance for AIP Assist.",
        content: contentWithHeading("Acme Co. Support Guidelines")
      }
    }));

    expect(source).toEqual({
      id: "notepad:project-a:doc-1",
      sourceType: "notepad",
      title: "Acme Refund and Escalation Guidelines",
      subtitleKey: "agentStudio.notepadDocumentation",
      datasetId: "notepad:project-a:doc-1",
      projectId: "project-a",
      resourceId: "doc-1",
      resourceType: "runtime-notepad",
      description: "Refund, tone, and escalation guidance for AIP Assist.",
      body: "Acme Co. Support Guidelines"
    });
  });

  it("projects registered non-Notepad documentation resources as dataset knowledge sources", () => {
    const source = projectKnowledgeSourceFromResource(projectResource({
      resourceType: "upload-files",
      section: "datasets",
      metadata: {
        agentStudioKnowledgeSource: true,
        documentationTitle: "Equipment Dataset Guidance",
        documentationDescription: "Operational thresholds",
        documentationBody: "Pressure must stay below 75 PSI."
      }
    }));

    expect(source).toEqual({
      id: "dataset:project-a:doc-1",
      sourceType: "dataset",
      title: "Equipment Dataset Guidance",
      subtitleKey: "agentStudio.datasetDocumentation",
      datasetId: "dataset:project-a:doc-1",
      projectId: "project-a",
      resourceId: "doc-1",
      resourceType: "upload-files",
      description: "Operational thresholds",
      body: "Pressure must stay below 75 PSI."
    });
  });

  it("ignores project documentation resources without registered body content", () => {
    expect(projectKnowledgeSourceFromResource(projectResource({
      resourceType: "upload-files",
      metadata: { agentStudioKnowledgeSource: true }
    }))).toBeNull();
  });

  it("does not fall back to legacy body fields for documentation sources", () => {
    expect(() => projectKnowledgeSourceFromResource(projectResource({
      metadata: {
        aipAssist: true,
        body: "# Legacy Notepad body"
      }
    }))).toThrow("Notepad knowledge source doc-1 must use the current Notepad document contract");

    expect(projectKnowledgeSourceFromResource(projectResource({
      resourceType: "upload-files",
      section: "datasets",
      metadata: {
        agentStudioKnowledgeSource: true,
        body: "Legacy dataset body"
      }
    }))).toBeNull();
  });

  it("loads registered project documentation resources from multiple providers", async () => {
    const fetchMock = stubProjectKnowledgeFetch();

    const sources = await loadProjectKnowledgeSources("project-one");

    expect(fetchMock).toHaveBeenCalledWith(
      "/api/v1/projects/project-one/resources?limit=100&resourceType=upload-files",
      expect.objectContaining({ headers: expect.any(Headers) })
    );
    expect(fetchMock).toHaveBeenCalledWith(
      "/api/v1/projects/project-one/resources?limit=100&resourceType=runtime-notepad",
      expect.objectContaining({ headers: expect.any(Headers) })
    );
    expect(fetchMock).toHaveBeenCalledWith(
      "/api/v1/projects/project-one/resources?limit=100&resourceType=upload-files&cursor=upload-cursor-two",
      expect.objectContaining({ headers: expect.any(Headers) })
    );
    expect(fetchMock).toHaveBeenCalledWith(
      "/api/v1/projects/project-one/resources?limit=100&resourceType=runtime-notepad&cursor=notepad-cursor-two",
      expect.objectContaining({ headers: expect.any(Headers) })
    );
    expect(sources.map((source) => ({
      sourceType: source.sourceType,
      datasetId: source.datasetId,
      title: source.title,
      body: source.body
    }))).toEqual([{
      sourceType: "dataset",
      datasetId: "dataset:project-one:dataset-resource",
      title: "Equipment Dataset Guidance",
      body: "Pressure must stay below 75 PSI."
    }, {
      sourceType: "notepad",
      datasetId: "notepad:project-one:notepad-resource",
      title: "Support Policy",
      body: "Support Policy"
    }]);
  });
});

function stubProjectKnowledgeFetch(): ReturnType<typeof vi.fn> {
  const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
    const url = String(input);
    let body: unknown;
    if (url.includes("resourceType=upload-files") && !url.includes("cursor=")) {
      body = {
        ok: true,
        kind: "platform_project_resources",
        total: 2,
        generatedAt: "now",
        page: { limit: 100, nextCursor: "upload-cursor-two" },
        items: []
      };
    } else if (url.includes("resourceType=upload-files") && url.includes("cursor=upload-cursor-two")) {
      body = {
        ok: true,
        kind: "platform_project_resources",
        total: 2,
        generatedAt: "now",
        items: [projectResource({
          resourceId: "dataset-resource",
          projectId: "project-one",
          resourceType: "upload-files",
          name: "Equipment Dataset",
          metadata: {
            agentStudioKnowledgeSource: true,
            documentationTitle: "Equipment Dataset Guidance",
            documentationBody: "Pressure must stay below 75 PSI."
          }
        })], page: { limit: 100, nextCursor: null }
      };
    } else if (url.includes("resourceType=runtime-notepad") && !url.includes("cursor=")) {
      body = {
        ok: true,
        kind: "platform_project_resources",
        total: 2,
        generatedAt: "now",
        page: { limit: 100, nextCursor: "notepad-cursor-two" },
        items: []
      };
    } else {
      body = {
        ok: true,
        kind: "platform_project_resources",
        total: 2,
        generatedAt: "now",
        items: [projectResource({
          resourceId: "notepad-resource",
          projectId: "project-one",
          name: "Support Policy",
          metadata: {
            aipAssist: true,
            documentationTitle: "Support Policy",
            content: contentWithHeading("Support Policy")
          }
        })], page: { limit: 100, nextCursor: null }
      };
    }
    return new Response(JSON.stringify(body), {
      headers: { "Content-Type": "application/json" },
      status: 200
    });
  });
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

function contentWithHeading(text: string) {
  const content = createEmptyNotepadDocumentContent();
  content.document.content = [{
    type: "heading",
    attrs: { level: 1, nodeId: "heading-1" },
    content: [{ type: "text", text }]
  }];
  return content;
}

function projectResource(overrides: Partial<PlatformProjectResourceRecord> = {}): PlatformProjectResourceRecord {
  return {
    resourceId: "doc-1",
    projectId: "project-a",
    name: "Company Support Policy",
    kind: "file",
    resourceType: "runtime-notepad",
    status: "active",
    icon: "document",
    createdAt: "2026-06-17T00:00:00.000Z",
    createdBy: "Gena Coblentz",
    updatedAt: "2026-06-17T02:42:00.000Z",
    updatedBy: "Gena Coblentz",
    tags: ["notepad"],
    section: "notepad",
    ...overrides
  };
}
