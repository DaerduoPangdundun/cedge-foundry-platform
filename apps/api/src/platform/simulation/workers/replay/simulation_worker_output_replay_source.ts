import type {
  SimulationWorkerResultEnvelope
} from "#shared/simulation";
import {
  normalizeSimulationWorkerResultEnvelope
} from "../contracts/simulation_worker_contract.js";
import type {
  SimulationWorkerResultRecord
} from "../../stores/simulation_worker_store.js";
import {
  resolveSimulationWorkerOutputReplay,
  type SimulationWorkerOutputReplayOutcome
} from "./simulation_worker_output_replay.js";
import type { SimulationProjectScope, SimulationRun } from "#shared/simulation";

export interface SimulationWorkerOutputReplaySourceQuery {
  jobId: string;
  outputHash: string;
  resultId: string;
  runId: string;
  tickIndex: number;
}

export type SimulationWorkerOutputReplaySourceLoadResult =
  | {
      kind: "found";
      replayedResult: SimulationWorkerResultEnvelope;
      sourceId: string;
    }
  | {
      kind: "not_found";
      sourceId: string;
    }
  | {
      kind: "unavailable";
      reason?: string;
      sourceId: string;
    };

export interface SimulationWorkerOutputReplaySource {
  loadWorkerOutput(
    query: SimulationWorkerOutputReplaySourceQuery,
    scope?: SimulationProjectScope
  ): Promise<SimulationWorkerOutputReplaySourceLoadResult>;
}

export interface ResolveSimulationWorkerOutputReplayFromSourceInput {
  result: SimulationWorkerResultRecord;
  run: Pick<SimulationRun, "currentTick" | "organizationId" | "runId" | "spaceId">;
  source: SimulationWorkerOutputReplaySource;
}

export type SimulationWorkerOutputReplaySourceOutcome =
  | (SimulationWorkerOutputReplayOutcome & {
      sourceId: string;
    })
  | {
      kind: "not_found";
      sourceId: string;
    }
  | {
      kind: "source_unavailable";
      reason?: string;
      sourceId: string;
    }
  | {
      errorMessage: string;
      kind: "invalid_replay";
      sourceId: string;
    };

export async function resolveSimulationWorkerOutputReplayFromSource(
  input: ResolveSimulationWorkerOutputReplayFromSourceInput
): Promise<SimulationWorkerOutputReplaySourceOutcome> {
  const loaded = await input.source.loadWorkerOutput(sourceQueryFromResult(input.result), input.run);
  if (loaded.kind === "not_found") {
    return {
      kind: "not_found",
      sourceId: loaded.sourceId
    };
  }
  if (loaded.kind === "unavailable") {
    return {
      kind: "source_unavailable",
      ...(loaded.reason ? { reason: loaded.reason } : {}),
      sourceId: loaded.sourceId
    };
  }

  try {
    const replayedResult = normalizeSimulationWorkerResultEnvelope(loaded.replayedResult, {
      jobId: input.result.jobId,
      runId: input.result.runId,
      tickIndex: input.result.tickIndex
    });
    const outcome = resolveSimulationWorkerOutputReplay({
      replayedResult,
      result: input.result,
      run: input.run
    });
    return {
      ...outcome,
      sourceId: loaded.sourceId
    };
  } catch (error) {
    return {
      errorMessage: error instanceof Error ? error.message : "simulation worker output replay is invalid",
      kind: "invalid_replay",
      sourceId: loaded.sourceId
    };
  }
}

function sourceQueryFromResult(result: SimulationWorkerResultRecord): SimulationWorkerOutputReplaySourceQuery {
  return {
    jobId: result.jobId,
    outputHash: result.outputHash,
    resultId: result.resultId,
    runId: result.runId,
    tickIndex: result.tickIndex
  };
}
