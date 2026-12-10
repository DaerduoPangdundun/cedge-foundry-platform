import type {
  SimulationProjectScope,
  SimulationWorkerResultEnvelope
} from "#shared/simulation";
import type {
  NormalizedSimulationWorkerResultEnvelope
} from "../workers/contracts/simulation_worker_contract.js";
import type {
  SimulationWorkerOutputReplaySource,
  SimulationWorkerOutputReplaySourceQuery
} from "../workers/replay/simulation_worker_output_replay_source.js";
import { platformTenantScope } from "../../tenancy/platform_tenant_scope.js";

export interface MemorySimulationWorkerOutputReplaySource
  extends SimulationWorkerOutputReplaySource {
  putWorkerOutputReplay(input: {
    receivedAt: string;
    replayedResult: SimulationWorkerResultEnvelope | NormalizedSimulationWorkerResultEnvelope;
    resultId: string;
  }, scope?: SimulationProjectScope): Promise<NormalizedSimulationWorkerResultEnvelope>;
}

export function createMemorySimulationWorkerOutputReplaySource(
  sourceId = "memory-worker-output-replay",
  defaultScope: SimulationProjectScope = {}
): MemorySimulationWorkerOutputReplaySource {
  const records = new Map<string, NormalizedSimulationWorkerResultEnvelope>();
  return {
    async loadWorkerOutput(query, scope) {
      const replayedResult = records.get(replayKey(query.resultId, defaultScope, scope));
      return replayedResult && replayMatchesQuery(replayedResult, query)
        ? {
            kind: "found",
            replayedResult: clone(replayedResult),
            sourceId
          }
        : {
            kind: "not_found",
            sourceId
          };
    },

    async putWorkerOutputReplay(input, scope) {
      const saved = clone(input.replayedResult as NormalizedSimulationWorkerResultEnvelope);
      records.set(replayKey(input.resultId, defaultScope, scope), saved);
      return clone(saved);
    }
  };
}

function replayKey(
  resultId: string,
  defaultScope: SimulationProjectScope,
  scope?: SimulationProjectScope
): string {
  const tenant = platformTenantScope({ ...defaultScope, ...scope });
  return `${tenant.organizationId}\0${tenant.spaceId}\0${resultId}`;
}

function replayMatchesQuery(
  replayedResult: NormalizedSimulationWorkerResultEnvelope,
  query: SimulationWorkerOutputReplaySourceQuery
): boolean {
  return replayedResult.jobId === query.jobId
    && replayedResult.runId === query.runId
    && replayedResult.tickIndex === query.tickIndex
    && replayedResult.outputHash === query.outputHash;
}

function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}
