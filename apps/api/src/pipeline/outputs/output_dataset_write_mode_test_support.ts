import type {
  PipelineDefaultWriteModeEvidence,
  PipelineDatasetOutputExpectation,
  PipelineDeploymentArtifact,
  PipelineProjectBinding
} from "#shared/pipeline";
import type {
  PlatformProjectResourceRecord,
  PlatformProjectService
} from "../../platform/projects/platform_project_contract.js";

export const outputWriteTestBinding: PipelineProjectBinding = {
  projectId: "project-1",
  resourceId: "pipeline-1",
  resourceType: "data-pipeline"
};

export function outputWriteTestArtifact(
  rows: string[][],
  options: {
    expectations?: PipelineDatasetOutputExpectation[];
    defaultWriteModeEvidence?: PipelineDefaultWriteModeEvidence;
    datasetTarget?: PipelineDeploymentArtifact["datasetTarget"];
    writeFormat?: "csv" | "parquet";
    writeMode?: "alwaysAppend" | "default";
  } = {}
): PipelineDeploymentArtifact {
  return {
    targetId: "output-1",
    nodeKind: "output",
    datasetName: "Parts",
    materializedAt: "2026-07-31T00:00:00.000Z",
    rowCount: rows.length,
    columns: [
      { key: "id", label: "ID", type: "String" },
      { key: "value", label: "Value", type: "String" }
    ],
    rows,
    outputContract: {
      schemaMode: "configured",
      configuredColumnCount: 2,
      droppedColumnCount: 0,
      writeMode: options.writeMode ?? "alwaysAppend",
      writeFormat: options.writeFormat ?? "csv",
      expectationDefinitions: options.expectations ?? [],
      expectations: []
    },
    ...(options.defaultWriteModeEvidence
      ? { defaultWriteModeEvidence: options.defaultWriteModeEvidence }
      : {}),
    ...(options.datasetTarget ? { datasetTarget: options.datasetTarget } : {}),
    provenance: {
      provider: "test",
      sourceIds: [],
      syncIds: [],
      security: { markings: [] },
      diagnostics: []
    }
  };
}

export function outputWriteTestService(options: {
  allowReplace?: boolean;
  onReadResourceFile?: () => Promise<void> | void;
  onCreateResource?: () => Promise<void> | void;
} = {}) {
  const resources = new Map<string, PlatformProjectResourceRecord>();
  const files = new Map<string, Array<{
    fileId: string;
    fileName: string;
    content: Buffer;
  }>>();
  let appendCount = 0;
  let replaceCount = 0;
  let authorizeCount = 0;
  let listedBranchName: string | undefined;
  let revision = 0;
  const storeFiles = (resourceId: string, requests: Array<{
    fileName: string;
    contentBase64: string;
  }>, append: boolean) => {
    const stored = requests.map((file, index) => ({
      fileId: `file-${revision}-${index}`,
      fileName: file.fileName,
      content: Buffer.from(file.contentBase64, "base64")
    }));
    files.set(resourceId, append ? [...(files.get(resourceId) ?? []), ...stored] : stored);
  };
  const api = {
    getResource: async (_projectId: string, resourceId: string) => {
      const resource = resources.get(resourceId);
      if (!resource) {
        const error = new Error("not found") as Error & { status?: number };
        error.status = 404;
        throw error;
      }
      return { ok: true, kind: "platform_project_resource", generatedAt: "", resource };
    },
    authorizeResource: async (_projectId: string, resourceId: string) => {
      authorizeCount += 1;
      const resource = resources.get(resourceId);
      if (!resource) throw new Error("not found");
      return { ok: true, kind: "platform_project_resource", generatedAt: "", resource };
    },
    createResource: async (projectId: string, request: Record<string, unknown>) => {
      await options.onCreateResource?.();
      revision += 1;
      const resourceId = String(request.resourceId);
      const resource = {
        projectId,
        resourceId,
        name: String(request.name),
        kind: "file",
        resourceType: String(request.resourceType),
        status: "active",
        icon: "panel-table",
        createdAt: "",
        createdBy: "tester",
        updatedAt: `revision-${revision}`,
        updatedBy: "tester",
        tags: request.tags as string[],
        metadata: request.metadata as Record<string, unknown>
      } as PlatformProjectResourceRecord;
      resources.set(resourceId, resource);
      storeFiles(resourceId, request.files as Array<{ fileName: string; contentBase64: string }>, false);
      return { ok: true, kind: "platform_project_resource", generatedAt: "", resource };
    },
    listResourceFiles: async (
      _projectId: string,
      resourceId: string,
      options?: { branchName?: string }
    ) => {
      listedBranchName = options?.branchName;
      return {
    ok: true,
    kind: "platform_project_resource_files",
    generatedAt: "",
    total: files.get(resourceId)?.length ?? 0,
    items: (files.get(resourceId) ?? []).map((file) => ({
        projectId: "project-1",
        resourceId,
        fileId: file.fileId,
        fileName: file.fileName,
        sizeBytes: file.content.length,
        sha256: "",
        createdAt: "",
        createdBy: "tester"
    })),
    page: { limit: 500, nextCursor: null }
};
    },
    readResourceFile: async (_projectId: string, resourceId: string, fileId: string) => {
      await options.onReadResourceFile?.();
      const file = files.get(resourceId)!.find((candidate) => candidate.fileId === fileId)!;
      return { file: {} as never, content: file.content };
    },
    appendResourceFiles: async (_projectId: string, resourceId: string, request: Record<string, unknown>) => {
      revision += 1;
      appendCount += 1;
      storeFiles(resourceId, request.files as Array<{ fileName: string; contentBase64: string }>, true);
      resources.set(resourceId, { ...resources.get(resourceId)!, updatedAt: `revision-${revision}` });
      return {};
    },
    replaceResourceFiles: async (_projectId: string, resourceId: string, request: Record<string, unknown>) => {
      if (!options.allowReplace) throw new Error("append build must not replace files");
      revision += 1;
      replaceCount += 1;
      storeFiles(resourceId, request.files as Array<{ fileName: string; contentBase64: string }>, false);
      resources.set(resourceId, { ...resources.get(resourceId)!, updatedAt: `revision-${revision}` });
      return {};
    },
    updateResource: async (_projectId: string, resourceId: string, request: Record<string, unknown>) => {
      revision += 1;
      const resource = {
        ...resources.get(resourceId)!,
        metadata: request.metadata as Record<string, unknown>,
        updatedAt: `revision-${revision}`
      };
      resources.set(resourceId, resource);
      return { ok: true, kind: "platform_project_resource", generatedAt: "", resource };
    }
  } as unknown as PlatformProjectService;
  return {
    api,
    resources,
    files,
    appendCount: () => appendCount,
    replaceCount: () => replaceCount,
    authorizeCount: () => authorizeCount,
    listedBranchName: () => listedBranchName
  };
}
