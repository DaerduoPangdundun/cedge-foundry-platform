import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { LogicBlockDefinition } from "#shared/logic";
import {
  executeLogicParallelObjectReadWave,
  logicRootExecutionWaves
} from "./platform_logic_execution_scheduler.js";

describe("Logic execution scheduler", () => {
  it("groups consecutive independent top-level object reads", () => {
    const blocks = [
      queryBlock("wind-speed", "windSpeed"),
      queryBlock("wind-direction", "windDirection"),
      {
        id: "calculate",
        kind: "create_variable",
        label: "Calculate",
        outputKey: "result",
        inputBindings: {
          speed: "windSpeed",
          direction: "windDirection"
        }
      }
    ] satisfies LogicBlockDefinition[];

    assert.deepEqual(
      logicRootExecutionWaves(blocks).map((wave) => ({
        ids: wave.blocks.map((block) => block.id),
        parallel: wave.parallel
      })),
      [
        { ids: ["wind-speed", "wind-direction"], parallel: true },
        { ids: ["calculate"], parallel: false }
      ]
    );
  });

  it("keeps referenced, Search Around, and child-bearing queries sequential", () => {
    const referenced = {
      ...queryBlock("referenced", "referencedOutput"),
      inputRefs: ["upstream"]
    };
    const searchAround = {
      ...queryBlock("linked", "linkedOutput"),
      objectQuery: {
        ...queryBlock("unused", "unused").objectQuery!,
        searchAround: {
          sourceRef: "sources",
          linkTypeId: "source-target",
          direction: "outgoing" as const,
          sourceLimit: 10
        }
      }
    };
    const parent = queryBlock("parent", "parentOutput");
    const child = {
      ...queryBlock("child", "childOutput"),
      parentBlockId: "parent"
    } as LogicBlockDefinition;

    assert.deepEqual(
      logicRootExecutionWaves([referenced, searchAround, parent, child])
        .map((wave) => ({
          ids: wave.blocks.map((block) => block.id),
          parallel: wave.parallel
        })),
      [
        { ids: ["referenced"], parallel: false },
        { ids: ["linked"], parallel: false },
        { ids: ["parent"], parallel: false }
      ]
    );
  });

  it("bounds independent object-read execution and preserves definition order", async () => {
    let active = 0;
    let peak = 0;
    const blocks = Array.from({ length: 24 }, (_, index) => queryBlock(`read-${index}`, `output-${index}`));

    const completed = await executeLogicParallelObjectReadWave(blocks, async (block, index) => {
      active += 1;
      peak = Math.max(peak, active);
      await new Promise<void>((resolve) => setTimeout(resolve, index % 3 === 0 ? 6 : 2));
      active -= 1;
      return block.id;
    });

    assert.equal(peak, 4);
    assert.deepEqual(completed, blocks.map((block) => block.id));
  });
});

function queryBlock(id: string, outputKey: string): LogicBlockDefinition {
  return {
    id,
    kind: "query_objects",
    label: id,
    outputKey,
    objectQuery: {
      objectTypeId: "Observation",
      limit: 1,
      scanLimit: 100,
      resultMode: "first"
    }
  };
}
