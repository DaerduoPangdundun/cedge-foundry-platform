import { describe, expect, it } from "vitest";
import {
  pendingPipelineUploadFilesWithoutIndex,
  pipelineUploadCanAcceptFiles
} from "./usePipelineUploadController";
import type { PendingPipelineUploadFile } from "../core/pipelineTypes";

function pendingFile(fileName: string): PendingPipelineUploadFile {
  return {
    fileName,
    sizeBytes: 10,
    contentBase64: "Zm9v",
    preview: {
      kind: "tabular",
      fileName,
      sizeBytes: 10,
      columns: [],
      rows: [],
      rowCount: 0,
      datasetName: fileName
    }
  };
}

describe("usePipelineUploadController", () => {
  it("only accepts dropped files when no upload read/write is active", () => {
    expect(pipelineUploadCanAcceptFiles(false, false)).toBe(true);
    expect(pipelineUploadCanAcceptFiles(true, false)).toBe(false);
    expect(pipelineUploadCanAcceptFiles(false, true)).toBe(false);
  });

  it("removes pending files by index without mutating the source list", () => {
    const files = [pendingFile("orders.csv"), pendingFile("items.csv")];

    expect(pendingPipelineUploadFilesWithoutIndex(files, 0).map((file) => file.fileName)).toEqual(["items.csv"]);
    expect(files.map((file) => file.fileName)).toEqual(["orders.csv", "items.csv"]);
  });
});
