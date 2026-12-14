import {
  platformActionAttachmentCleanupSchedulerConfig,
  platformAgentJobSchedulerConfig,
  platformAgentSupervisionConfig,
  platformAgentSessionCleanupSchedulerConfig,
  platformDataConnectionSyncSchedulerConfig,
  platformLogicMonitorSchedulerConfig,
  platformMarketplaceReconciliationSchedulerConfig,
  platformMaterializationWorkerSchedulerConfig,
  platformNotepadAiJobSchedulerConfig,
  platformPipelineBuildSchedulerConfig,
  platformPipelineEventReplayGovernanceSchedulerConfig,
  platformProjectionSchedulerConfig
} from "../runtime_env.js";
import { pipelineBuildWorkerConfig } from "../config/pipeline_build_worker_config.js";

interface ProjectionSchedulerLifecycle {
  start(): void;
  stop(): void;
  status(): {
    intervalMs: number;
    maxBatchesPerWorker: number;
  };
}

interface AgentJobSchedulerLifecycle {
  start(): void;
  stop(): void;
  status(): {
    intervalMs: number;
    leaseMs: number;
    maxJobsPerTick: number;
    maxConcurrency: number;
  };
}

interface AgentSessionCleanupSchedulerLifecycle {
  start(): void;
  stop(): void;
  status(): {
    intervalMs: number;
    limit: number;
    ticks: number;
    completedTicks: number;
    emptyTicks: number;
    failedTicks: number;
  };
}

interface MaterializationWorkerSchedulerLifecycle {
  start(): void;
  stop(): void;
  status(): {
    intervalMs: number;
    ticks: number;
    completedTicks: number;
    emptyTicks: number;
    failedTicks: number;
  };
}

interface DataConnectionSyncScheduleSchedulerLifecycle {
  start(): void;
  stop(): void;
  status(): {
    intervalMs: number;
    limit: number;
    ticks: number;
    completedTicks: number;
    emptyTicks: number;
    failedTicks: number;
  };
}

interface PipelineBuildScheduleSchedulerLifecycle {
  start(): void;
  stop(): void;
  status(): {
    intervalMs: number;
    limit: number;
    ticks: number;
    completedTicks: number;
    emptyTicks: number;
    failedTicks: number;
  };
}

interface LogicMonitorSchedulerLifecycle {
  start(): void;
  stop(): void;
  status(): {
    intervalMs: number;
    limit: number;
    ticks: number;
    completedTicks: number;
    emptyTicks: number;
    failedTicks: number;
  };
}

interface ActionAttachmentCleanupSchedulerLifecycle {
  start(): void;
  stop(): void;
  status(): {
    intervalMs: number;
    limit: number;
    ticks: number;
    completedTicks: number;
    emptyTicks: number;
    failedTicks: number;
  };
}

interface MarketplaceInstallationReconciliationSchedulerLifecycle {
  start(): void;
  stop(): void;
  status(): {
    intervalMs: number;
    limit: number;
    ticks: number;
    completedTicks: number;
    emptyTicks: number;
    failedTicks: number;
  };
}

interface NotepadAiJobSchedulerLifecycle {
  start(): void;
  stop(): void;
  status(): { intervalMs: number; leaseMs: number; ticks: number; completedTicks: number; emptyTicks: number; failedTicks: number };
}

interface SimulationPendingRecoverySchedulerLifecycle {
  start(): void;
  stop(stoppedAt?: string): void;
  status(): {
    enabled: boolean;
    intervalMs: number;
    state: string;
  };
}

export interface PlatformRuntimeSchedulerLifecycleRuntime {
  services: {
    projectionScheduler?: ProjectionSchedulerLifecycle;
    materializationWorkerScheduler?: MaterializationWorkerSchedulerLifecycle;
    dataConnectionSyncScheduleScheduler?: DataConnectionSyncScheduleSchedulerLifecycle;
    logicMonitorScheduler?: LogicMonitorSchedulerLifecycle;
    actionAttachmentCleanupScheduler?: ActionAttachmentCleanupSchedulerLifecycle;
    marketplaceInstallationReconciliationScheduler?: MarketplaceInstallationReconciliationSchedulerLifecycle;
    notepadAiJobScheduler?: NotepadAiJobSchedulerLifecycle;
    nativeApplicationJobScheduler?: {start():void;stop():void;status():{enabled:boolean;intervalMs:number;maxJobsPerTick:number}};
    agentSupervisionScheduler?: { start(): void; stop(): void; status(): { intervalMs: number } };
    agentJobScheduler?: AgentJobSchedulerLifecycle;
    agentSessionCleanupScheduler?: AgentSessionCleanupSchedulerLifecycle;
    simulationPendingRecoveryScheduler?: SimulationPendingRecoverySchedulerLifecycle;
    pipelineEventReplayGovernanceScheduler?: {
      start(): void;
      stop(): void;
      status(): { intervalMs: number };
    };
    pipelineBuildScheduleScheduler?: PipelineBuildScheduleSchedulerLifecycle;
    pipelineBuildWorkerScheduler?: { start(): void; stop(): void; status(): { intervalMs: number; maxJobsPerTick: number } };
  };
}

export interface PlatformRuntimeSchedulerLifecycleOptions {
  projectionConfig?: ReturnType<typeof platformProjectionSchedulerConfig>;
  materializationWorkerConfig?: ReturnType<typeof platformMaterializationWorkerSchedulerConfig>;
  dataConnectionSyncScheduleConfig?: ReturnType<typeof platformDataConnectionSyncSchedulerConfig>;
  logicMonitorConfig?: ReturnType<typeof platformLogicMonitorSchedulerConfig>;
  actionAttachmentCleanupConfig?: ReturnType<typeof platformActionAttachmentCleanupSchedulerConfig>;
  marketplaceReconciliationConfig?: ReturnType<typeof platformMarketplaceReconciliationSchedulerConfig>;
  notepadAiJobConfig?: ReturnType<typeof platformNotepadAiJobSchedulerConfig>;
  agentSupervisionConfig?: ReturnType<typeof platformAgentSupervisionConfig>;
  agentJobConfig?: ReturnType<typeof platformAgentJobSchedulerConfig>;
  agentSessionCleanupConfig?: ReturnType<typeof platformAgentSessionCleanupSchedulerConfig>;
  simulationPendingRecoveryConfig?: {
    enabled: boolean;
    intervalMs: number;
  };
  pipelineEventReplayGovernanceConfig?: ReturnType<typeof platformPipelineEventReplayGovernanceSchedulerConfig>;
  pipelineBuildScheduleConfig?: ReturnType<typeof platformPipelineBuildSchedulerConfig>;
  pipelineBuildWorkerConfig?: ReturnType<typeof pipelineBuildWorkerConfig>;
  logger?: Pick<Console, "log" | "warn">;
}

export interface PlatformRuntimeSchedulerLifecycleStartResult {
  projectionStarted: boolean;
  materializationWorkerStarted: boolean;
  dataConnectionSyncScheduleStarted?: true;
  logicMonitorStarted?: true;
  actionAttachmentCleanupStarted?: true;
  marketplaceReconciliationStarted?: true;
  notepadAiJobStarted?: true;
  nativeApplicationJobStarted?: true;
  agentJobStarted: boolean;
  agentSessionCleanupStarted: boolean;
  simulationPendingRecoveryStarted: boolean;
  pipelineEventReplayGovernanceStarted?: true;
  pipelineBuildScheduleStarted?: true;
  pipelineBuildWorkerStarted?: true;
}

export function startPlatformRuntimeSchedulersIfEnabled(
  runtime: PlatformRuntimeSchedulerLifecycleRuntime,
  options: PlatformRuntimeSchedulerLifecycleOptions = {}
): PlatformRuntimeSchedulerLifecycleStartResult {
  const logger = options.logger ?? console;
  const projectionConfig = options.projectionConfig ?? platformProjectionSchedulerConfig();
  const materializationWorkerConfig =
    options.materializationWorkerConfig ?? platformMaterializationWorkerSchedulerConfig();
  const dataConnectionSyncScheduleConfig =
    options.dataConnectionSyncScheduleConfig ?? platformDataConnectionSyncSchedulerConfig();
  const logicMonitorConfig = options.logicMonitorConfig ?? platformLogicMonitorSchedulerConfig();
  const defaultActionAttachmentCleanupConfig = platformActionAttachmentCleanupSchedulerConfig();
  const actionAttachmentCleanupConfig = options.actionAttachmentCleanupConfig ?? {
    ...defaultActionAttachmentCleanupConfig,
    enabled: Boolean(runtime.services.actionAttachmentCleanupScheduler)
      && defaultActionAttachmentCleanupConfig.enabled
  };
  const defaultMarketplaceReconciliationConfig =
    platformMarketplaceReconciliationSchedulerConfig();
  const marketplaceReconciliationConfig = options.marketplaceReconciliationConfig ?? {
    ...defaultMarketplaceReconciliationConfig,
    enabled: Boolean(runtime.services.marketplaceInstallationReconciliationScheduler)
      && defaultMarketplaceReconciliationConfig.enabled
  };
  const notepadAiJobConfig = options.notepadAiJobConfig ?? platformNotepadAiJobSchedulerConfig();
  const agentJobConfig = options.agentJobConfig ?? platformAgentJobSchedulerConfig();
  const agentSessionCleanupConfig =
    options.agentSessionCleanupConfig ?? platformAgentSessionCleanupSchedulerConfig();
  const simulationPendingRecoveryConfig = options.simulationPendingRecoveryConfig ?? (() => {
    const status = runtime.services.simulationPendingRecoveryScheduler?.status();
    return {
      enabled: status?.enabled === true,
      intervalMs: status?.intervalMs ?? 60_000
    };
  })();
  const pipelineEventReplayGovernanceConfig =
    options.pipelineEventReplayGovernanceConfig ?? platformPipelineEventReplayGovernanceSchedulerConfig();
  const defaultPipelineBuildScheduleConfig = platformPipelineBuildSchedulerConfig();
  const pipelineBuildScheduleConfig = options.pipelineBuildScheduleConfig ?? {
    ...defaultPipelineBuildScheduleConfig,
    enabled: Boolean(runtime.services.pipelineBuildScheduleScheduler)
      && defaultPipelineBuildScheduleConfig.enabled
  };
  let projectionStarted = false;
  let materializationWorkerStarted = false;
  let dataConnectionSyncScheduleStarted = false;
  let logicMonitorStarted = false;
  let actionAttachmentCleanupStarted = false;
  let marketplaceReconciliationStarted = false;
  let notepadAiJobStarted = false;
  let agentJobStarted = false;
  let agentSessionCleanupStarted = false;
  let simulationPendingRecoveryStarted = false;
  let pipelineEventReplayGovernanceStarted = false;
  let pipelineBuildScheduleStarted = false;
  let pipelineBuildWorkerStarted = false;
  let nativeApplicationJobStarted = false;
  const nativeApplications=runtime.services.nativeApplicationJobScheduler;
  if(nativeApplications?.status().enabled){
    nativeApplications.start();nativeApplicationJobStarted=true;
    logger.log(`Native application worker started: interval=${nativeApplications.status().intervalMs}ms maxJobsPerTick=${nativeApplications.status().maxJobsPerTick}`);
  }
  const defaultPipelineWorkerConfig = pipelineBuildWorkerConfig();
  const pipelineWorkerConfig = options.pipelineBuildWorkerConfig ?? { ...defaultPipelineWorkerConfig,
    enabled: Boolean(runtime.services.pipelineBuildWorkerScheduler) && defaultPipelineWorkerConfig.enabled };
  if (pipelineWorkerConfig.enabled) {
    const worker = runtime.services.pipelineBuildWorkerScheduler;
    if (!worker) logger.warn("Pipeline build worker was enabled but no native worker service is available.");
    else { worker.start(); pipelineBuildWorkerStarted = true; logger.log(`Pipeline build worker started: interval=${worker.status().intervalMs}ms`); }
  }

  if (projectionConfig.enabled) {
    const scheduler = runtime.services.projectionScheduler;
    if (!scheduler) {
      logger.warn("Projection scheduler was enabled but no projection scheduler service is available.");
    } else {
      scheduler.start();
      projectionStarted = true;
      const status = scheduler.status();
      logger.log(
        `Projection scheduler started: interval=${status.intervalMs}ms maxBatchesPerWorker=${status.maxBatchesPerWorker}`
      );
    }
  }

  if (materializationWorkerConfig.enabled) {
    const scheduler = runtime.services.materializationWorkerScheduler;
    if (!scheduler) {
      logger.warn(
        "Materialization worker scheduler was enabled but no materialization worker scheduler service is available."
      );
    } else {
      scheduler.start();
      materializationWorkerStarted = true;
      const status = scheduler.status();
      logger.log(
        `Materialization worker scheduler started: interval=${status.intervalMs}ms ticks=${status.ticks} completed=${status.completedTicks} empty=${status.emptyTicks} failed=${status.failedTicks}`
      );
    }
  }

  if (notepadAiJobConfig.enabled) {
    const scheduler = runtime.services.notepadAiJobScheduler;
    if (!scheduler) {
      logger.warn("Notepad AI job scheduler was enabled but no scheduler service is available.");
    } else {
      scheduler.start();
      notepadAiJobStarted = true;
      const status = scheduler.status();
      logger.log(`Notepad AI job scheduler started: interval=${status.intervalMs}ms lease=${status.leaseMs}ms`);
    }
  }

  if ((options.agentSupervisionConfig ?? platformAgentSupervisionConfig()).enabled) {
    runtime.services.agentSupervisionScheduler?.start();
  }

  if (agentJobConfig.enabled) {
    const scheduler = runtime.services.agentJobScheduler;
    if (!scheduler) {
      logger.warn("Agent job scheduler was enabled but no agent job scheduler service is available.");
    } else {
      scheduler.start();
      agentJobStarted = true;
      const status = scheduler.status();
      logger.log(
        `Agent job scheduler started: interval=${status.intervalMs}ms lease=${status.leaseMs}ms maxJobsPerTick=${status.maxJobsPerTick} concurrency=${status.maxConcurrency}`
      );
    }
  }

  if (agentSessionCleanupConfig.enabled) {
    const scheduler = runtime.services.agentSessionCleanupScheduler;
    if (!scheduler) {
      logger.warn("Agent session cleanup scheduler was enabled but no agent session cleanup scheduler service is available.");
    } else {
      scheduler.start();
      agentSessionCleanupStarted = true;
      const status = scheduler.status();
      logger.log(
        `Agent session cleanup scheduler started: interval=${status.intervalMs}ms limit=${status.limit} ticks=${status.ticks} completed=${status.completedTicks} empty=${status.emptyTicks} failed=${status.failedTicks}`
      );
    }
  }

  if (simulationPendingRecoveryConfig.enabled) {
    const scheduler = runtime.services.simulationPendingRecoveryScheduler;
    if (!scheduler) {
      logger.warn(
        "Simulation pending recovery scheduler was enabled but no simulation scheduler service is available."
      );
    } else {
      scheduler.start();
      simulationPendingRecoveryStarted = true;
      const status = scheduler.status();
      logger.log(
        `Simulation pending recovery scheduler started: interval=${status.intervalMs}ms state=${status.state}`
      );
    }
  }

  if (pipelineEventReplayGovernanceConfig.enabled) {
    const scheduler = runtime.services.pipelineEventReplayGovernanceScheduler;
    if (!scheduler) {
      logger.warn("Pipeline event replay governance scheduler was enabled but no scheduler service is available.");
    } else {
      scheduler.start();
      pipelineEventReplayGovernanceStarted = true;
      logger.log(`Pipeline event replay governance scheduler started: interval=${scheduler.status().intervalMs}ms`);
    }
  }

  if (pipelineBuildScheduleConfig.enabled) {
    const scheduler = runtime.services.pipelineBuildScheduleScheduler;
    if (!scheduler) {
      logger.warn("Pipeline build scheduler was enabled but no scheduler service is available.");
    } else {
      scheduler.start();
      pipelineBuildScheduleStarted = true;
      const status = scheduler.status();
      logger.log(
        `Pipeline build scheduler started: interval=${status.intervalMs}ms limit=${status.limit}`
      );
    }
  }

  if (dataConnectionSyncScheduleConfig.enabled) {
    const scheduler = runtime.services.dataConnectionSyncScheduleScheduler;
    if (!scheduler) {
      logger.warn("Data Connection sync schedule scheduler was enabled but no scheduler service is available.");
    } else {
      scheduler.start();
      dataConnectionSyncScheduleStarted = true;
      const status = scheduler.status();
      logger.log(
        `Data Connection sync schedule scheduler started: interval=${status.intervalMs}ms limit=${status.limit}`
      );
    }
  }

  if (logicMonitorConfig.enabled) {
    const scheduler = runtime.services.logicMonitorScheduler;
    if (!scheduler) {
      logger.warn("Logic Function monitor scheduler was enabled but no scheduler service is available.");
    } else {
      scheduler.start();
      logicMonitorStarted = true;
      const status = scheduler.status();
      logger.log(
        `Logic Function monitor scheduler started: interval=${status.intervalMs}ms limit=${status.limit}`
      );
    }
  }

  if (actionAttachmentCleanupConfig.enabled) {
    const scheduler = runtime.services.actionAttachmentCleanupScheduler;
    if (!scheduler) {
      logger.warn("Action attachment cleanup scheduler was enabled but no scheduler service is available.");
    } else {
      scheduler.start();
      actionAttachmentCleanupStarted = true;
      const status = scheduler.status();
      logger.log(
        `Action attachment cleanup scheduler started: interval=${status.intervalMs}ms limit=${status.limit}`
      );
    }
  }

  if (marketplaceReconciliationConfig.enabled) {
    const scheduler = runtime.services.marketplaceInstallationReconciliationScheduler;
    if (!scheduler) {
      logger.warn(
        "Marketplace installation reconciliation scheduler was enabled but no scheduler service is available."
      );
    } else {
      scheduler.start();
      marketplaceReconciliationStarted = true;
      const status = scheduler.status();
      logger.log(
        `Marketplace installation reconciliation scheduler started: interval=${status.intervalMs}ms limit=${status.limit}`
      );
    }
  }

  return {
    projectionStarted,
    materializationWorkerStarted,
    ...(dataConnectionSyncScheduleStarted ? { dataConnectionSyncScheduleStarted: true as const } : {}),
    ...(logicMonitorStarted ? { logicMonitorStarted: true as const } : {}),
    ...(actionAttachmentCleanupStarted ? { actionAttachmentCleanupStarted: true as const } : {}),
    ...(marketplaceReconciliationStarted
      ? { marketplaceReconciliationStarted: true as const }
      : {}),
    ...(notepadAiJobStarted ? { notepadAiJobStarted: true as const } : {}),
    ...(nativeApplicationJobStarted ? {nativeApplicationJobStarted:true as const} : {}),
    agentJobStarted,
    agentSessionCleanupStarted,
    simulationPendingRecoveryStarted,
    ...(pipelineEventReplayGovernanceStarted ? { pipelineEventReplayGovernanceStarted: true as const } : {}),
    ...(pipelineBuildScheduleStarted ? { pipelineBuildScheduleStarted: true as const } : {}),
    ...(pipelineBuildWorkerStarted ? { pipelineBuildWorkerStarted: true as const } : {})
  };
}

export function stopPlatformRuntimeSchedulers(
  runtime: PlatformRuntimeSchedulerLifecycleRuntime
): void {
  const { services } = runtime;
  const failures: unknown[] = [];
  for (const scheduler of [
    services.projectionScheduler,
    services.materializationWorkerScheduler,
    services.dataConnectionSyncScheduleScheduler,
    services.logicMonitorScheduler,
    services.actionAttachmentCleanupScheduler,
    services.marketplaceInstallationReconciliationScheduler,
    services.notepadAiJobScheduler,
    services.nativeApplicationJobScheduler,
    services.agentSupervisionScheduler,
    services.agentJobScheduler,
    services.agentSessionCleanupScheduler,
    services.simulationPendingRecoveryScheduler,
    services.pipelineEventReplayGovernanceScheduler,
    services.pipelineBuildScheduleScheduler,
    services.pipelineBuildWorkerScheduler
  ]) {
    try { scheduler?.stop(); }
    catch (error) { failures.push(error); }
  }
  if (failures.length) throw new AggregateError(failures, "One or more runtime schedulers failed to stop");
}
