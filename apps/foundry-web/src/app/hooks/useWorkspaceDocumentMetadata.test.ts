// @vitest-environment happy-dom
import { beforeEach, describe, expect, it } from "vitest";
import {
  brandFaviconHref,
  updateBrandFavicon,
  workspaceDocumentTitle,
  workspaceSelectionTitle
} from "./useWorkspaceDocumentMetadata";

describe("workspace document metadata", () => {
  beforeEach(() => {
    document.head.innerHTML = "";
  });

  it("leads with the current task and keeps its project and brand context", () => {
    const selection = { type: "task", id: "task-17", payload: { title: "Review supplier risk" } };

    expect(workspaceSelectionTitle(selection)).toBe("Review supplier risk");
    expect(workspaceDocumentTitle({
      brandName: "CedgeCo. Foundry",
      projectName: "Maritime Operations",
      selection
    })).toBe("Review supplier risk · Maritime Operations · CedgeCo. Foundry");
  });

  it("uses the current project when no task or resource is selected", () => {
    expect(workspaceDocumentTitle({
      brandName: "CedgeCo. Foundry",
      projectName: "Maritime Operations",
      selection: null
    })).toBe("Maritime Operations · CedgeCo. Foundry");
  });

  it("uses the localized resource label for the active locale", () => {
    expect(workspaceDocumentTitle({
      brandName: "CedgeCo. Foundry",
      locale: "zh-CN",
      projectName: "Singapore Maritime Operations",
      selection: {
        type: "objectType",
        id: "object-platform.AIModel",
        payload: {
          label: {
            default: "AI Model",
            translations: { "zh-CN": "AI 模型" }
          }
        }
      }
    })).toBe("AI 模型 · Singapore Maritime Operations · CedgeCo. Foundry");
  });

  it("falls back to a display id and removes repeated context", () => {
    expect(workspaceDocumentTitle({
      brandName: "CedgeCo. Foundry",
      projectName: "Project One",
      selection: { type: "dataset", id: "dataset-1", displayId: "Project One", payload: {} }
    })).toBe("Project One · CedgeCo. Foundry");
  });

  it("reuses an image brand mark as the browser icon", () => {
    updateBrandFavicon(document, { kind: "image", alt: "Cedge", src: "/assets/branding/cedge/mark.svg" });

    const link = document.head.querySelector<HTMLLinkElement>("link[data-foundry-brand-icon]");
    expect(link?.rel).toBe("icon");
    expect(link?.getAttribute("href")).toBe("/assets/branding/cedge/mark.svg");
  });

  it("creates an inline icon for a text-only brand mark", () => {
    const href = brandFaviconHref({ kind: "text", text: "RJ" });

    expect(href).toMatch(/^data:image\/svg\+xml,/);
    expect(decodeURIComponent(href)).toContain(">RJ</text>");
  });
});
