import type { LogicBlockDefinition, LogicFunctionVersionRecord } from "../../../../shared/types";

export type LogicVersionBlockChangeKind = "added" | "removed" | "modified";

export interface LogicVersionBlockChange {
  blockId: string;
  kind: LogicVersionBlockChangeKind;
  before?: LogicBlockDefinition;
  after?: LogicBlockDefinition;
}

export interface LogicVersionComparison {
  baselineVersion: string;
  targetVersion: string;
  added: number;
  removed: number;
  modified: number;
  changes: LogicVersionBlockChange[];
}

/**
 * Compare the persisted block definitions, ignoring object-key ordering while
 * preserving array ordering. Block ids are the stable identity in a Logic
 * definition, so a change is reported as added, removed, or modified rather
 * than inferred from presentation order.
 */
export function compareLogicVersions(
  baseline: LogicFunctionVersionRecord,
  target: LogicFunctionVersionRecord
): LogicVersionComparison {
  const baselineById = new Map(baseline.definition.blocks.map((block) => [block.id, block]));
  const targetById = new Map(target.definition.blocks.map((block) => [block.id, block]));
  const changes: LogicVersionBlockChange[] = [];

  for (const [blockId, before] of baselineById) {
    const after = targetById.get(blockId);
    if (!after) {
      changes.push({ blockId, kind: "removed", before });
    } else if (stableSerialize(before) !== stableSerialize(after)) {
      changes.push({ blockId, kind: "modified", before, after });
    }
  }

  for (const [blockId, after] of targetById) {
    if (!baselineById.has(blockId)) changes.push({ blockId, kind: "added", after });
  }

  return {
    baselineVersion: baseline.version,
    targetVersion: target.version,
    added: changes.filter((change) => change.kind === "added").length,
    removed: changes.filter((change) => change.kind === "removed").length,
    modified: changes.filter((change) => change.kind === "modified").length,
    changes
  };
}

function stableSerialize(value: unknown): string {
  return JSON.stringify(sortObjectKeys(value)) ?? "undefined";
}

function sortObjectKeys(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(sortObjectKeys);
  if (!value || typeof value !== "object") return value;
  return Object.fromEntries(
    Object.entries(value as Record<string, unknown>)
      .sort(([left], [right]) => left.localeCompare(right))
      .map(([key, entry]) => [key, sortObjectKeys(entry)])
  );
}
