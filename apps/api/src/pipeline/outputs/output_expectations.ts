import type {
  PipelineDatasetOutputContractEvidence,
  PipelineDatasetOutputExpectation,
  PipelineDeploymentArtifact
} from "#shared/pipeline";
import type { PipelineOutputWritePlan } from "./output_write_mode.js";

type OutputExpectationError = Error & { status?: number };
type ExpectationResult = PipelineDatasetOutputContractEvidence["expectations"][number];

function expectationError(message: string): OutputExpectationError {
  const error = new Error(message) as OutputExpectationError;
  error.status = 422;
  return error;
}

function columnIndexes(
  artifact: PipelineDeploymentArtifact,
  expectationId: string,
  columnKeys: string[]
): number[] {
  return columnKeys.map((columnKey) => {
    const index = artifact.columns.findIndex((column) => column.key === columnKey);
    if (index < 0) {
      throw expectationError(
        `pipeline output ${artifact.targetId} expectation ${expectationId} failed: references unavailable column ${columnKey}`
      );
    }
    if (artifact.columns.some((column, candidateIndex) => candidateIndex > index && column.key === columnKey)) {
      throw expectationError(
        `pipeline output ${artifact.targetId} expectation ${expectationId} failed: output column ${columnKey} is ambiguous`
      );
    }
    return index;
  });
}

function evaluateRowCount(
  artifact: PipelineDeploymentArtifact,
  expectation: Extract<
    PipelineDatasetOutputExpectation,
    { kind: "rowCountMinimum" | "rowCountMaximum" }
  >
): ExpectationResult {
  const passed = expectation.kind === "rowCountMinimum"
    ? artifact.rows.length >= expectation.threshold
    : artifact.rows.length <= expectation.threshold;
  if (!passed) {
    const bound = expectation.kind === "rowCountMinimum" ? "at least" : "at most";
    throw expectationError(
      `pipeline output ${artifact.targetId} expectation ${expectation.id} failed: row count ${artifact.rows.length}, expected ${bound} ${expectation.threshold}`
    );
  }
  return {
    id: expectation.id,
    kind: expectation.kind,
    status: "passed",
    observedValue: artifact.rows.length,
    checkedRowCount: artifact.rows.length
  };
}

function evaluateSingleColumn(
  artifact: PipelineDeploymentArtifact,
  expectation: Extract<
    PipelineDatasetOutputExpectation,
    { kind: "columnNonNull" | "columnUnique" }
  >
): ExpectationResult {
  const [index] = columnIndexes(artifact, expectation.id, [expectation.columnKey]);
  const values = artifact.rows.map((row) => row[index!] ?? "");
  const failureCount = expectation.kind === "columnNonNull"
    ? values.filter((value) => !value.trim()).length
    : values.length - new Set(values).size;
  if (failureCount) {
    const issue = expectation.kind === "columnNonNull" ? "null values" : "duplicate values";
    throw expectationError(
      `pipeline output ${artifact.targetId} expectation ${expectation.id} failed: ${failureCount} ${issue} in ${expectation.columnKey}`
    );
  }
  return {
    id: expectation.id,
    kind: expectation.kind,
    status: "passed",
    observedValue: 0,
    checkedRowCount: artifact.rows.length,
    columnKeys: [expectation.columnKey]
  };
}

function evaluatePrimaryKey(
  artifact: PipelineDeploymentArtifact,
  expectation: Extract<PipelineDatasetOutputExpectation, { kind: "primaryKey" }>
): ExpectationResult {
  if (!expectation.columnKeys.length) {
    throw expectationError(
      `pipeline output ${artifact.targetId} expectation ${expectation.id} requires primary key columns`
    );
  }
  const indexes = columnIndexes(artifact, expectation.id, expectation.columnKeys);
  const keys = artifact.rows.map((row, rowIndex) => {
    const values = indexes.map((index, columnIndex) => {
      const value = row[index] ?? "";
      if (!value.trim()) {
        throw expectationError(
          `pipeline output ${artifact.targetId} expectation ${expectation.id} failed: row ${rowIndex + 1} has an empty primary key value in ${expectation.columnKeys[columnIndex]}`
        );
      }
      return value;
    });
    return JSON.stringify(values);
  });
  const duplicateCount = keys.length - new Set(keys).size;
  if (duplicateCount) {
    throw expectationError(
      `pipeline output ${artifact.targetId} expectation ${expectation.id} failed: ${duplicateCount} duplicate primary keys`
    );
  }
  return {
    id: expectation.id,
    kind: expectation.kind,
    status: "passed",
    observedValue: 0,
    checkedRowCount: artifact.rows.length,
    columnKeys: expectation.columnKeys
  };
}

function evaluateExpectation(
  artifact: PipelineDeploymentArtifact,
  expectation: PipelineDatasetOutputExpectation
): ExpectationResult {
  if (expectation.kind === "rowCountMinimum" || expectation.kind === "rowCountMaximum") {
    return evaluateRowCount(artifact, expectation);
  }
  if (expectation.kind === "primaryKey") return evaluatePrimaryKey(artifact, expectation);
  if (expectation.kind === "columnNonNull" || expectation.kind === "columnUnique") {
    return evaluateSingleColumn(artifact, expectation);
  }
  throw expectationError(`pipeline output ${artifact.targetId} has an unsupported expectation`);
}

export function applyPipelineOutputArtifactExpectations(
  artifact: PipelineDeploymentArtifact
): PipelineDeploymentArtifact {
  const contract = artifact.outputContract;
  if (!contract) return artifact;
  const definitions = contract.expectationDefinitions ?? [];
  const expectations = definitions.map((expectation) =>
    evaluateExpectation(artifact, expectation));
  return {
    ...artifact,
    outputContract: { ...contract, expectations },
    provenance: {
      ...artifact.provenance,
      diagnostics: [
        ...artifact.provenance.diagnostics,
        `Validated ${expectations.length} output expectations across ${artifact.rows.length} active rows.`
      ]
    }
  };
}

export function applyPipelineOutputExpectations(
  plan: PipelineOutputWritePlan
): PipelineOutputWritePlan {
  const artifact = applyPipelineOutputArtifactExpectations(plan.artifact);
  if (artifact === plan.artifact) return plan;
  return {
    ...plan,
    artifact,
    fileArtifact: {
      ...plan.fileArtifact,
      outputContract: artifact.outputContract,
      provenance: artifact.provenance
    }
  };
}
