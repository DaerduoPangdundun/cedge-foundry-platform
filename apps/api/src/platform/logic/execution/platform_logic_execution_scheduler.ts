import type { LogicBlockDefinition } from "#shared/logic";
import { mapWithConcurrency } from "../../../core/limits/platform_concurrency.js";

const LOGIC_PARALLEL_OBJECT_READ_CONCURRENCY = 4;

export type LogicExecutionWave = {
  blocks: LogicBlockDefinition[];
  parallel: boolean;
};

/**
 * Preserves definition order while grouping only provably independent,
 * side-effect-free top-level object reads.
 *
 * Referenced queries, Search Around, child-bearing blocks, duplicate outputs,
 * and every non-query block remain sequential.
 */
export function logicRootExecutionWaves(
  blocks: readonly LogicBlockDefinition[]
): LogicExecutionWave[] {
  const blockIds = new Set(blocks.map((block) => block.id));
  const childCounts = new Map<string, number>();
  const outputCounts = new Map<string, number>();
  for (const block of blocks) {
    const parentBlockId = blockPlacement(block).parentBlockId;
    if (parentBlockId && blockIds.has(parentBlockId)) {
      childCounts.set(parentBlockId, (childCounts.get(parentBlockId) ?? 0) + 1);
    }
    if (block.outputKey) {
      outputCounts.set(block.outputKey, (outputCounts.get(block.outputKey) ?? 0) + 1);
    }
  }

  const roots = blocks.filter((block) => {
    const parentBlockId = blockPlacement(block).parentBlockId;
    return !parentBlockId || !blockIds.has(parentBlockId);
  });
  const waves: LogicExecutionWave[] = [];
  for (const block of roots) {
    if (parallelObjectRead(block, childCounts, outputCounts)) {
      const current = waves.at(-1);
      if (current?.parallel) {
        current.blocks.push(block);
      } else {
        waves.push({ blocks: [block], parallel: true });
      }
    } else {
      waves.push({ blocks: [block], parallel: false });
    }
  }
  return waves;
}

export function executeLogicParallelObjectReadWave<R>(
  blocks: readonly LogicBlockDefinition[],
  execute: (block: LogicBlockDefinition, index: number) => Promise<R>
): Promise<R[]> {
  return mapWithConcurrency(
    blocks,
    LOGIC_PARALLEL_OBJECT_READ_CONCURRENCY,
    execute
  );
}

function parallelObjectRead(
  block: LogicBlockDefinition,
  childCounts: ReadonlyMap<string, number>,
  outputCounts: ReadonlyMap<string, number>
): boolean {
  return (
    block.kind === "query_objects"
    && Boolean(block.outputKey)
    && outputCounts.get(block.outputKey!) === 1
    && !childCounts.has(block.id)
    && !(block.inputRefs?.length)
    && !Object.keys(block.inputBindings ?? {}).length
    && !block.objectQuery?.searchAround
  );
}

type LogicBlockPlacement = {
  parentBlockId?: string;
};

function blockPlacement(block: LogicBlockDefinition): LogicBlockPlacement {
  return block as LogicBlockDefinition & LogicBlockPlacement;
}
