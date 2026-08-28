// @vitest-environment happy-dom

import { afterEach, describe, expect, it, vi } from "vitest";
import {
  CONTOUR_SAMPLE_DATASET_CSV,
  CONTOUR_SAMPLE_DATASET_FILE_NAME,
  CONTOUR_SAMPLE_DATASET_TABLE,
  CONTOUR_TUTORIAL_UPLOAD_FILE_NAMES,
  contourSampleDatasetResource,
  downloadContourSampleDataset
} from "./ContourSampleData";

describe("ContourSampleData", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    document.body.innerHTML = "";
  });

  it("downloads the built-in contour CSV sample and releases the object URL", async () => {
    let capturedBlob: Blob | undefined;
    const createObjectUrl = vi.spyOn(URL, "createObjectURL").mockImplementation((blob) => {
      if (blob instanceof Blob) capturedBlob = blob;
      return "blob:contour-sample";
    });
    const revokeObjectUrl = vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => undefined);
    const click = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => undefined);

    downloadContourSampleDataset();

    expect(click).toHaveBeenCalledTimes(1);
    expect(createObjectUrl).toHaveBeenCalledTimes(1);
    expect(revokeObjectUrl).toHaveBeenCalledWith("blob:contour-sample");
    expect(document.querySelector("a")).toBeNull();
    if (!capturedBlob) throw new Error("Expected a Blob sample dataset");
    expect(await capturedBlob.text()).toBe(CONTOUR_SAMPLE_DATASET_CSV);
    expect(CONTOUR_SAMPLE_DATASET_CSV).toContain("asset_id,production_line,shift");
    expect(CONTOUR_SAMPLE_DATASET_FILE_NAME).toBe("contour-equipment-output-sample.csv");
  });

  it("exposes a Contour-ready project resource and preview table for the sample CSV", () => {
    const resource = contourSampleDatasetResource("project-one", "Project One");

    expect(resource.resourceType).toBe("upload-files");
    expect(resource.kind).toBe("file");
    expect(resource.status).toBe("active");
    expect(resource.projectId).toBe("project-one");
    expect(resource.fileNames).toEqual([...CONTOUR_TUTORIAL_UPLOAD_FILE_NAMES]);
    expect(resource.metadata).toMatchObject({
      source: "contour-sample-data",
      projectName: "Project One",
      parentFolderPath: "Deep Dive: Data Analysis in Contour",
      tutorial: "contour-301-320",
      selectedFiles: [...CONTOUR_TUTORIAL_UPLOAD_FILE_NAMES],
      workspaceDatasetName: "parts",
      workspaceTableRows: 3428,
      workspaceTableColumns: 11
    });
    expect(CONTOUR_SAMPLE_DATASET_TABLE.totalRows).toBe(6);
    expect(CONTOUR_SAMPLE_DATASET_TABLE.columns.map((column) => column.id)).toContain("units_produced");
    expect(CONTOUR_SAMPLE_DATASET_TABLE.rows[0].asset_id).toBe("MX-1001");
  });

  it("can represent a single downloaded CSV separately from the multi-file upload flow", () => {
    const resource = contourSampleDatasetResource("project-one", "Project One", [CONTOUR_SAMPLE_DATASET_FILE_NAME]);

    expect(resource.fileCount).toBe(1);
    expect(resource.fileNames).toEqual([CONTOUR_SAMPLE_DATASET_FILE_NAME]);
    expect(resource.metadata?.selectedFiles).toEqual([CONTOUR_SAMPLE_DATASET_FILE_NAME]);
  });
});
