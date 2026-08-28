// @vitest-environment happy-dom

import { describe, expect, it, vi } from "vitest";
import {
  downloadNotepadInterchange,
  notepadInterchangeFileName,
  notepadInterchangeFormatForFile
} from "./notepadInterchangeFiles";

describe("Notepad interchange files", () => {
  it("recognizes only governed plain text and Markdown inputs", () => {
    expect(notepadInterchangeFormatForFile({ name: "企业政策.MD", type: "" })).toBe("markdown");
    expect(notepadInterchangeFormatForFile({ name: "policy.txt", type: "application/octet-stream" })).toBe("plainText");
    expect(notepadInterchangeFormatForFile({ name: "policy.docx", type: "application/vnd.openxmlformats-officedocument.wordprocessingml.document" })).toBeNull();
  });

  it("creates Windows-safe bilingual download names", () => {
    expect(notepadInterchangeFileName("企业政策: Logistics / 2026", "markdown"))
      .toBe("企业政策- Logistics - 2026.md");
    expect(notepadInterchangeFileName("   ", "plainText")).toBe("document.txt");
  });

  it("downloads through a short-lived object URL", () => {
    const createObjectURL = vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:notepad-export");
    const revokeObjectURL = vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => undefined);
    const click = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => undefined);
    downloadNotepadInterchange("企业政策 Enterprise policy", "企业政策.md", "markdown");
    expect(createObjectURL).toHaveBeenCalledOnce();
    expect(click).toHaveBeenCalledOnce();
    expect(revokeObjectURL).toHaveBeenCalledWith("blob:notepad-export");
  });
});
