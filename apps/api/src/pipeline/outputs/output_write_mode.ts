import type { PipelineDeploymentArtifact } from "#shared/pipeline";

type OutputWriteModeError = Error & { status?: number };

export interface PipelineOutputWritePlan {
  artifact: PipelineDeploymentArtifact;
  fileArtifact: PipelineDeploymentArtifact;
  transactionType: "SNAPSHOT" | "APPEND";
}

function writeModeError(message: string): OutputWriteModeError {
  const error = new Error(message) as OutputWriteModeError;
  error.status = 422;
  return error;
}

function rowKey(
  artifact: PipelineDeploymentArtifact,
  row: string[],
  primaryKeyColumnKeys: string[]
): string {
  const values = primaryKeyColumnKeys.map((columnKey) => {
    const index = artifact.columns.findIndex((column) => column.key === columnKey);
    if (index < 0) throw writeModeError(`pipeline output ${artifact.targetId} primary key column ${columnKey} is unavailable`);
    const value = row[index] ?? "";
    if (!value.trim()) throw writeModeError(`pipeline output ${artifact.targetId} primary key column ${columnKey} contains an empty value`);
    return value;
  });
  return JSON.stringify(values);
}

function withWriteResult(
  artifact: PipelineDeploymentArtifact,
  activeRows: string[][],
  fileRows: string[][],
  input: {
    previousRowCount: number;
    transactionType: "SNAPSHOT" | "APPEND";
    duplicateRowCount?: number;
    existingKeyRowCount?: number;
    removedRowCount?: number;
    initialized: boolean;
  }
): PipelineOutputWritePlan {
  const outputContract = artifact.outputContract;
  if (!outputContract) throw writeModeError(`pipeline output ${artifact.targetId} has no output contract`);
  const writeResult = {
    transactionType: input.transactionType,
    previousRowCount: input.previousRowCount,
    inputRowCount: artifact.rows.length,
    activeRowCount: activeRows.length,
    writtenRowCount: fileRows.length,
    duplicateRowCount: input.duplicateRowCount ?? 0,
    existingKeyRowCount: input.existingKeyRowCount ?? 0,
    removedRowCount: input.removedRowCount ?? 0,
    initialized: input.initialized
  };
  const activeArtifact: PipelineDeploymentArtifact = {
    ...artifact,
    rowCount: activeRows.length,
    rows: activeRows,
    outputContract: { ...outputContract, writeResult }
  };
  return {
    artifact: activeArtifact,
    fileArtifact: {
      ...activeArtifact,
      rowCount: fileRows.length,
      rows: fileRows
    },
    transactionType: input.transactionType
  };
}

export function planPipelineOutputWrite(
  artifact: PipelineDeploymentArtifact,
  previousRows: string[][] | null
): PipelineOutputWritePlan {
  const contract = artifact.outputContract;
  if (!contract) {
    return { artifact, fileArtifact: artifact, transactionType: "SNAPSHOT" };
  }
  const initialized = previousRows === null;
  const previous = previousRows ?? [];
  const mode = contract.writeMode;
  if (initialized) {
    return withWriteResult(artifact, artifact.rows, artifact.rows, {
      previousRowCount: previous.length,
      transactionType: "SNAPSHOT",
      initialized
    });
  }
  if (mode === "default") {
    const evidence = artifact.defaultWriteModeEvidence;
    if (evidence?.appendEligible && evidence.deltaMaterialized) {
      return withWriteResult(artifact, [...previous, ...artifact.rows], artifact.rows, {
        previousRowCount: previous.length,
        transactionType: "APPEND",
        initialized: false
      });
    }
    return withWriteResult(artifact, artifact.rows, artifact.rows, {
      previousRowCount: previous.length,
      transactionType: "SNAPSHOT",
      initialized: false
    });
  }
  if (mode === "alwaysAppend" || mode === "changelog") {
    return withWriteResult(artifact, [...previous, ...artifact.rows], artifact.rows, {
      previousRowCount: previous.length,
      transactionType: "APPEND",
      initialized: false
    });
  }

  const primaryKeys = contract.primaryKeyColumnKeys ?? [];
  if (!primaryKeys.length) {
    throw writeModeError(`pipeline output ${artifact.targetId} write mode ${mode} requires primary key columns`);
  }
  const previousKeys = new Set(previous.map((row) => rowKey(artifact, row, primaryKeys)));

  if (mode === "appendOnlyNewRows") {
    const currentKeys = new Set<string>();
    const novelRows: string[][] = [];
    let duplicateRowCount = 0;
    let existingKeyRowCount = 0;
    for (const row of artifact.rows) {
      const key = rowKey(artifact, row, primaryKeys);
      if (previousKeys.has(key)) {
        existingKeyRowCount += 1;
      } else if (currentKeys.has(key)) {
        duplicateRowCount += 1;
      } else {
        currentKeys.add(key);
        novelRows.push(row);
      }
    }
    return withWriteResult(artifact, [...previous, ...novelRows], novelRows, {
      previousRowCount: previous.length,
      transactionType: "APPEND",
      duplicateRowCount,
      existingKeyRowCount,
      initialized: false
    });
  }

  if (mode === "snapshotDifference") {
    const novelRows = artifact.rows.filter((row) => !previousKeys.has(rowKey(artifact, row, primaryKeys)));
    return withWriteResult(artifact, novelRows, novelRows, {
      previousRowCount: previous.length,
      transactionType: "SNAPSHOT",
      existingKeyRowCount: artifact.rows.length - novelRows.length,
      initialized: false
    });
  }

  const currentByKey = new Map<string, string[]>();
  let duplicateRowCount = 0;
  if (mode === "snapshotReplace") {
    for (const row of artifact.rows) {
      const key = rowKey(artifact, row, primaryKeys);
      if (currentByKey.has(key)) duplicateRowCount += 1;
      currentByKey.set(key, row);
    }
  } else if (mode === "snapshotReplaceAndRemove") {
    const filterColumnKey = contract.postFilteringColumnKey;
    const filterIndex = artifact.columns.findIndex((column) => column.key === filterColumnKey);
    if (filterIndex < 0) throw writeModeError(`pipeline output ${artifact.targetId} post-filtering column is unavailable`);
    const grouped = new Map<string, { trueRows: string[][]; falseRows: string[][] }>();
    for (const row of artifact.rows) {
      const key = rowKey(artifact, row, primaryKeys);
      const group = grouped.get(key) ?? { trueRows: [], falseRows: [] };
      const normalized = (row[filterIndex] ?? "").trim().toLowerCase();
      if (normalized === "true") group.trueRows.push(row);
      else if (normalized === "false") group.falseRows.push(row);
      else throw writeModeError(`pipeline output ${artifact.targetId} post-filtering column contains a non-boolean value`);
      grouped.set(key, group);
    }
    for (const [key, group] of grouped) {
      if (group.trueRows.length) {
        currentByKey.set(key, group.trueRows.at(-1)!);
        duplicateRowCount += Math.max(0, group.trueRows.length - 1);
      }
    }
    const mentionedKeys = new Set(grouped.keys());
    const retainedPrevious = previous.filter((row) => !mentionedKeys.has(rowKey(artifact, row, primaryKeys)));
    const activeRows = [...retainedPrevious, ...currentByKey.values()];
    return withWriteResult(artifact, activeRows, activeRows, {
      previousRowCount: previous.length,
      transactionType: "SNAPSHOT",
      duplicateRowCount,
      existingKeyRowCount: previous.length - retainedPrevious.length,
      removedRowCount: [...grouped.values()].filter((group) => !group.trueRows.length && group.falseRows.length).length,
      initialized: false
    });
  } else {
    throw writeModeError(`pipeline output ${artifact.targetId} write mode ${mode} is unsupported`);
  }

  const retainedPrevious = previous.filter((row) => !currentByKey.has(rowKey(artifact, row, primaryKeys)));
  const activeRows = [...retainedPrevious, ...currentByKey.values()];
  return withWriteResult(artifact, activeRows, activeRows, {
    previousRowCount: previous.length,
    transactionType: "SNAPSHOT",
    duplicateRowCount,
    existingKeyRowCount: previous.length - retainedPrevious.length,
    initialized: false
  });
}
