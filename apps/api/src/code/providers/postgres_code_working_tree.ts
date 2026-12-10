import type { CodeChangeSummary } from "../core/domain.js";
import type { PostgresCodeFileRecord } from "../repositories/code_persistence.js";

export function compareCodeWorkingTree(
  workingFiles: PostgresCodeFileRecord[],
  baselineFiles: PostgresCodeFileRecord[]
): CodeChangeSummary["files"] {
  const workingByPath = new Map(workingFiles.map((file) => [file.path, file]));
  const baselineByPath = new Map(baselineFiles.map((file) => [file.path, file]));
  return [...new Set([...workingByPath.keys(), ...baselineByPath.keys()])]
    .flatMap((path): CodeChangeSummary["files"] => {
      const working = workingByPath.get(path);
      const baseline = baselineByPath.get(path);
      const activeWorking = working && !working.deleted ? working : undefined;
      if (!baseline && !activeWorking) return [];
      if (!baseline && activeWorking) {
        return [{
          path,
          status: "added",
          language: activeWorking.language,
          modifiedAt: activeWorking.modifiedAt
        }];
      }
      if (baseline && !activeWorking) {
        return [{
          path,
          status: "deleted",
          language: baseline.language,
          modifiedAt: working?.modifiedAt ?? baseline.modifiedAt
        }];
      }
      if (
        baseline
        && activeWorking
        && (baseline.content !== activeWorking.content || baseline.language !== activeWorking.language)
      ) {
        return [{
          path,
          status: "modified",
          language: activeWorking.language,
          modifiedAt: activeWorking.modifiedAt
        }];
      }
      return [];
    })
    .sort((left, right) => left.path.localeCompare(right.path));
}
