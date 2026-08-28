import { describe, expect, it } from "vitest";
import type { PlatformProjectResourceRecord } from "../../shared/types";
import { projectResourceIcon, safeBlueprintIconName } from "./resourceIcon";

describe("resourceIcon", () => {
  it("keeps registered Blueprint icon names", () => {
    expect(safeBlueprintIconName("flows")).toBe("flows");
  });

  it("falls back for untrusted or obsolete icon names", () => {
    expect(safeBlueprintIconName("logic")).toBe("document");
    expect(safeBlueprintIconName(undefined, "folder-open")).toBe("folder-open");
  });

  it("derives an icon from resource kind when no explicit icon exists", () => {
    const resource = { kind: "folder" } as PlatformProjectResourceRecord;
    expect(projectResourceIcon(resource)).toBe("folder-open");
  });
});
