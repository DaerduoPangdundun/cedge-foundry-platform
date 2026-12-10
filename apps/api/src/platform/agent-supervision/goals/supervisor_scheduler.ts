import { setTimeout, clearTimeout } from "node:timers";
import type { PlatformAgentProjectResourceFilters } from "../../agents/platform_agent_contract.js";
import type { AgentSupervisionService, SupervisedAgentJobLane } from "./supervisor_contracts.js";
import { supervisionProjectScopes } from "./supervisor_scope_config.js";

export interface AgentSupervisionSchedulerOptions {
  supervision: Pick<AgentSupervisionService, "advance" | "pendingJobs"> & Partial<Pick<AgentSupervisionService, "pollBusinessSources" | "reconcileSituations">>;
  jobs: SupervisedAgentJobLane;
  filters: PlatformAgentProjectResourceFilters;
  additionalProjectIds?: readonly string[];
  intervalMs?: number;
  logger?: Pick<Console, "warn">;
  setTimer?: (callback: () => void, ms: number) => ReturnType<typeof setTimeout>;
  clearTimer?: (timer: ReturnType<typeof setTimeout>) => void;
}

/** Reconciliation must remain responsive while the shared Job lane waits on providers. */
export function createAgentSupervisionScheduler(options: AgentSupervisionSchedulerOptions) {
  const scopes = supervisionProjectScopes(options.filters, options.additionalProjectIds);
  const intervalMs = Math.max(250, Math.min(60000, Math.trunc(options.intervalMs ?? 2000) || 2000));
  const setTimer = options.setTimer ?? ((callback: () => void, ms: number) => setTimeout(callback, ms));
  const clearTimer = options.clearTimer ?? ((handle: ReturnType<typeof setTimeout>) => clearTimeout(handle));
  const logger = options.logger ?? console;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let started = false;
  let reconciling = false;
  let draining = false;
  const pollingSources = new Set<number>();
  const reconcilingSituations = new Set<number>();
  let scopeCursor = 0;
  let generation = 0;
  let ticks = 0;
  let failures = 0;
  let lastError: string | undefined;
  let lastStartedAt: string | undefined;
  let lastFinishedAt: string | undefined;
  const report = (error: unknown) => {
    failures++;
    lastError = error instanceof Error ? error.message : String(error);
    logger.warn(`Agent supervision scheduler failed: ${lastError}`);
  };
  async function runOnce(): Promise<void> {
    if (reconciling) return;
    reconciling = true;
    lastStartedAt = new Date().toISOString();
    const epoch = generation;
    const failuresAtStart = failures;
    const orderedScopes = scopes.map((_, index) => (index + scopeCursor) % scopes.length);
    scopeCursor = (scopeCursor + 1) % scopes.length;
    try {
      for (const index of orderedScopes) {
        const filters = scopes[index];
        if (!reconcilingSituations.has(index) && options.supervision.reconcileSituations) {
          reconcilingSituations.add(index);
          void options.supervision.reconcileSituations(filters, () => epoch === generation)
            .catch(report).finally(() => { reconcilingSituations.delete(index); });
        }
        if (!pollingSources.has(index) && options.supervision.pollBusinessSources) {
          pollingSources.add(index);
          void options.supervision.pollBusinessSources(filters, () => epoch === generation)
            .catch(report).finally(() => { pollingSources.delete(index); });
        }
      }
      const advancedScopes: number[] = [];
      for (const index of orderedScopes) {
        if (epoch !== generation) return;
        try {
          await options.supervision.advance(scopes[index]);
          advancedScopes.push(index);
        } catch (error) {
          if (scopes.length === 1) throw error;
          report(error);
        }
      }
      ticks++;
      if (failures === failuresAtStart) lastError = undefined;
      if (epoch !== generation || draining) return;
      const jobs = [];
      for (const index of advancedScopes) {
        if (epoch !== generation) return;
        try {
          jobs.push(...await options.supervision.pendingJobs(scopes[index]));
        } catch (error) {
          if (scopes.length === 1) throw error;
          report(error);
        }
      }
      if (epoch !== generation || draining || !jobs.length) return;
      draining = true;
      // Deliberately do not await models: the next tick reconciles stop and cancellation.
      void options.jobs.runSupervisedJobs(jobs, () => epoch === generation).catch(report).finally(() => { draining = false; });
    } finally {
      reconciling = false;
      lastFinishedAt = new Date().toISOString();
    }
  }
  function schedule() {
    if (!started || timer) return;
    const epoch = generation;
    timer = setTimer(() => {
      // A callback already queued by the event loop may survive clearTimeout.
      if (!started || epoch !== generation) return;
      timer = undefined;
      void runOnce().catch(report).finally(() => { if (epoch === generation) schedule(); });
    }, intervalMs);
    timer?.unref?.();
  }
  return {
    start() { if (!started) { started = true; generation++; schedule(); } },
    stop() { started = false; generation++; if (timer) clearTimer(timer); timer = undefined; },
    runOnce,
    status: () => ({ started, running: reconciling || draining || pollingSources.size > 0 || reconcilingSituations.size > 0, reconciling, draining, pollingSources: pollingSources.size > 0, reconcilingSituations: reconcilingSituations.size > 0, scopeCount: scopes.length, intervalMs, ticks, failures, lastStartedAt, lastFinishedAt, ...(lastError ? { lastError } : {}) })
  };
}
export type AgentSupervisionScheduler = ReturnType<typeof createAgentSupervisionScheduler>;
