import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { apiGet, apiPost, apiPut } from "./api";
import { withProjectIdQuery } from "./project-query";
import type { OntologyHealthResponse } from "./types";

type HealthScope = { projectId?: string; branchId: string; registryVersion?: string; enabled: boolean };
type HealthOperation = { kind: "load" | "evaluate" } | { kind: "more"; cursor: string } | {
  kind: "triage";
  issueId: string;
  status: "open" | "acknowledged" | "waived";
  remediation?: string;
};
type HealthRequest = { scope: HealthScope; controller: AbortController; pending: boolean };
type HealthSnapshot = {
  scope: HealthScope;
  report: OntologyHealthResponse | null;
  operation?: HealthOperation;
  error?: string;
  scopeUnavailable?: boolean;
  mutation?: OntologyHealthResponse;
};

const HEALTH_PAGE_SIZE = 100;

function healthPath(path: string, scope: HealthScope, query?: string, cursor?: string): string {
  const parameters = new URLSearchParams({ limit: String(HEALTH_PAGE_SIZE) });
  if (query) parameters.set("query", query);
  if (cursor) parameters.set("cursor", cursor);
  return withProjectIdQuery(`${path}?${parameters}`, scope.projectId, scope.branchId === "main" ? undefined : scope.branchId);
}

function appendHealthObservations(previous: OntologyHealthResponse, next: OntologyHealthResponse["observations"]) {
  const byId = new Map(previous.observations.map(item => [item.issueId, item]));
  for (const item of next) byId.set(item.issueId, item);
  return [...byId.values()];
}

function mergeHealthResponse(operation: HealthOperation, previous: OntologyHealthResponse | null, next: OntologyHealthResponse): OntologyHealthResponse {
  if (!previous) return next;
  if (operation.kind === "more") return { ...next, observations: appendHealthObservations(previous, next.observations) };
  if (operation.kind !== "triage" || !next.updatedObservation || previous.nextCursor === undefined) return next;
  const observations = appendHealthObservations(previous, [...next.observations, next.updatedObservation]);
  return { ...next, observations, nextCursor: previous.nextCursor ?? (observations.length < next.summary.total ? next.nextCursor : null) };
}

function matchesHealthScope(report: OntologyHealthResponse, { projectId, branchId }: HealthScope): boolean {
  if (!report.scope) return branchId === "main";
  return report.scope.projectId === projectId
    && (report.scope.branchId === branchId || report.scope.branchReference === branchId);
}

export function useOntologyHealth(projectId: string | undefined, branchId: string, registryVersion?: string, enabled = true) {
  const scope = useMemo(() => ({ projectId, branchId, registryVersion, enabled }), [projectId, branchId, registryVersion, enabled]);
  const activeRequest = useRef<HealthRequest | null>(null);
  const [snapshot, setSnapshot] = useState<HealthSnapshot>();
  const current = snapshot?.scope === scope ? snapshot : undefined;

  const run = useCallback(async (request: HealthRequest, operation: HealthOperation, previous?: HealthSnapshot) => {
    const { scope, controller: { signal } } = request;
    if (activeRequest.current !== request || signal.aborted || request.pending) return false;
    const report = previous?.report ?? null;
    const mutation = previous?.mutation;
    request.pending = true;
    setSnapshot({ scope, report, mutation, operation });
    const scopedPath = (path: string) => healthPath(path, scope, undefined, operation.kind === "more" ? operation.cursor : undefined);
    try {
      const next = operation.kind === "triage"
        ? await apiPut<OntologyHealthResponse>(scopedPath(`/api/ontology/health/${encodeURIComponent(operation.issueId)}`), {
          projectId: scope.projectId,
          status: operation.status,
          ...(operation.remediation?.trim() ? { remediation: operation.remediation.trim() } : {})
        }, { signal })
        : operation.kind === "evaluate"
          ? await apiPost<OntologyHealthResponse>(scopedPath("/api/ontology/health/evaluate"), {}, { signal })
          : await apiGet<OntologyHealthResponse>(scopedPath("/api/ontology/health"), { signal });
      if (signal.aborted) return false;
      if (!matchesHealthScope(next, scope)) {
        setSnapshot({ scope, report: null, scopeUnavailable: true });
        return false;
      }
      setSnapshot({ scope, report: mergeHealthResponse(operation, report, next),
        mutation: operation.kind === "triage" || operation.kind === "evaluate" ? next : mutation });
      return true;
    } catch (error) {
      if (!signal.aborted) setSnapshot({ scope, report, mutation, error: error instanceof Error ? error.message : String(error) });
      return false;
    } finally {
      request.pending = false;
    }
  }, []);

  useEffect(() => {
    if (!scope.enabled) return;
    const request = { scope, controller: new AbortController(), pending: false };
    activeRequest.current = request;
    void run(request, { kind: "load" });
    return () => request.controller.abort();
  }, [run, scope]);

  const readSearchPage = useCallback(async (query: string, cursor: string | undefined, signal: AbortSignal) => {
    const report = await apiGet<OntologyHealthResponse>(healthPath("/api/ontology/health", scope, query, cursor), { signal });
    return matchesHealthScope(report, scope) ? report : null;
  }, [scope]);

  return {
    report: current?.report ?? null,
    error: current?.error,
    scopeUnavailable: current?.scopeUnavailable ?? false,
    loading: !current || current.operation?.kind === "load",
    evaluating: current?.operation?.kind === "evaluate",
    loadingMore: current?.operation?.kind === "more",
    mutation: current?.mutation,
    readSearchPage,
    updatingIssueId: current?.operation?.kind === "triage" ? current.operation.issueId : null,
    refresh() {
      const request = activeRequest.current;
      if (!scope.projectId || request?.scope !== scope) return;
      // A legacy response cannot authorize an evaluation in a named branch.
      const kind = scope.branchId !== "main" && !current?.report ? "load" : "evaluate";
      void run(request, { kind }, current);
    },
    loadMore() {
      const request = activeRequest.current;
      const cursor = current?.report?.nextCursor;
      if (request?.scope === scope && cursor) void run(request, { kind: "more", cursor }, current);
    },
    updateIssue(issueId: string, status: "open" | "acknowledged" | "waived", remediation?: string) {
      const request = activeRequest.current;
      if (!scope.projectId || request?.scope !== scope || !current?.report) return Promise.resolve(false);
      return run(request, { kind: "triage", issueId, status, remediation }, current);
    }
  };
}

export type OntologyHealthState = ReturnType<typeof useOntologyHealth>;

type HealthSearchRequest = {
  query: string;
  read: OntologyHealthState["readSearchPage"];
  mutation: OntologyHealthState["mutation"];
  controller: AbortController;
  pending: boolean;
};

export function useOntologyHealthSearch(state: OntologyHealthState, input: string) {
  const { readSearchPage, mutation } = state;
  const query = state.report?.nextCursor !== undefined ? input.trim() : "";
  const active = useRef<HealthSearchRequest | null>(null);
  const [result, setResult] = useState<{
    request: HealthSearchRequest;
    report: OntologyHealthResponse | null;
    error?: string;
    scopeUnavailable?: boolean;
    pending?: boolean;
  }>();
  const current = result?.request.query === query && result.request.read === readSearchPage
    && result.request.mutation === mutation ? result : undefined;

  const load = useCallback(async (request: HealthSearchRequest, previous?: OntologyHealthResponse) => {
    const { signal } = request.controller;
    if (signal.aborted || request.pending) return;
    request.pending = true;
    setResult({ request, report: previous ?? null, pending: true });
    try {
      const report = await request.read(request.query, previous?.nextCursor ?? undefined, signal);
      if (signal.aborted) return;
      if (!report) setResult({ request, report: null, scopeUnavailable: true });
      else setResult({ request, report: previous ? { ...report, observations: appendHealthObservations(previous, report.observations) } : report });
    } catch (error) {
      if (!signal.aborted) setResult({ request, report: previous ?? null, error: error instanceof Error ? error.message : String(error) });
    } finally {
      request.pending = false;
    }
  }, []);

  useEffect(() => {
    if (!query) return;
    const request = { query, read: readSearchPage, mutation, controller: new AbortController(), pending: false };
    active.current = request;
    const timer = window.setTimeout(() => void load(request), 180);
    return () => {
      window.clearTimeout(timer);
      request.controller.abort();
    };
  }, [load, query, readSearchPage, mutation]);

  return {
    enabled: Boolean(query),
    report: current?.report ?? null,
    error: current?.error,
    scopeUnavailable: current?.scopeUnavailable ?? false,
    loading: Boolean(query) && (!current || current.pending && !current.report),
    loadingMore: Boolean(current?.pending && current.report),
    loadMore() {
      if (current?.request === active.current && current?.report?.nextCursor) void load(current.request, current.report);
    }
  };
}
