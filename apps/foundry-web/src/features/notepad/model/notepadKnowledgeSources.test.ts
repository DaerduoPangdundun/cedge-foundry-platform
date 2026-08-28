import { afterEach, describe, expect, it, vi } from "vitest";
import { createEmptyNotepadDocumentContent } from "#shared/notepad";
import type { PlatformProjectResourceRecord } from "../../../shared/types";
import {
  loadNotepadKnowledgeSources,
  notepadKnowledgeSourceFromResource
} from "./notepadKnowledgeSources";

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("notepadKnowledgeSources", () => {
  it("projects registered Notepad documents as AIP Assist knowledge sources", () => {
    const source = notepadKnowledgeSourceFromResource(projectResource({
      metadata: {
        aipAssist: true,
        documentationTitle: "Company Support Policy",
        description: "Support policy guidance",
        content: contentWithHeading("Policy")
      }
    }));

    expect(source).toMatchObject({
      id: "notepad:project-a:doc-1",
      sourceType: "notepad",
      title: "Company Support Policy",
      subtitleKey: "agentStudio.notepadDocumentation",
      datasetId: "notepad:project-a:doc-1",
      projectId: "project-a",
      resourceId: "doc-1",
      resourceType: "runtime-notepad",
      description: "Support policy guidance",
      body: "Policy"
    });
  });

  it("ignores drafts that have not been added to AIP Assist", () => {
    expect(notepadKnowledgeSourceFromResource(projectResource({ metadata: { aipAssist: false } }))).toBeNull();
    expect(notepadKnowledgeSourceFromResource(projectResource({ resourceType: "upload-files", metadata: { aipAssist: true } }))).toBeNull();
  });

  it("throws when a registered Notepad source is not structured content", () => {
    expect(() => notepadKnowledgeSourceFromResource(projectResource({
      metadata: {
        aipAssist: true,
        content: "# Legacy policy"
      }
    }))).toThrow("Notepad knowledge source doc-1 must use the current Notepad document contract");
  });

  it("loads registered Notepad resources as knowledge sources", async () => {
    const fetchMock = stubJsonFetchSequence([{
      ok: true,
      kind: "platform_project_resources",
      total: 2,
      generatedAt: "now",
      page: { limit: 100, nextCursor: "cursor-two" },
      items: [projectResource({
        resourceId: "draft-notepad",
        projectId: "project-one",
        name: "Draft",
        status: "draft",
        metadata: {
          aipAssist: false
        }
      })]
    }, {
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
          description: "Support guidance",
          content: contentWithHeading("Support Policy")
        }
      })], page: { limit: 100, nextCursor: null }
    }]);

    const sources = await loadNotepadKnowledgeSources("project-one");

    expect(fetchMock).toHaveBeenCalledWith(
      "/api/v1/projects/project-one/resources?limit=100&resourceType=runtime-notepad",
      expect.objectContaining({ headers: expect.any(Headers) })
    );
    expect(fetchMock).toHaveBeenCalledWith(
      "/api/v1/projects/project-one/resources?limit=100&resourceType=runtime-notepad&cursor=cursor-two",
      expect.objectContaining({ headers: expect.any(Headers) })
    );
    expect(sources).toEqual([{
      id: "notepad:project-one:notepad-resource",
      sourceType: "notepad",
      title: "Support Policy",
      subtitleKey: "agentStudio.notepadDocumentation",
      datasetId: "notepad:project-one:notepad-resource",
      projectId: "project-one",
      resourceId: "notepad-resource",
      resourceType: "runtime-notepad",
      description: "Support guidance",
      body: "Support Policy"
    }]);
  });

});

function contentWithHeading(text: string) {
  const content = createEmptyNotepadDocumentContent();
  content.document.content = [{
    type: "heading",
    attrs: { level: 1, nodeId: "heading-1" },
    content: [{ type: "text", text }]
  }];
  return content;
}

function stubJsonFetchSequence(bodies: unknown[]): ReturnType<typeof vi.fn> {
  let index = 0;
  const fetchMock = vi.fn(async () => {
    const body = bodies[Math.min(index, bodies.length - 1)] ?? { ok: true };
    index += 1;
    return new Response(JSON.stringify(body), {
      headers: { "Content-Type": "application/json" },
      status: 200
    });
  });
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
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
