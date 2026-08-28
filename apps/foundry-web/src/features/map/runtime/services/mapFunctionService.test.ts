import { beforeEach, describe, expect, it, vi } from "vitest";
import type { LogicFunctionRunResponse } from "#shared/logic";
import type { PlatformObjectRecord } from "#shared/objects";
import { apiPost } from "../../../../shared/api";
import type { MapFunctionStyleCandidate } from "../../model/functions/mapFunctionStyle";
import { runMapFunctionStyle } from "./mapFunctionService";

vi.mock("../../../../shared/api", () => ({
  apiGet: vi.fn(),
  apiPost: vi.fn()
}));

describe("Map Function service", () => {
  beforeEach(() => vi.mocked(apiPost).mockReset());

  it("sends a governed Object query binding instead of complete browser records", async () => {
    const response: LogicFunctionRunResponse = {
      ok: true,
      run: {
        runId: "run-one",
        functionId: "recommended-speed",
        functionVersion: "1.0.0",
        projectId: "project-one",
        status: "completed",
        mode: "read_only",
        startedAt: "2026-07-30T00:00:00.000Z",
        completedAt: "2026-07-30T00:00:01.000Z",
        input: {},
        outputs: {
          recommendedSpeed: {
            "vessel-one": 12,
            "vessel-two": 18
          }
        },
        blocks: [],
        trace: [],
        problems: [],
        proposalRequired: false,
        audit: {
          toolCalls: 0,
          actionProposals: 0,
          llmBlocks: 0
        }
      }
    };
    vi.mocked(apiPost).mockResolvedValue(response);
    const records: PlatformObjectRecord[] = [
      {
        objectTypeId: "Vessel",
        objectId: "vessel-one",
        properties: { speed: 10, payload: "not copied" }
      },
      {
        objectTypeId: "Vessel",
        objectId: "vessel-two",
        properties: { speed: 15, payload: "not copied" }
      }
    ];

    await expect(runMapFunctionStyle(
      candidate(),
      records,
      { projectId: "project-one" }
    )).resolves.toEqual({
      "vessel-one": 12,
      "vessel-two": 18
    });

    expect(apiPost).toHaveBeenCalledWith(
      "/api/v1/logic/runs?projectId=project-one",
      expect.objectContaining({
        input: {},
        inputBindings: {
          vessels: {
            kind: "object_query",
            objectTypeId: "Vessel",
            filterExpression: {
              kind: "object_ids",
              objectIds: ["vessel-one", "vessel-two"]
            },
            limit: 2
          }
        },
        mode: "read_only"
      }),
      { signal: expect.any(AbortSignal) }
    );
    expect(JSON.stringify(vi.mocked(apiPost).mock.calls[0]?.[1]))
      .not.toContain("not copied");

    const workshopCandidate = candidate();
    workshopCandidate.additionalInputs = [{
      id: "threshold",
      label: "Threshold",
      type: "number",
      required: true
    }];
    await expect(runMapFunctionStyle(
      workshopCandidate,
      records,
      { projectId: "project-one" },
      undefined,
      { threshold: 12 }
    )).resolves.toEqual({
      "vessel-one": 12,
      "vessel-two": 18
    });
    expect(vi.mocked(apiPost).mock.calls[1]?.[1]).toEqual(expect.objectContaining({
      input: { threshold: 12 }
    }));
    await expect(runMapFunctionStyle(
      workshopCandidate,
      records,
      { projectId: "project-one" }
    )).rejects.toThrow("Map Function argument is required: threshold");
  });
});

function candidate(): MapFunctionStyleCandidate {
  return {
    definition: {
      id: "recommended-speed",
      version: "1.0.0",
      projectBinding: { projectId: "project-one" }
    },
    objectInput: {
      id: "vessels",
      type: "object_set",
      objectTypeId: "Vessel"
    },
    output: {
      id: "recommendedSpeed",
      type: "object"
    },
    block: {
      id: "batch",
      kind: "create_variable",
      batchCalculation: {
        sourceRef: "vessels",
        identityPath: "objectId"
      }
    }
  } as MapFunctionStyleCandidate;
}
