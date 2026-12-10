import type { LogicValueType } from "../logic/logic_value_types.js";

export interface PipelinePythonFunctionUdfParameter {
  id: string;
  label: string;
  type: LogicValueType;
  required: boolean;
}

export interface PipelinePythonFunctionUdf {
  functionId: string;
  functionRid?: string;
  apiName?: string;
  title: string;
  version: string;
  runtime: "python";
  executionMode: "pipeline_sidecar";
  requiresDeployment: false;
  artifact: {
    buildId: string;
    artifactSha256: string;
    entrypoint: string;
    functionName: string;
  };
  inputs: PipelinePythonFunctionUdfParameter[];
  outputs: PipelinePythonFunctionUdfParameter[];
  sourceIds: string[];
}

export type PipelinePythonFunctionUdfInputBinding =
  | { kind: "column"; columnKey: string }
  | { kind: "parameter"; value: unknown };

export interface PipelinePythonFunctionUdfTransform {
  udf: PipelinePythonFunctionUdf;
  inputBindings: Record<string, PipelinePythonFunctionUdfInputBinding>;
  outputColumns: Record<string, string>;
}

export interface PipelinePythonFunctionUdfPreview {
  ok: true;
  kind: "pipeline_python_function_udf_preview";
  generatedAt: string;
  sidecar: {
    runtime: "python";
    buildId: string;
    artifactSha256: string;
    dynamicallyScaled: true;
    deployedFunctionRequired: false;
  };
  columns: string[];
  rows: Array<Record<string, unknown>>;
}
