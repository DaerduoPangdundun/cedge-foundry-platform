import { beforeEach, describe, expect, it, vi } from "vitest";
import { createNotepadCollaborationSession } from "./notepadCollaborationClient";

const apiPost = vi.fn();

vi.mock("../../../shared/api", () => ({
  apiPost: (...args: unknown[]) => apiPost(...args)
}));

beforeEach(() => apiPost.mockReset());

describe("notepadCollaborationClient", () => {
  it("requests a scoped session and validates the descriptor", async () => {
    apiPost.mockResolvedValue({
      protocolVersion: 1,
      room: {
        organizationId: "org-a",
        spaceId: "space-a",
        projectId: "project-a",
        documentId: "document-a"
      },
      roomName: "org-a/space-a/project-a/document-a",
      websocketPath: "/notepad-collaboration",
      accessToken: "token",
      access: "write",
      expiresAt: "2026-07-11T10:05:00.000Z"
    });

    await expect(createNotepadCollaborationSession("project-a", "document-a"))
      .resolves.toMatchObject({ access: "write" });
    expect(apiPost).toHaveBeenCalledWith(
      "/api/projects/project-a/resources/document-a/notepad-collaboration-session",
      {}
    );
  });

  it("rejects an unscoped or malformed session response", async () => {
    apiPost.mockResolvedValue({ websocketPath: "wss://foreign-cloud.example/notepad-collaboration" });
    await expect(createNotepadCollaborationSession("project-a", "document-a"))
      .rejects.toThrow("Notepad collaboration session response is invalid");
  });

  it("forwards cancellation to the session request", async () => {
    const controller = new AbortController();
    apiPost.mockResolvedValue({
      protocolVersion: 1,
      room: {
        organizationId: "org-a",
        spaceId: "space-a",
        projectId: "project-a",
        documentId: "document-a"
      },
      roomName: "org-a/space-a/project-a/document-a",
      websocketPath: "/notepad-collaboration",
      accessToken: "token",
      access: "write",
      expiresAt: "2026-07-11T10:05:00.000Z"
    });

    await createNotepadCollaborationSession("project-a", "document-a", controller.signal);

    expect(apiPost).toHaveBeenCalledWith(
      "/api/projects/project-a/resources/document-a/notepad-collaboration-session",
      {},
      { signal: controller.signal }
    );
  });
});
