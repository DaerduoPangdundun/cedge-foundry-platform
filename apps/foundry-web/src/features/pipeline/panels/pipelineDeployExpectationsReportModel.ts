import type {
  PipelineDatasetOutputExpectation,
  PipelineDeploymentArtifact
} from "#shared/pipeline";

export type PipelineDeployExpectationReportItem = {
  id: string;
  kind: PipelineDatasetOutputExpectation["kind"];
  status: "passed";
  checkedRowCount?: number;
  columnKeys: string[];
  observedValue?: number;
  threshold?: number;
};

export type PipelineDeployExpectationReportGroup = {
  outputId: string;
  outputLabel: string;
  rowCount: number;
  items: PipelineDeployExpectationReportItem[];
};

export type PipelineDeployExpectationFailure = {
  expectationId: string;
  outputLabel: string;
  reason: string;
};

export function pipelineDeployExpectationReportGroups(
  artifacts: PipelineDeploymentArtifact[]
): PipelineDeployExpectationReportGroup[] {
  return artifacts.flatMap((artifact) => {
    const results = artifact.outputContract?.expectations ?? [];
    if (!results.length) return [];
    const definitions = new Map(
      (artifact.outputContract?.expectationDefinitions ?? []).map((definition) => [
        definition.id,
        definition
      ])
    );
    return [{
      outputId: artifact.targetId,
      outputLabel: artifact.datasetName,
      rowCount: artifact.rowCount,
      items: results.map((result) => {
        const definition = definitions.get(result.id);
        return {
          id: result.id,
          kind: result.kind,
          status: result.status,
          checkedRowCount: result.checkedRowCount,
          columnKeys: expectationColumnKeys(definition, result.columnKeys),
          observedValue: result.observedValue,
          threshold: definition && "threshold" in definition
            ? definition.threshold
            : undefined
        };
      })
    }];
  });
}

export function pipelineDeployExpectationFailure(
  error: string | null | undefined
): PipelineDeployExpectationFailure | null {
  if (!error) return null;
  const match = /^pipeline output (.+?) expectation (.+?) failed:\s*(.+)$/i.exec(error.trim());
  if (!match) return null;
  return {
    outputLabel: match[1] ?? "",
    expectationId: match[2] ?? "",
    reason: match[3] ?? ""
  };
}

function expectationColumnKeys(
  definition: PipelineDatasetOutputExpectation | undefined,
  resultColumnKeys: string[] | undefined
): string[] {
  if (resultColumnKeys?.length) return resultColumnKeys;
  if (!definition) return [];
  if ("columnKeys" in definition) return definition.columnKeys;
  if ("columnKey" in definition) return [definition.columnKey];
  return [];
}
