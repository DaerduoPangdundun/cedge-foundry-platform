import {
  applyPipelineTabularCleaningStep,
  PIPELINE_UNION_MAX_INPUTS,
  pipelineDefaultRightJoinColumnKeys,
  pipelineRelationalJoinKeyIndexes,
  pipelineRelationalJoinRows
} from "#shared/pipeline";
import type { DataConnectionSecurityMarkings } from "#shared/data-connection";
import type {
  PipelineDeploymentArtifact,
  PipelineGraphJoinTransform,
  PipelineGraphNode,
  PipelineGraphUnionTransform,
  PipelineLocalTransformRecord,
  PipelinePreviewColumn,
  PipelineWorkspaceState
} from "#shared/pipeline";
import { mergePipelineSecurityValues } from "../preview/preview_security.js";

export interface PipelineTabularMaterialization {
  columns: PipelinePreviewColumn[];
  rows: string[][];
  sourceIds: string[];
  diagnostics: string[];
  syncIds?: string[];
  security?: DataConnectionSecurityMarkings;
  inputDatasetFiles?: PipelineDeploymentArtifact["provenance"]["inputDatasetFiles"];
}

type WorkspaceCombination =
  | { kind: "join"; record: PipelineGraphJoinTransform; inputIds: string[] }
  | { kind: "union"; record: PipelineGraphUnionTransform; inputIds: string[] };

export function pipelineWorkspaceCombinations(workspace: PipelineWorkspaceState, graphNodes: Map<string, PipelineGraphNode>) {
  const combinations = new Map<string, WorkspaceCombination>();
  for (const join of workspace.localJoins) {
    combinations.set(join.id, { kind: "join", record: join, inputIds: [join.leftNodeId, join.rightNodeId] });
  }
  for (const union of workspace.localUnions ?? []) {
    combinations.set(union.id, { kind: "union", record: union, inputIds: [...new Set(union.inputNodeIds)] });
  }
  const transformIds = new Set(workspace.localTransforms.map((transform) => transform.id));
  const isWorkspaceInput = (id: string) => transformIds.has(id) || id.startsWith("local-upload:");
  const backendReady: string[] = [];
  const pendingInputs = new Map<string, number>();
  const downstreamByInput = new Map<string, string[]>();
  for (const [id, combination] of combinations) {
    const request = graphNodes.get(id)?.previewRequest;
    if (!request || isWorkspaceInput(id) || combination.inputIds.some(isWorkspaceInput)) continue;
    const needsWorkspaceOptions = combination.kind === "union"
      ? request.union?.inputs.length !== combination.inputIds.length
      : combination.record.rightPrefix !== undefined || combination.record.rightSelectedColumnKeys !== undefined;
    if (needsWorkspaceOptions) continue;

    const upstream = combination.inputIds.filter((inputId) => combinations.has(inputId));
    pendingInputs.set(id, upstream.length);
    if (!upstream.length) backendReady.push(id);
    for (const inputId of upstream) {
      const dependents = downstreamByInput.get(inputId);
      if (dependents) dependents.push(id);
      else downstreamByInput.set(inputId, [id]);
    }
  }

  // A combination can use the backend only after all its combination inputs can.
  // Cycles and paths through workspace inputs remain with the workspace materializer.
  for (let index = 0; index < backendReady.length; index += 1) {
    for (const dependent of downstreamByInput.get(backendReady[index]!) ?? []) {
      const count = pendingInputs.get(dependent)! - 1;
      pendingInputs.set(dependent, count);
      if (!count) backendReady.push(dependent);
    }
  }
  const backendIds = new Set(backendReady);
  return new Map([...combinations].filter(([id]) => !backendIds.has(id)));
}

function transformError(transformId: string, detail: string): Error & { status: number } {
  return Object.assign(new Error(`pipeline transform ${transformId}: ${detail}`), { status: 422 });
}

function applyTransform(
  transform: PipelineLocalTransformRecord,
  input: PipelineTabularMaterialization
): PipelineTabularMaterialization {
  if (!transform.steps.length) return input;
  let result = { columns: input.columns, rows: input.rows };
  for (const [index, step] of transform.steps.entries()) {
    let cleaned: typeof result | undefined;
    try {
      cleaned = applyPipelineTabularCleaningStep(result, step, { requireColumns: true });
    } catch (error) {
      const detail = error instanceof Error ? error.message : String(error);
      throw transformError(transform.id, `step ${index + 1} (${step.kind}): ${detail}`);
    }
    if (!cleaned) {
      throw transformError(transform.id, `step ${index + 1} (${step.kind}) is unavailable in the full-data build`);
    }
    result = cleaned;
  }
  if (!result.columns.length || new Set(result.columns.map((column) => column.key)).size !== result.columns.length) {
    throw transformError(transform.id, "the resulting column schema is empty or has duplicates");
  }
  return {
    ...input,
    ...result,
    diagnostics: [
      ...input.diagnostics,
      `Executed ${transform.steps.length} saved cleaning step(s) at ${transform.id} against ${input.rows.length} input rows, producing ${result.rows.length} rows.`
    ]
  };
}

function combinationError(node: WorkspaceCombination, detail: string, status = 422): Error & { status: number } {
  return Object.assign(new Error(`pipeline ${node.kind} ${node.record.id}: ${detail}`), { status });
}

function combineTabularInputs(node: WorkspaceCombination, inputs: PipelineTabularMaterialization[]): PipelineTabularMaterialization {
  const first = inputs[0]!;
  let columns: PipelinePreviewColumn[];
  let rows: string[][];
  if (node.kind === "union") {
    const mismatch = inputs.findIndex((input) => input.columns.length !== first.columns.length
      || input.columns.some((column, index) => column.key !== first.columns[index]?.key || column.type !== first.columns[index]?.type));
    if (mismatch >= 0) {
      throw combinationError(node, `input ${mismatch + 1} must have the same ordered columns and types as input 1`);
    }
    columns = first.columns;
    rows = inputs.flatMap((input) => input.rows);
  } else {
    const right = inputs[1]!;
    const join = node.record;
    if (join.joinType === "knn") throw combinationError(node, "KNN requires a backend vector-distance runtime");
    const keys = pipelineRelationalJoinKeyIndexes(first.columns, right.columns, join);
    if (!keys) throw combinationError(node, `join keys could not be resolved: ${join.leftKey} = ${join.rightKey}`);
    const selected = new Set(join.rightSelectedColumnKeys ?? pipelineDefaultRightJoinColumnKeys(first.columns, right.columns, join));
    const projection = right.columns.flatMap((column, index) => selected.has(column.key) ? [index] : []);
    if (projection.length !== selected.size) throw combinationError(node, "one or more selected right columns are unavailable");
    const prefix = join.rightPrefix ?? "";
    columns = [...first.columns, ...projection.map((index) => {
      const column = right.columns[index]!;
      return prefix ? { ...column, key: `${prefix}${column.key}`, label: `${prefix}${column.label}` } : column;
    })];
    if (new Set(columns.map((column) => column.key)).size !== columns.length) {
      throw combinationError(node, "output columns have duplicate keys; choose a different right column prefix");
    }
    rows = pipelineRelationalJoinRows(first.rows, right.rows, keys, join.joinType,
      first.columns.length, right.columns.length, projection);
  }

  const files = inputs.flatMap((input) => input.inputDatasetFiles ?? []);
  const filePins = new Map<string, (typeof files)[number]>();
  for (const file of files) {
    const key = JSON.stringify([file.resourceId, file.fileId]);
    const prior = filePins.get(key);
    if (prior && prior.sha256 !== file.sha256) {
      throw combinationError(node, `input file ${file.fileId} changed between reads`, 409);
    }
    filePins.set(key, file);
  }
  const inputDatasetFiles = [...filePins.values()];
  return {
    columns,
    rows,
    sourceIds: [...new Set(inputs.flatMap((input) => input.sourceIds))],
    syncIds: [...new Set(inputs.flatMap((input) => input.syncIds ?? []))],
    security: mergePipelineSecurityValues(inputs.map((input) => input.security)),
    ...(inputDatasetFiles.length ? { inputDatasetFiles } : {}),
    diagnostics: [...new Set(inputs.flatMap((input) => input.diagnostics)),
      `Executed ${node.kind} ${node.record.id} on ${inputs.map((input) => input.rows.length).join(", ")} input rows, producing ${rows.length} rows.`]
  };
}

export function createPipelineTabularMaterializer(
  transforms: PipelineLocalTransformRecord[],
  combinations: Map<string, WorkspaceCombination>,
  loadInput: (nodeId: string) => Promise<PipelineTabularMaterialization>
) {
  const transformById = new Map(transforms.map((transform) => [transform.id, transform]));
  const results = new Map<string, Promise<PipelineTabularMaterialization>>();

  async function materializeInput(nodeId: string): Promise<PipelineTabularMaterialization> {
    const input = await loadInput(nodeId);
    const { columns, rows } = input;
    if (!columns.length || columns.some((column) => !column.key || !column.type)
      || new Set(columns.map((column) => column.key)).size !== columns.length
      || rows.some((row) => row.length !== columns.length)) {
      throw Object.assign(new Error(`pipeline input ${nodeId} materialization returned an inconsistent column schema`), { status: 422 });
    }
    return input;
  }

  return (rootId: string): Promise<PipelineTabularMaterialization> => {
    const cached = results.get(rootId);
    if (cached) return cached;

    const pending = [{ nodeId: rootId, expanded: false }];
    const visiting = new Set<string>();
    const planned = new Set<string>();
    // Finish planning before reading inputs so a back edge cannot start a partial build.
    while (pending.length) {
      const { nodeId, expanded } = pending.pop()!;
      if (expanded) {
        visiting.delete(nodeId);
        planned.add(nodeId);
        continue;
      }
      if (visiting.has(nodeId)) {
        return Promise.reject(Object.assign(new Error(`pipeline input ${nodeId}: the upstream path contains a cycle`), { status: 422 }));
      }
      if (results.has(nodeId) || planned.has(nodeId)) continue;
      const transform = transformById.get(nodeId);
      const combination = combinations.get(nodeId);
      const inputIds = transform ? [transform.sourceNodeId] : combination?.inputIds ?? [];
      if (!transform && combination?.kind === "union"
        && (inputIds.length < 2 || inputIds.length > PIPELINE_UNION_MAX_INPUTS)) {
        return Promise.reject(combinationError(combination, `requires between 2 and ${PIPELINE_UNION_MAX_INPUTS} distinct inputs`));
      }
      visiting.add(nodeId);
      pending.push({ nodeId, expanded: true });
      for (let index = inputIds.length - 1; index >= 0; index -= 1) {
        pending.push({ nodeId: inputIds[index]!, expanded: false });
      }
    }

    for (const nodeId of planned) {
      const transform = transformById.get(nodeId);
      const combination = combinations.get(nodeId);
      let result: Promise<PipelineTabularMaterialization>;
      if (transform) {
        result = results.get(transform.sourceNodeId)!.then((input) => applyTransform(transform, input));
      } else if (combination) {
        result = Promise.all(combination.inputIds.map((id) => results.get(id)!))
          .then((inputs) => combineTabularInputs(combination, inputs));
      } else {
        result = Promise.resolve().then(() => materializeInput(nodeId));
      }
      results.set(nodeId, result);
    }
    return results.get(rootId)!;
  };
}
