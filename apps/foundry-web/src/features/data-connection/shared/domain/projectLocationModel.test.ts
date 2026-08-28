import { describe, expect, it } from "vitest";
import type { FileExplorerRecord, PlatformProjectResourceRecord } from "../../../../shared/types";
import { outputFolderPath, projectResourceLocationPath } from "./projectLocationModel";

describe("projectLocationModel", () => {
  const project = {
    id: "official-demo-project",
    name: "official demo project",
    portfolio: "Official Demo",
    role: "owner",
    kind: "project",
    icon: "folder-close"
  } as FileExplorerRecord;

  it("does not append the output folder name when the selected location is already that folder", () => {
    expect(outputFolderPath("/Official Demo/official demo project/raw", "raw")).toBe(
      "/Official Demo/official demo project/raw"
    );
  });

  it("appends the output folder name under the selected project root", () => {
    expect(outputFolderPath("/Official Demo/official demo project", "raw")).toBe(
      "/Official Demo/official demo project/raw"
    );
  });

  it("normalizes project resource paths stored with display separators", () => {
    expect(projectResourceLocationPath(project, {
      name: "raw",
      kind: "folder",
      metadata: {
        parentFolderPath: "official demo project / raw"
      }
    } as unknown as PlatformProjectResourceRecord)).toBe("/Official Demo/official demo project/raw");
  });
});
