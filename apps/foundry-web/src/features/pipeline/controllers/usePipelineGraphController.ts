import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type {
  PipelineDataConnectionInputBinding,
  PipelineGraphJoinDraft,
  PipelineGraphUnionDraft,
  PipelineGraphRequest,
  PipelineGraphResponse
} from "#shared/pipeline";
import { PIPELINE_PREVIEW_DEFAULT_ROW_LIMIT } from "#shared/pipeline";
import type { ScopedPipelineUrl } from "../clients/pipelineApiClient";
import { loadPipelineGraph } from "../clients/pipelineGraphClient";

const emptyPipelineGraphUnions: PipelineGraphUnionDraft[] = [];

export interface UsePipelineGraphControllerInput {
  dataConnectionInputs: PipelineDataConnectionInputBinding[];
  dataConnectionAvailable: boolean;
  effectiveQuery: string;
  joinTransforms: PipelineGraphJoinDraft[];
  unionTransforms?: PipelineGraphUnionDraft[];
  scopedPipelineUrl: ScopedPipelineUrl;
}

export interface PipelineGraphController {
  loadGraphWithJoins: (joins: PipelineGraphJoinDraft[], unions?: PipelineGraphUnionDraft[]) => Promise<PipelineGraphResponse>;
  pipelineGraph: PipelineGraphResponse | null;
  pipelineGraphLoading: boolean;
}

export function pipelineGraphRequest(
  effectiveQuery: string,
  joins: PipelineGraphJoinDraft[],
  dataConnectionInputs: PipelineDataConnectionInputBinding[] = [],
  unions: PipelineGraphUnionDraft[] = []
): PipelineGraphRequest {
  return {
    query: effectiveQuery,
    joins,
    ...(unions.length ? { unions } : {}),
    ...(dataConnectionInputs.length ? { dataConnectionInputs } : {}),
    limit: PIPELINE_PREVIEW_DEFAULT_ROW_LIMIT
  };
}

export function usePipelineGraphController({
  dataConnectionInputs,
  dataConnectionAvailable,
  effectiveQuery,
  joinTransforms,
  unionTransforms = emptyPipelineGraphUnions,
  scopedPipelineUrl
}: UsePipelineGraphControllerInput): PipelineGraphController {
  const request = useMemo(() => pipelineGraphRequest(
    effectiveQuery,
    joinTransforms,
    dataConnectionInputs,
    unionTransforms
  ), [dataConnectionInputs, effectiveQuery, joinTransforms, unionTransforms]);
  const requestKey = useMemo(() => JSON.stringify(request), [request]);
  const graphRequestIdRef = useRef(0);
  const graphRequestControllerRef = useRef<AbortController | null>(null);
  const lastSuccessfulGraphRef = useRef<{
    key: string;
    response: PipelineGraphResponse;
  } | null>(null);
  const [graphState, setGraphState] = useState<{
    key: string;
    response: PipelineGraphResponse | null;
    settled: boolean;
  } | null>(null);
  const pipelineGraph = graphState?.key === requestKey ? graphState.response : null;
  const pipelineGraphLoading = Boolean(
    dataConnectionAvailable &&
    (graphState?.key !== requestKey || !graphState.settled)
  );

  const executeGraphRequest = useCallback(async (
    nextRequest: PipelineGraphRequest,
    nextRequestKey: string
  ) => {
    const nextRequestId = graphRequestIdRef.current + 1;
    graphRequestIdRef.current = nextRequestId;
    graphRequestControllerRef.current?.abort();
    const controller = new AbortController();
    graphRequestControllerRef.current = controller;
    setGraphState({ key: nextRequestKey, response: null, settled: false });
    try {
      const graphResponse = await loadPipelineGraph(
        scopedPipelineUrl,
        nextRequest,
        controller.signal
      );
      if (!controller.signal.aborted && graphRequestIdRef.current === nextRequestId) {
        lastSuccessfulGraphRef.current = { key: nextRequestKey, response: graphResponse };
        setGraphState({ key: nextRequestKey, response: graphResponse, settled: true });
      }
      return graphResponse;
    } catch (error) {
      if (!controller.signal.aborted && graphRequestIdRef.current === nextRequestId) {
        setGraphState({ key: nextRequestKey, response: null, settled: true });
      }
      throw error;
    } finally {
      if (graphRequestControllerRef.current === controller) {
        graphRequestControllerRef.current = null;
      }
    }
  }, [scopedPipelineUrl]);

  const loadGraphWithJoins = useCallback((
    joins: PipelineGraphJoinDraft[],
    unions: PipelineGraphUnionDraft[] = unionTransforms
  ) => {
    const nextRequest = pipelineGraphRequest(effectiveQuery, joins, dataConnectionInputs, unions);
    return executeGraphRequest(nextRequest, JSON.stringify(nextRequest));
  }, [dataConnectionInputs, effectiveQuery, executeGraphRequest, unionTransforms]);

  useEffect(() => {
    if (!dataConnectionAvailable) {
      graphRequestControllerRef.current?.abort();
      graphRequestControllerRef.current = null;
      lastSuccessfulGraphRef.current = null;
      setGraphState((current) => current?.key === requestKey && current.response === null && current.settled
        ? current
        : { key: requestKey, response: null, settled: true });
      return undefined;
    }
    const cached = lastSuccessfulGraphRef.current;
    if (cached?.key === requestKey) {
      setGraphState((current) => current?.key === requestKey && current.response === cached.response && current.settled
        ? current
        : { key: requestKey, response: cached.response, settled: true });
      return undefined;
    }
    void executeGraphRequest(request, requestKey).catch(() => undefined);
    return () => {
      graphRequestControllerRef.current?.abort();
      graphRequestControllerRef.current = null;
    };
  }, [
    dataConnectionAvailable,
    executeGraphRequest,
    requestKey
  ]);

  return {
    loadGraphWithJoins,
    pipelineGraph,
    pipelineGraphLoading
  };
}
