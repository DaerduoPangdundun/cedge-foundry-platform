import { describe, expect, it } from "vitest";
import {
  notepadDocumentRouteTargetFromHref,
  notepadUrlWithDocumentRouteTarget
} from "./notepadRoute";

describe("Notepad document route", () => {
  it("reads a document target from the workspace URL", () => {
    expect(notepadDocumentRouteTargetFromHref(
      "https://foundry.example/foundry/?section=notepad&projectId=project-a&notepadDocument=doc-1"
    )).toBe("doc-1");
  });

  it("sets and clears the document target without losing workspace state", () => {
    const base = "https://foundry.example/foundry/?section=notepad&projectId=project-a#details";
    const opened = notepadUrlWithDocumentRouteTarget(base, "doc/1");
    expect(opened).toBe("/foundry/?section=notepad&projectId=project-a&notepadDocument=doc%2F1#details");
    expect(notepadUrlWithDocumentRouteTarget(`https://foundry.example${opened}`, null))
      .toBe("/foundry/?section=notepad&projectId=project-a#details");
  });
});
