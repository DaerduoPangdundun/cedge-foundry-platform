import type { CodeBuildRecord } from "#shared/code";
import type { DataConnectionRegistryResponse } from "#shared/data-connection";
import type { LogicFunctionDefinition } from "#shared/logic";
import type { LocalizedText } from "#shared/ontology";
import type {
  PipelinePythonFunctionUdf,
  PipelinePythonFunctionUdfPreview,
  PipelinePythonFunctionUdfTransform
} from "#shared/pipeline";
import { mapWithConcurrency } from "../../core/limits/platform_concurrency.js";

export const PIPELINE_PYTHON_UDF_PREVIEW_CONCURRENCY = 8;

const PIPELINE_TYPES = new Set([
  "string",
  "number",
  "double",
  "float",
  "integer",
  "long",
  "short",
  "boolean",
  "date",
  "timestamp"
]);

export class PipelinePythonFunctionUdfError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "PipelinePythonFunctionUdfError";
  }
}

export function publishPipelinePythonFunctionUdf(
  definition: LogicFunctionDefinition,
  build: CodeBuildRecord,
  dataConnections?: DataConnectionRegistryResponse
): PipelinePythonFunctionUdf {
  if (definition.status !== "stable" && definition.status !== "beta") {
    throw new PipelinePythonFunctionUdfError("Only published Python Functions can be imported as Pipeline UDFs.");
  }
  if (definition.source?.language !== "python" || definition.runtime?.kind !== "python") {
    throw new PipelinePythonFunctionUdfError("Pipeline Builder UDF import requires a Python Function runtime.");
  }
  if (definition.streaming) {
    throw new PipelinePythonFunctionUdfError("Streaming Functions cannot be imported as Pipeline UDFs.");
  }
  const reference = definition.source.artifact;
  const artifact = build.artifact;
  if (
    !reference
    || !artifact
    || build.status !== "succeeded"
    || reference.buildId !== build.buildId
    || reference.artifactSha256 !== artifact.sha256
    || !artifact.entrypoints.includes(reference.entrypoint)
  ) {
    throw new PipelinePythonFunctionUdfError(
      "Published Python Function does not resolve to the exact successful immutable build artifact."
    );
  }
  const functionName = reference.functionName ?? "main";
  const exported = artifact.queries?.some((item) =>
    item.runtime === "python"
    && item.entrypoint === reference.entrypoint
    && item.functionName === functionName
  );
  if (!exported) {
    throw new PipelinePythonFunctionUdfError("Python Function export is not present in the immutable artifact.");
  }
  const unsupported = [...definition.inputs, ...definition.outputs].find((parameter) =>
    !PIPELINE_TYPES.has(parameter.type)
  );
  if (unsupported) {
    throw new PipelinePythonFunctionUdfError(
      `Pipeline UDF parameter ${unsupported.id} uses unsupported type ${unsupported.type}.`
    );
  }
  const importedSources = artifact.sourceImports?.sources ?? [];
  if (importedSources.length && !dataConnections) {
    throw new PipelinePythonFunctionUdfError(
      "Data Connection registry is required to verify Pipeline-importable Function sources."
    );
  }
  for (const imported of importedSources) {
    const source = dataConnections?.sources.find((candidate) => candidate.id === imported.sourceId);
    if (!source?.codeImport?.allowPipelineImport) {
      throw new PipelinePythonFunctionUdfError(
        `Function source ${imported.sourceId} is not configured as importable into pipelines.`
      );
    }
  }
  return {
    functionId: definition.id,
    ...(definition.rid ? { functionRid: definition.rid } : {}),
    ...(definition.apiName ? { apiName: definition.apiName } : {}),
    title: text(definition.title),
    version: definition.version,
    runtime: "python",
    executionMode: "pipeline_sidecar",
    requiresDeployment: false,
    artifact: {
      buildId: build.buildId,
      artifactSha256: artifact.sha256,
      entrypoint: reference.entrypoint,
      functionName
    },
    inputs: definition.inputs.map((parameter) => ({
      id: parameter.id,
      label: text(parameter.label),
      type: parameter.type,
      required: parameter.required
    })),
    outputs: definition.outputs.map((parameter) => ({
      id: parameter.id,
      label: text(parameter.label),
      type: parameter.type,
      required: parameter.required
    })),
    sourceIds: importedSources.map((source) => source.sourceId)
  };
}

function text(value: LocalizedText): string {
  return typeof value === "string" ? value : value.default;
}

export async function previewPipelinePythonFunctionUdf(
  transform: PipelinePythonFunctionUdfTransform,
  rows: Array<Record<string, unknown>>,
  execute: (request: {
    buildId: string;
    artifactSha256: string;
    entrypoint: string;
    functionName: string;
    arguments: unknown[];
  }) => Promise<{ ok: boolean; output?: unknown; error?: string }>
): Promise<PipelinePythonFunctionUdfPreview> {
  const inputIds = new Set(transform.udf.inputs.map((input) => input.id));
  for (const input of transform.udf.inputs) {
    if (input.required && !transform.inputBindings[input.id]) {
      throw new PipelinePythonFunctionUdfError(`Required UDF input ${input.id} is not bound.`);
    }
  }
  const unknownBinding = Object.keys(transform.inputBindings).find((id) => !inputIds.has(id));
  if (unknownBinding) {
    throw new PipelinePythonFunctionUdfError(`Unknown UDF input binding: ${unknownBinding}.`);
  }
  for (const output of transform.udf.outputs) {
    if (!transform.outputColumns[output.id]?.trim()) {
      throw new PipelinePythonFunctionUdfError(`UDF output ${output.id} has no output column.`);
    }
  }
  const outputRows = await mapWithConcurrency(
    rows,
    PIPELINE_PYTHON_UDF_PREVIEW_CONCURRENCY,
    async (row, rowIndex) => {
      const args = transform.udf.inputs.map((input) => {
        const binding = transform.inputBindings[input.id];
        if (!binding) return undefined;
        return binding.kind === "column" ? row[binding.columnKey] : binding.value;
      });
      const response = await execute({
        buildId: transform.udf.artifact.buildId,
        artifactSha256: transform.udf.artifact.artifactSha256,
        entrypoint: transform.udf.artifact.entrypoint,
        functionName: transform.udf.artifact.functionName,
        arguments: args
      });
      if (!response.ok) {
        throw new PipelinePythonFunctionUdfError(
          `Python UDF sidecar failed for preview row ${rowIndex}: ${response.error ?? "unknown execution error"}`
        );
      }
      const values = transform.udf.outputs.length === 1
        ? { [transform.udf.outputs[0]!.id]: response.output }
        : response.output && typeof response.output === "object" && !Array.isArray(response.output)
          ? response.output as Record<string, unknown>
          : {};
      return {
        ...row,
        ...Object.fromEntries(transform.udf.outputs.map((output) => [
          transform.outputColumns[output.id],
          values[output.id]
        ]))
      };
    }
  );
  return {
    ok: true,
    kind: "pipeline_python_function_udf_preview",
    generatedAt: new Date().toISOString(),
    sidecar: {
      runtime: "python",
      buildId: transform.udf.artifact.buildId,
      artifactSha256: transform.udf.artifact.artifactSha256,
      dynamicallyScaled: true,
      deployedFunctionRequired: false
    },
    columns: [...new Set([
      ...rows.flatMap((row) => Object.keys(row)),
      ...Object.values(transform.outputColumns)
    ])],
    rows: outputRows
  };
}
