import { afterEach, describe, expect, it, vi } from "vitest";
import {
  NOTEPAD_DOCUMENT_CONTENT_VERSION,
  createEmptyNotepadDocumentContent,
  notepadDocumentPlainText
} from "#shared/notepad";
import type { PlatformProjectResourceRecord } from "../../../shared/types";
import {
  createNotepadDocumentResource,
  loadNotepadDocuments,
  notepadDocumentFromResource,
  notepadResourceMetadata,
  type NotepadDocument
} from "./notepadProjectResources";

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("notepadProjectResources", () => {
  it("decodes runtime Notepad resources through the structured document contract", () => {
    const document = notepadDocumentFromResource(projectResource({
      metadata: {
        aipAssist: true,
        content: contentWithHeading("Policy"),
        description: "Support guidance",
        documentationTitle: "Company Support Policy",
        notepadStatus: "published"
      }
    }), { id: "project-a", name: "Manufacturing Operations Demo" });

    expect(document).toMatchObject({
      id: "doc-1",
      title: "Company Support Policy",
      status: "published",
      aipAssist: true,
      description: "Support guidance",
      documentationTitle: "Company Support Policy"
    });
    expect(document.content.document.content?.[0]).toMatchObject({
      type: "heading",
      attrs: { level: 1, nodeId: "heading-1" },
      content: [{ type: "text", text: "Policy" }]
    });
  });

  it("throws instead of silently adapting legacy resource bodies", () => {
    expect(() => notepadDocumentFromResource(projectResource({
      metadata: {
        aipAssist: true,
        content: "# Legacy markdown body"
      }
    }), { id: "project-a", name: "Manufacturing Operations Demo" }))
      .toThrow("Notepad resource doc-1 must use the current Notepad document contract");
  });

  it("serializes only the new structured metadata payload", () => {
    const metadata = notepadResourceMetadata({
      id: "doc-1",
      resourceId: "doc-1",
      title: "Company Support Policy",
      projectId: "project-a",
      projectName: "Manufacturing Operations Demo",
      owner: "Platform Admin",
      updatedAt: "Now",
      status: "draft",
      aipAssist: false,
      content: contentWithHeading("Policy")
    } satisfies NotepadDocument);

    expect(metadata).toMatchObject({
      source: "notepad",
      title: "Company Support Policy",
      content: expect.objectContaining({
        kind: "foundry.notepad.document",
        version: NOTEPAD_DOCUMENT_CONTENT_VERSION
      })
    });
    expect(metadata).not.toHaveProperty("body");
    expect(metadata).not.toHaveProperty("markdown");
  });

  it("creates a genuinely empty structured document instead of copying demo prose", async () => {
    const emptyContent = createEmptyNotepadDocumentContent();
    const fetchMock = stubJsonFetchSequence([{
      resource: projectResource({
        resourceId: "blank-document",
        name: "中英混排文本编排验证",
        status: "draft",
        metadata: {
          content: emptyContent,
          notepadStatus: "draft",
          title: "中英混排文本编排验证"
        }
      })
    }]);

    const created = await createNotepadDocumentResource(
      { id: "project-a", name: "Manufacturing Operations Demo" },
      "中英混排文本编排验证"
    );
    const request = JSON.parse(String(fetchMock.mock.calls[0]?.[1]?.body)) as {
      metadata: { content: typeof emptyContent };
    };

    expect(notepadDocumentPlainText(request.metadata.content.document)).toBe("");
    expect(request.metadata.content).toMatchObject({
      kind: "foundry.notepad.document",
      version: NOTEPAD_DOCUMENT_CONTENT_VERSION
    });
    expect(created.id).toBe("blank-document");
  });

  it("loads Notepad document resources across cursor pages", async () => {
    const fetchMock = stubJsonFetchSequence([{
      ok: true,
      kind: "platform_project_resources",
      total: 2,
      generatedAt: "now",
      page: { limit: 100, nextCursor: "cursor-two" },
      items: [projectResource({
        resourceId: "doc-page-one",
        projectId: "project-a",
        name: "Page One",
        metadata: {
          title: "Page One",
          content: contentWithHeading("Page One")
        }
      })]
    }, {
      ok: true,
      kind: "platform_project_resources",
      total: 2,
      generatedAt: "now",
      items: [projectResource({
        resourceId: "doc-page-two",
        projectId: "project-a",
        name: "Page Two",
        metadata: {
          title: "Page Two",
          content: contentWithHeading("Page Two")
        }
      })], page: { limit: 100, nextCursor: null }
    }]);

    const documents = await loadNotepadDocuments({
      id: "project-a",
      kind: "project",
      name: "Manufacturing Operations Demo",
      portfolio: "Manufacturing",
      role: "owner",
      icon: "folder"
    });

    expect(fetchMock).toHaveBeenCalledWith(
      "/api/v1/projects/project-a/resources?limit=100&resourceType=runtime-notepad",
      expect.objectContaining({ headers: expect.any(Headers) })
    );
    expect(fetchMock).toHaveBeenCalledWith(
      "/api/v1/projects/project-a/resources?limit=100&resourceType=runtime-notepad&cursor=cursor-two",
      expect.objectContaining({ headers: expect.any(Headers) })
    );
    expect(documents.map((document) => document.id)).toEqual(["doc-page-one", "doc-page-two"]);
  });

  it("forwards cancellation through every paginated resource request", async () => {
    const controller = new AbortController();
    const fetchMock = stubJsonFetchSequence([{
      ok: true,
      kind: "platform_project_resources",
      total: 1,
      generatedAt: "now",
      items: [], page: { limit: 100, nextCursor: null }
    }]);

    await loadNotepadDocuments({ id: "project-a", name: "Manufacturing Operations Demo" }, controller.signal);

    expect(fetchMock).toHaveBeenCalledWith(
      "/api/v1/projects/project-a/resources?limit=100&resourceType=runtime-notepad",
      expect.objectContaining({ signal: controller.signal })
    );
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
    createdBy: "Platform Admin",
    updatedAt: "2026-06-17T02:42:00.000Z",
    updatedBy: "Platform Admin",
    tags: ["notepad"],
    section: "notepad",
    ...overrides
  };
}
