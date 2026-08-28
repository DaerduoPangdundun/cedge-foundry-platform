// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from "vitest";
import { apiPost } from "../../../shared/api";
import {
  downloadNotepadDocx,
  requestNotepadDocxExport,
  requestNotepadDocxImportPreview
} from "./notepadDocxClient";

vi.mock("../../../shared/api", () => ({ apiPost: vi.fn() }));

afterEach(() => vi.restoreAllMocks());

describe("Notepad DOCX platform client", () => {
  it("sends the current document contract to the resource-scoped export endpoint", async () => {
    vi.mocked(apiPost).mockResolvedValue({
      kind: "foundry.notepad.docx.export",
      fileName: "企业政策.docx",
      mimeType: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
      byteLength: 3,
      contentBase64: "UEsD",
      diagnostics: []
    });
    const content = { kind: "foundry.notepad.document", version: 3 } as never;
    await requestNotepadDocxExport("project / 中文", "resource?one", content, "企业政策 Enterprise Policy");
    expect(apiPost).toHaveBeenCalledWith(
      "/api/projects/project%20%2F%20%E4%B8%AD%E6%96%87/resources/resource%3Fone/notepad-docx/export",
      { content, title: "企业政策 Enterprise Policy" }
    );
  });

  it("encodes a DOCX file and requests a non-mutating import preview", async () => {
    vi.mocked(apiPost).mockResolvedValue({
      kind: "foundry.notepad.docx.import-preview",
      fileName: "物流政策.docx",
      title: "物流政策 Logistics Policy",
      document: { type: "doc", content: [] },
      pageSetup: null,
      diagnostics: []
    });
    const file = new File([new Uint8Array([80, 75, 3, 4])], "物流政策.docx", {
      type: "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
    });
    Object.defineProperty(file, "arrayBuffer", { value: async () => new Uint8Array([80, 75, 3, 4]).buffer });
    await requestNotepadDocxImportPreview("project-a", "doc-1", file);
    expect(apiPost).toHaveBeenCalledWith(
      "/api/projects/project-a/resources/doc-1/notepad-docx/import-preview",
      { fileName: "物流政策.docx", contentBase64: "UEsDBA==" }
    );
  });

  it("downloads only after validating the returned byte count", () => {
    const click = vi.fn();
    vi.spyOn(document, "createElement").mockReturnValue({ click } as never);
    vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:notepad-docx");
    vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => undefined);
    downloadNotepadDocx({
      kind: "foundry.notepad.docx.export",
      fileName: "policy.docx",
      mimeType: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
      byteLength: 4,
      contentBase64: "UEsDBA==",
      diagnostics: []
    });
    expect(click).toHaveBeenCalledOnce();
    expect(URL.revokeObjectURL).toHaveBeenCalledWith("blob:notepad-docx");
  });
});
