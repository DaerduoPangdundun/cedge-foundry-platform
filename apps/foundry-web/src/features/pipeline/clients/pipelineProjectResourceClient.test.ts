import { afterEach, describe, expect, it, vi } from "vitest";
import {
  appendPipelineUploadResourceFiles,
  createModelStudioPipelineResource,
  createPipelineWorkspaceResource
} from "./pipelineProjectResourceClient";

describe("pipelineProjectResourceClient", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("includes the Model Studio input dataset source in pipeline project-resource metadata", async () => {
    const fetchMock = vi.fn(async () => ({
      ok: true,
      headers: new Headers({ "content-type": "application/json" }),
      json: async () => ({
        ok: true,
        kind: "platform_project_resource",
        generatedAt: "2026-06-03T00:00:00.000Z",
        resource: {
          projectId: "project-1",
          resourceId: "pipeline-1",
          resourceType: "data-pipeline",
          name: "Yield scoring"
        }
      })
    }));
    vi.stubGlobal("fetch", fetchMock);

    await createModelStudioPipelineResource({
      projectId: "project-1",
      name: "Yield scoring",
      modelId: "model-yield",
      modelName: "Yield model",
      modelVersionId: "v2",
      inputDatasetName: "Crop yield training",
      inputDataset: {
        datasetId: "crop-yield-training",
        name: "Crop yield training",
        sourceId: "crop-yield-training",
        projectId: "project-1",
        resourceId: "crop-yield-training",
        resourceType: "upload-files"
      },
      outputDatasetName: "output_df"
    });

    const firstCall = fetchMock.mock.calls[0] as unknown as [unknown, RequestInit?];
    const body = JSON.parse(String(firstCall[1]?.body));
    expect(body).toMatchObject({
      resourceType: "data-pipeline",
      metadata: {
        source: "model-studio",
        inputDatasetName: "Crop yield training",
        inputDataset: {
          sourceId: "crop-yield-training",
          projectId: "project-1",
          resourceId: "crop-yield-training",
          resourceType: "upload-files"
        }
      }
    });
  });

  it("creates a durable data-pipeline workspace resource for Builder saves", async () => {
    const fetchMock = vi.fn(async () => ({
      ok: true,
      headers: new Headers({ "content-type": "application/json" }),
      json: async () => ({
        ok: true,
        kind: "platform_project_resource",
        generatedAt: "2026-06-03T00:00:00.000Z",
        resource: {
          projectId: "project-1",
          resourceId: "pipeline-1",
          resourceType: "data-pipeline",
          name: "Orders pipeline"
        }
      })
    }));
    vi.stubGlobal("fetch", fetchMock);

    await createPipelineWorkspaceResource({
      projectId: "project-1",
      name: "Orders pipeline",
      executionMode: "streaming"
    });

    const firstCall = fetchMock.mock.calls[0] as unknown as [unknown, RequestInit?];
    expect(firstCall[0]).toBe("/api/v1/projects/project-1/resources");
    expect(JSON.parse(String(firstCall[1]?.body))).toMatchObject({
      name: "Orders pipeline",
      kind: "workspace",
      resourceType: "data-pipeline",
      icon: "flow-linear",
      status: "draft",
      section: "pipeline",
      metadata: {
        source: "pipeline-builder",
        createMode: "pipeline-create",
        executionMode: "streaming"
      }
    });
  });

  it("appends files to an existing pipeline upload resource", async () => {
    const fetchMock = vi.fn(async () => ({
      ok: true,
      headers: new Headers({ "content-type": "application/json" }),
      json: async () => ({
    ok: true,
    kind: "platform_project_resource_files",
    generatedAt: "2026-07-20T18:40:00.000Z",
    total: 2,
    items: [],
    writeProjection: {},
    publishReceipt: {},
    activeView: {},
    page: { limit: 500, nextCursor: null }
})
    }));
    vi.stubGlobal("fetch", fetchMock);

    await appendPipelineUploadResourceFiles({
      projectId: "project-1",
      resourceId: "maritime-uploads",
      pendingFiles: [{
        fileName: "weather.json",
        mimeType: "application/json",
        sizeBytes: 12,
        contentBase64: "e30=",
        preview: {
          kind: "tabular",
          fileName: "weather.json",
          mimeType: "application/json",
          sizeBytes: 12,
          columns: [],
          rows: [],
          rowCount: 0,
          datasetName: "weather"
        }
      }]
    });

    const firstCall = fetchMock.mock.calls[0] as unknown as [unknown, RequestInit?];
    expect(firstCall[0]).toBe("/api/v1/projects/project-1/resources/maritime-uploads/files");
    expect(JSON.parse(String(firstCall[1]?.body))).toEqual({
      files: [{
        fileName: "weather.json",
        mimeType: "application/json",
        sizeBytes: 12,
        contentBase64: "e30="
      }]
    });
  });
});
