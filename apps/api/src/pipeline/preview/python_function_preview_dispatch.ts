import type {
  PipelinePreviewColumn,
  PipelinePreviewRequest,
  PipelinePreviewResponse,
  PipelinePythonFunctionUdfPreviewRequest,
} from "#shared/pipeline";
import { pipelinePreviewRowLimit } from "./preview_limit.js";
import { previewPipelinePythonFunctionUdf } from "./python_function_udf.js";

export type PipelinePythonFunctionUdfExecutor = Parameters<typeof previewPipelinePythonFunctionUdf>[2];

interface PythonFunctionPreviewDispatchOptions {
  request: PipelinePreviewRequest;
  udfRequest: PipelinePythonFunctionUdfPreviewRequest;
  execute: PipelinePythonFunctionUdfExecutor | undefined;
  loadInput: (request: PipelinePreviewRequest) => Promise<PipelinePreviewResponse>;
  emptyPreview: (diagnostics: string[]) => PipelinePreviewResponse;
}

export async function buildPythonFunctionPreview({
  request,
  udfRequest,
  execute,
  loadInput,
  emptyPreview,
}: PythonFunctionPreviewDispatchOptions): Promise<PipelinePreviewResponse> {
  if (!execute) {
    return emptyPreview(["Python Function sidecar execution is not attached to this Pipeline runtime."]);
  }
  const input = await loadInput({
    ...udfRequest.input,
    ...(request.fieldNames ? { fieldNames: request.fieldNames } : {}),
    limit: pythonPreviewLimit(request),
    ...(request.samplingStrategy ? { samplingStrategy: request.samplingStrategy } : {}),
  });
  if (!input.ok) {
    return emptyPreview(["Python Function input preview is unavailable.", ...input.provenance.diagnostics]);
  }
  const inputRows = input.rows.map((row) => Object.fromEntries(
    input.columns.map((column, index) => [column.key, row[index] ?? ""]),
  ));
  const udfPreview = await previewPipelinePythonFunctionUdf(udfRequest.transform, inputRows, execute);
  const inputColumnsByKey = new Map(input.columns.map((column) => [column.key, column]));
  const outputByColumn = new Map(udfRequest.transform.udf.outputs.map((output) => [
    udfRequest.transform.outputColumns[output.id],
    output,
  ]));
  const columns: PipelinePreviewColumn[] = udfPreview.columns.map((key) => {
    const inputColumn = inputColumnsByKey.get(key);
    if (inputColumn) return inputColumn;
    const output = outputByColumn.get(key);
    return {
      key,
      label: key,
      type: output?.type ?? "string",
      origin: udfRequest.transform.udf.title,
    };
  });
  return {
    ok: true,
    kind: "pipeline_preview",
    generatedAt: udfPreview.generatedAt,
    nodeKind: "pythonFunction",
    title: `${input.title} transformed by ${udfRequest.transform.udf.title}`,
    datasetName: pythonDatasetName(`${input.datasetName}_${udfRequest.transform.udf.title}`),
    columns,
    rows: udfPreview.rows.map((row) => columns.map((column) => pipelinePreviewCell(row[column.key]))),
    rowCount: udfPreview.rows.length,
    masked: input.masked,
    inputs: {
      left: {
        sourceId: input.provenance.sourceIds[0] ?? "pipeline-python-function-input",
        columns: input.columns,
      },
    },
    provenance: {
      provider: "python_function_udf_preview",
      actionable: input.provenance.actionable,
      actionability: input.provenance.actionability,
      sourceIds: input.provenance.sourceIds,
      syncIds: input.provenance.syncIds,
      security: input.provenance.security,
      diagnostics: [
        `Executed immutable Python Function artifact ${udfPreview.sidecar.buildId}/${udfPreview.sidecar.artifactSha256}.`,
        "Preview rows were executed by the governed Pipeline sidecar runtime.",
        ...input.provenance.diagnostics,
      ],
    },
  };
}

function pythonPreviewLimit(request: PipelinePreviewRequest): number {
  if (request.samplingStrategy === "firstRows") return 5;
  if (request.samplingStrategy === "profiledRows") return 12;
  return pipelinePreviewRowLimit(request.limit);
}

function pythonDatasetName(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, "").slice(0, 64) || "pipeline_preview";
}

function pipelinePreviewCell(value: unknown): string {
  if (value === null || value === undefined) return "";
  if (typeof value === "string") return value;
  if (typeof value === "number" || typeof value === "boolean" || typeof value === "bigint") return String(value);
  return JSON.stringify(value);
}
