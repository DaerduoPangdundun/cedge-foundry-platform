# 大规模仿真架构设计索引

日期：6-25

## 定位

这一组文档用于推进 `core.simulation` 的大规模架构设计。当前原则是：

- 设计先行，代码后写。
- 每个源码或文档文件都保持在 1000 行以内。
- 仿真账本和真实世界账本分离。
- 性能扩展通过 store、runner、metric、spatial、proposal adapter 介入，不直接污染本体或对象内核。
- 第一阶段可以有内存实现，但契约必须面向 PostgreSQL、时序库、空间计算和外部 worker 的替换路径。

## 阅读顺序

1. [分层边界与所有权](layering-and-ownership.md)
   定义哪些层属于真实世界、仿真世界、重型计算、治理写入和 UI。

2. [数据契约与存储路径](data-contracts-and-storage.md)
   定义 scenario、run、tick、event、metric、state 的边界，以及 memory、PostgreSQL、timeseries 的迁移路线。

3. [执行阶段与扩展点](execution-and-extension-roadmap.md)
   定义从手动 tick 到 rule runner、worker、spatial adapter、proposal bridge 的推进顺序。

4. [Store Contract Test 设计](store-contract-test-spec.md)
   定义所有 `SimulationStore` 实现都必须满足的行为测试，避免 PostgreSQL、时序库或外部 store 改写语义。

5. [Postgres Ledger Integration Gate](postgres-ledger-integration-gate.md)
   Defines the explicit database-backed gate for treating `PostgresSimulationStore` as a replaceable ledger store.

6. [实现边界与文件大小约束](implementation-boundaries-and-file-size.md)
   定义进入代码阶段前的拆分策略、禁止依赖形态和 1000 行文件上限执行规则。

7. [Snapshot Materializer Contract 设计](snapshot-materializer-contract.md)
   定义从真实 ObjectSet 进入 run snapshot 的受控读取边界、lineage、原子性和权限语义。

8. [Object Set Snapshot Materializer 介入设计](../object-set-snapshot-materializer/README.md)
   定义第一版 `object_set` materializer 如何通过 `PlatformObjectService.getSavedObjectSet` 读取已保存 ObjectSet，并保持 simulation service 与真实对象账本解耦。

9. [Runner 与 Worker Contract 设计](runner-worker-contract.md)
   定义 runner、worker、batch replay 的计算边界，确保计算输出和账本提交分离。

10. [Runner Output Budget And Diagnostics 设计](runner-output-budget-and-diagnostics.md)
    定义 runner 输出预算、结构化 diagnostics、tick 级执行证据和当前不落独立表的边界。

11. [Worker Result Envelope And Idempotency 设计](worker-result-envelope-and-idempotency.md)
    定义 worker result envelope、canonical outputHash、重复结果幂等和当前不落 job/result 表的边界。

12. [Worker Job Coordinator Boundary 设计](worker-job-coordinator-boundary.md)
    定义 worker result 到 ready_to_commit、already_committed、conflict、not_ready、failed_result 的纯决策边界。

13. [Worker Job Result Store Lifecycle 设计](worker-job-result-store-lifecycle.md)
    定义 worker job/result store 生命周期、状态转换、retry policy 和后续表设计边界。

14. [Worker Result Commit Handoff 设计](worker-result-commit-handoff.md)
    定义 pending_commit worker result 到 service commit 路径之间的 transient handoff 边界。

15. [Worker Result Service Commit Flow 设计](worker-result-service-commit-flow.md)
    定义 worker result 进入 service `commitTick` 前的内部 payload builder 和事务顺序。

16. [Worker Callback Route Contract 设计](worker-callback-route-contract.md)
    定义 worker callback route 的 path/body/access contract，当前只落 request helper。

17. [Worker Callback Service Flow 设计](worker-callback-service-flow.md)
    定义 normalized callback 进入 coordinator、job/result store 和内部 commit helper 的服务内流程。

18. [Worker Job Result PostgreSQL Persistence Gate 设计](worker-job-result-postgres-persistence-gate.md)
    定义 worker job/result 从内存 store 进入 PostgreSQL 的表、幂等、RLS 和集成测试边界。

19. [Pending Commit Recovery And Transaction Alignment 设计](pending-commit-recovery-and-transaction-alignment.md)
    定义 pending_commit worker result 的恢复、幂等标记和后续事务对齐边界。

20. [Pending Commit Queue And Output Replay 设计](pending-commit-queue-and-output-replay.md)
    定义 pending_commit 队列视图、output replay 来源和 future outputRef 边界。

21. [Output Replay Adapter Contract 设计](output-replay-adapter-contract.md)
    定义 replayed worker output 如何校验并转成 recovery 可用的 ready decision。

22. [Output Replay Source Interface 设计](output-replay-source-interface.md)
    定义 blob/cache/recompute 等 replay 来源如何通过统一 source resolver 接入。

23. [Output Replay Source Chain And Scheduler Boundary 设计](output-replay-source-chain-and-scheduler-boundary.md)
    定义多个 replay source 的顺序尝试、停止策略和 scheduler 边界。

24. [Pending Recovery Scheduler Planning Boundary 设计](pending-recovery-scheduler-planning-boundary.md)
    定义 pending recovery scheduler 的批量规划、work item 分类和不执行边界。

25. [Pending Recovery Executor Boundary 设计](pending-recovery-executor-boundary.md)
    定义单个 pending recovery work item 如何串联 source chain 与 recovery helper。

26. [Pending Recovery Batch Executor Boundary 设计](pending-recovery-batch-executor-boundary.md)
    定义已规划 recovery work items 的限量、限并发执行和输出顺序边界。

27. [Recovery Diagnostics Sink Boundary 设计](recovery-diagnostics-sink-boundary.md)
    定义 recovery batch/executor outcome 如何转成结构化诊断记录并交给注入 sink。

28. [Retry And Dead Letter Policy Boundary 设计](retry-and-dead-letter-policy-boundary.md)
    定义 recovery diagnostics 如何映射为 retry_later、dead_letter 或 no_retry 策略决策。

29. [Retry State Provider Boundary 设计](retry-state-provider-boundary.md)
    定义 pending recovery retry state 的读取、更新和内存 provider 替换边界。

30. [Due Work Query Boundary 设计](due-work-query-boundary.md)
    定义 retry_wait 状态如何按 nextRetryAt 和 limit 查询为可重新进入恢复流程的 due work。

31. [Pending Result Reload Boundary 设计](pending-result-reload-boundary.md)
    定义 due retry state 如何重新加载 worker result、run 和可选 committed tick evidence。

32. [Reload To Planner Adapter Boundary 设计](reload-to-planner-adapter-boundary.md)
    定义 reload outcome 如何转成 planner work，并保留无法进入 planner 的结构化 skip。

33. [Reload Skip Diagnostics Adapter Boundary 设计](reload-skip-diagnostics-adapter-boundary.md)
    定义 reload skip 如何转成 pending recovery diagnostics，并接入 retry policy 语义。

34. [Retry Decision Application Boundary 设计](retry-decision-application-boundary.md)
    定义 recovery diagnostics 如何经 retry policy 应用到 retry state provider。

35. [Bounded Recovery Cycle Boundary 设计](bounded-recovery-cycle-boundary.md)
    定义 due work 到 reload、planner、executor、diagnostics 和 retry application 的单次有限编排。

36. [Cycle Observability Summary Boundary 设计](cycle-observability-summary-boundary.md)
    定义单次 recovery cycle 的稳定计数、诊断分布和 retry application 观测面。

37. [Cycle Observability Event Shape Boundary 设计](cycle-observability-event-shape-boundary.md)
    定义单次 recovery cycle summary 如何包装成稳定事件契约。

38. [Cycle Observability Sink Boundary 设计](cycle-observability-sink-boundary.md)
    定义单次 recovery cycle event 如何通过注入式 sink 交给外部记录者。

39. [Cycle Observability Sink Adapters Boundary 设计](cycle-observability-sink-adapters-boundary.md)
    定义单次 recovery cycle event sink 的内存 adapter 和未来外部 adapter 替换点。

40. [Bounded Scheduler Loop Boundary 设计](bounded-scheduler-loop-boundary.md)
    定义 pending recovery scheduler loop 的纯 tick planner，不注册 timer 或后台循环。

41. [One-Shot Scheduler Runner Boundary 设计](one-shot-scheduler-runner-boundary.md)
    定义 pending recovery scheduler 的一次性 runner，只在 run_once 时调用 bounded cycle。

42. [Scheduler State Store Boundary 设计](scheduler-state-store-boundary.md)
    定义 pending recovery scheduler 的可替换状态存储和内存 adapter。

43. [State-Backed Scheduler Runner Boundary 设计](state-backed-scheduler-runner-boundary.md)
    定义 pending recovery scheduler 的 state-backed one-shot wrapper。

44. [Scheduler Failure Observability Boundary 设计](scheduler-failure-observability-boundary.md)
    定义 pending recovery scheduler 失败事件、sink 和内存 adapter。

45. [Timer Registration Boundary 设计](timer-registration-boundary.md)
    定义 pending recovery scheduler timer 注册、shutdown 和禁止接入边界；当前已落地注入式代码 gate，仍不接 runtime preset。

46. [Production Timer Adapter Boundary 设计](production-timer-adapter-boundary.md)
    定义 Node timer API adapter 的宿主边界；当前已落地 adapter code gate，不接 runtime preset。

47. [Runtime Timer Wiring Boundary 设计](runtime-timer-wiring-boundary.md)
    定义 runtime timer wiring 的 enablement、shutdown、status 和单进程限制；当前已落地显式 lifecycle code gate，不接 runtime preset。

48. [Runtime Timer Configuration Parsing Boundary 设计](runtime-timer-configuration-parsing-boundary.md)
    定义 runtime timer raw config 到安全 normalized config 的纯解析边界；当前已落地 parser code gate，不读 env。

49. [Runtime Timer Environment Mapping Boundary 设计](runtime-timer-environment-mapping-boundary.md)
    定义 env-like object 到 runtime timer raw config 的映射边界；当前已落地 mapper code gate，不读 process.env。

50. [Host Lifecycle Shutdown Hook Boundary 设计](host-lifecycle-shutdown-hook-boundary.md)
    定义注入式 host lifecycle shutdown hook；当前已落地 code gate，不接 process signal 或 runtime preset。

51. [Process Signal Lifecycle Adapter Boundary 设计](process-signal-lifecycle-adapter-boundary.md)
    定义注入式 process-like host 到 host lifecycle 的信号适配；当前已落地 code gate，不 import Node process。

52. [Scheduler Status Capability Boundary 设计](scheduler-status-capability-boundary.md)
    定义 pending recovery scheduler 只读状态 snapshot；当前已落地 code gate，不注册 route 或读数据库。

53. [Runtime Capability Descriptor Integration Boundary](runtime-capability-descriptor-integration-boundary.md)
    Defines the metadata-only runtime capability descriptor gate for pending recovery scheduler status, without route, preset, DB, timer, or UI coupling.
54. [Runtime Preset Wiring Boundary](runtime-preset-wiring-boundary.md)
    Defines the disabled-by-default runtime scheduler lifecycle entry for simulation pending recovery, without concrete runner, DB, route, process, or UI coupling.
55. [Concrete Preset Composition Factory Boundary](concrete-preset-composition-factory-boundary.md)
    Defines the simulation-owned runtime service factory that composes normalized config and injected dependencies without attaching to the core preset.
56. [State-Backed Runner Dependency Factory Boundary](state-backed-runner-dependency-factory-boundary.md)
    Defines the simulation-owned dependency factory that turns injected recovery dependencies into a timer-facing state-backed runner without core attachment.
57. [Runtime Env Adapter Invocation Boundary](runtime-env-adapter-invocation-boundary.md)
    Defines the simulation-owned invocation helper that maps env-like input, parses config, composes the state-backed runner, and creates the runtime service without core attachment.
58. [Platform Core Runtime Service Attachment Boundary](platform-core-runtime-service-attachment-boundary.md)
    Defines the explicit non-attachment gate for core runtime services until the attachment implementation gate is ready.
59. [Platform Core Runtime Service Attachment Implementation](platform-core-runtime-service-attachment-implementation.md)
    Defines the default-disabled memory-scope core attachment for the pending recovery scheduler service.
60. [Metric Store And Rollup Contract](metric-store-and-rollup-contract.md)
    Defines raw metrics, rollups, series, compare queries, and future time-series storage replacement boundaries.

61. [PostgreSQL Scheduler State Persistence Boundary](postgres-scheduler-state-persistence-boundary.md)
    Defines the durable PostgreSQL adapter for pending recovery scheduler state without worker result persistence, leases, routes, metrics, or UI.
62. [Core Runtime PostgreSQL Scheduler State Injection Boundary](core-runtime-postgres-scheduler-state-injection-boundary.md)
    Defines PostgreSQL-mode core injection for the pending recovery scheduler state adapter while keeping retry persistence, leases, metrics, routes, and UI separate.
63. [PostgreSQL Retry State Persistence Boundary](postgres-retry-state-persistence-boundary.md)
    Defines the durable PostgreSQL adapter for pending recovery retry state without leases, routes, metrics, or UI.
64. [PostgreSQL Output Replay Source Boundary](postgres-output-replay-source-boundary.md)
    Defines the PostgreSQL-backed replay source for worker output envelopes without callback rewiring, leases, routes, metrics, or UI.
65. [Callback To Output Replay Persistence Wiring](callback-to-output-replay-persistence-wiring.md)
    Defines the optional callback service writer hook that persists replay envelopes before ledger commit.
66. [HTTP Callback Route Registration Boundary](http-callback-route-registration-boundary.md)
    Defines the narrow HTTP route adapter for worker callbacks without store assembly, leases, scheduler start, or UI.
67. [Runtime Worker Callback Handler Composition](runtime-worker-callback-handler-composition.md)
    Defines the simulation-owned handler factory that connects callback routes to stores and callback service flow.
68. [Worker Callback Idempotent Replay Boundary](worker-callback-idempotent-replay-boundary.md)
    Defines duplicate callback handling that reuses existing result evidence before adding tokens, leases, metrics, or UI.
69. [Worker Callback Lease Token Boundary](worker-callback-lease-token-boundary.md)
    Defines callback lease claim validation using existing job lease evidence without adding platform-wide worker auth.
70. [Worker Callback Lease Expiry Boundary](worker-callback-lease-expiry-boundary.md)
    Defines stale callback handling that blocks new result evidence after lease expiry while allowing valid pending replay repair.
71. [Worker Job Claim Acquisition Boundary](worker-job-claim-acquisition-boundary.md)
    Defines a bounded store-level claimNextJob operation without scheduler loops, worker pools, routes, or UI.
72. [Worker Pull Route Contract](worker-pull-route-contract.md)
    Defines a thin HTTP claim route for one worker job without scheduler loops, worker pools, metrics, or UI.
73. [Worker Job Enqueue Service Boundary](worker-job-enqueue-service-boundary.md)
    Defines a narrow internal service for creating one idempotent next-tick worker job without scheduler loops, worker pools, routes, metrics, or UI.
74. [Worker Job Enqueue Runtime Handler Boundary](worker-job-enqueue-runtime-handler-boundary.md)
    Defines the scoped run-loading bridge into worker job enqueue without routes, scheduler loops, worker pools, metrics, or UI.
75. [Worker Job Manual Enqueue Route Contract](worker-job-manual-enqueue-route-contract.md)
    Defines a write-scoped manual control-plane route for enqueueing one next-tick worker job without scheduler loops, worker pools, metrics, or UI.
76. [Worker Route Test Split Boundary](worker-route-test-split-boundary.md)
    Defines the test ownership split that keeps worker control-plane route coverage out of the main simulation ledger route test file.
77. [Worker Job Query Service Boundary](worker-job-query-service-boundary.md)
    Defines a bounded internal read service for inspecting worker jobs by run without routes, UI, metrics, or scheduler coupling.
78. [Worker Job Query Runtime Handler Boundary](worker-job-query-runtime-handler-boundary.md)
    Defines the scoped run-loading bridge for worker job read access without routes, UI, metrics, or scheduler coupling.
79. [Worker Job Query Route Contract](worker-job-query-route-contract.md)
    Defines read-scoped HTTP routes for listing and getting worker jobs through the scoped query handler.
80. [Worker Result Query Service Boundary](worker-result-query-service-boundary.md)
    Defines a bounded internal read service for inspecting worker result records without routes, UI, replay payload, or scheduler coupling.
81. [Worker Result Query Runtime Handler Boundary](worker-result-query-runtime-handler-boundary.md)
    Defines the scoped run-loading bridge for worker result read access without routes, UI, replay payload, or scheduler coupling.
82. [Worker Result Query Route Contract](worker-result-query-route-contract.md)
    Defines read-scoped HTTP routes for listing and getting worker result records through the scoped query handler.
83. [Worker Output Replay Query Runtime Handler Boundary](worker-output-replay-query-runtime-handler-boundary.md)
    Defines the scoped run/result evidence bridge for source-chain replay diagnostics without routes, UI, or recovery mutation.
84. [Minimal Closed Loop Output Replay Evidence Proof](minimal-closed-loop-output-replay-evidence-proof.md)
    Defines the test-harness proof that callback-written replay evidence can be resolved through the replay query handler.
85. [Worker Output Replay Query Route Contract](worker-output-replay-query-route-contract.md)
    Defines the read-only HTTP route for resolving replay evidence through the scoped replay query handler.
86. [Worker Closed Loop Runtime Capability Descriptor](worker-closed-loop-runtime-capability-descriptor.md)
    Defines static runtime capability metadata for worker route contracts and minimal replay evidence readback.
87. [Simulation Capabilities Worker Surface Readiness](simulation-capabilities-worker-surface-readiness.md)
    Defines metadata-only worker and replay surface readiness in `/api/simulations/capabilities`.
88. [Spatial Adapter Contract](spatial-adapter-contract.md)
    Defines semantic location, grid, network, and future GIS computation boundaries.

89. [Proposal Bridge Contract](proposal-bridge-contract.md)
    Defines the governed output path from simulation results to proposals, dry-runs, and execution workflows.

90. [API Boundary And Workflows](api-boundary-and-workflows.md)
    Defines API grouping and call order for scenario, run, tick, ledger, metric, spatial, and proposal workflows.

91. [UI Sandbox Workflow](ui-sandbox-workflow.md)
    Defines the project simulation sandbox information architecture, user path, and capabilities-driven UI boundary.

92. [Operations, Migration, And Readiness](operations-migration-readiness.md)
    Defines adapter modes, PostgreSQL migration, RLS, backup/restore, readiness, rollback, and observability.

93. [Scale Testing And Capacity Plan](scale-testing-capacity-plan.md)
    Defines profile capacity models, load test stages, promotion criteria, and large-query budgets.

94. [Implementation Sequencing And Code Gates](implementation-sequencing-and-code-gates.md)
    Defines design-to-code phase ordering, entry/exit gates, verification commands, and prohibited work.

95. [First Code Pass Contract Tests](first-code-pass-contract-tests.md)
    Defines the first reusable store contract test scope, file splits, and acceptance criteria.

96. [API-Owned Playable Loop Proof Boundary](api-owned-playable-loop-proof-boundary.md)
    Defines the next proof gate for bootstrap, advance, snapshot/world readback, worker evidence, sandbox readiness, and B-side proof summaries.

97. [Scenario Profile Read Model Boundary](scenario-profile-read-model-boundary.md)
    Defines how town, city, factory, supply-chain, and throughput read models can evolve without baking profile-specific semantics into core simulation contracts.

98. [API-Owned Loop And Profile Boundary Test Spec](api-owned-loop-and-profile-boundary-test-spec.md)
    Defines proof test groups for API-owned town loop, worker evidence attachment, sandbox authority gates, B-side evidence summaries, profile guards, and architecture boundaries.

## 当前代码地基

当前已落下的第一阶段代码地基包括：

```text
packages/shared/src/simulation.ts
apps/api/src/platform/simulation/platform_simulation.ts
apps/api/src/platform/simulation/simulation_errors.ts
apps/api/src/platform/simulation/simulation_limits.ts
apps/api/src/platform/simulation/simulation_runtime_helpers.ts
apps/api/src/platform/simulation/simulation_validation.ts
apps/api/src/platform/simulation/simulation_tick_builder.ts
apps/api/src/platform/simulation/simulation_store.ts
apps/api/src/platform/simulation/simulation_store_errors.ts
apps/api/src/platform/simulation/memory_simulation_store.ts
apps/api/src/platform/simulation/postgres_simulation_store.ts
apps/api/src/platform/simulation/postgres_simulation_store.integration.test.ts
apps/api/src/platform/simulation/simulation_store_contract.test.ts
apps/api/src/platform/simulation/simulation_adapters.ts
apps/api/src/platform/simulation/simulation_runner_diagnostics.ts
apps/api/src/platform/simulation/simulation_tick_runner.ts
apps/api/src/platform/simulation/simulation_tick_runner.test.ts
apps/api/src/platform/simulation/simulation_worker_contract.ts
apps/api/src/platform/simulation/simulation_worker_contract.test.ts
apps/api/src/platform/simulation/simulation_worker_coordinator.ts
apps/api/src/platform/simulation/simulation_worker_coordinator.test.ts
apps/api/src/platform/simulation/simulation_worker_job_lifecycle.ts
apps/api/src/platform/simulation/simulation_worker_job_lifecycle.test.ts
apps/api/src/platform/simulation/simulation_worker_store.ts
apps/api/src/platform/simulation/memory_simulation_worker_store.ts
apps/api/src/platform/simulation/simulation_worker_store_contract.test.ts
apps/api/src/platform/simulation/simulation_worker_store.test.ts
apps/api/src/platform/simulation/simulation_worker_commit_handoff.ts
apps/api/src/platform/simulation/simulation_worker_commit_handoff.test.ts
apps/api/src/platform/simulation/simulation_worker_service_commit.ts
apps/api/src/platform/simulation/simulation_worker_service_commit.test.ts
apps/api/src/platform/simulation/simulation_worker_service_commit_orchestration.test.ts
apps/api/src/platform/simulation/simulation_worker_callback_contract.ts
apps/api/src/platform/simulation/simulation_worker_callback_contract.test.ts
apps/api/src/routes/simulation_worker_callback_route_contract.ts
apps/api/src/routes/simulation_worker_callback_route_contract.test.ts
apps/api/src/platform/simulation/simulation_worker_callback_service.ts
apps/api/src/platform/simulation/simulation_worker_callback_service.test.ts
apps/api/src/platform/simulation/postgres_simulation_worker_store.ts
apps/api/src/platform/simulation/postgres_simulation_worker_store.integration.test.ts
apps/api/src/platform/simulation/postgres_simulation_scheduler_state_store.ts
apps/api/src/platform/simulation/postgres_simulation_scheduler_state_store.integration.test.ts
apps/api/src/platform/simulation/postgres_simulation_retry_state_provider.ts
apps/api/src/platform/simulation/postgres_simulation_retry_state_provider.integration.test.ts
apps/api/src/platform/simulation/postgres_simulation_output_replay_source.ts
apps/api/src/platform/simulation/postgres_simulation_output_replay_source.integration.test.ts
apps/api/src/platform/simulation/simulation_worker_pending_commit_recovery.ts
apps/api/src/platform/simulation/simulation_worker_pending_commit_recovery.test.ts
apps/api/src/platform/simulation/simulation_worker_output_replay.ts
apps/api/src/platform/simulation/simulation_worker_output_replay.test.ts
apps/api/src/platform/simulation/simulation_worker_output_replay_source.ts
apps/api/src/platform/simulation/simulation_worker_output_replay_source.test.ts
apps/api/src/platform/simulation/simulation_worker_output_replay_chain.ts
apps/api/src/platform/simulation/simulation_worker_output_replay_chain.test.ts
apps/api/src/platform/simulation/simulation_worker_pending_commit_scheduler.ts
apps/api/src/platform/simulation/simulation_worker_pending_commit_scheduler.test.ts
apps/api/src/platform/simulation/simulation_worker_pending_commit_executor.ts
apps/api/src/platform/simulation/simulation_worker_pending_commit_executor.test.ts
apps/api/src/platform/simulation/simulation_worker_pending_commit_batch_executor.ts
apps/api/src/platform/simulation/simulation_worker_pending_commit_batch_executor.test.ts
apps/api/src/platform/simulation/simulation_worker_pending_commit_diagnostics.ts
apps/api/src/platform/simulation/simulation_worker_pending_commit_diagnostics.test.ts
apps/api/src/platform/simulation/simulation_worker_pending_commit_retry_policy.ts
apps/api/src/platform/simulation/simulation_worker_pending_commit_retry_policy.test.ts
apps/api/src/platform/simulation/simulation_worker_pending_commit_retry_state.ts
apps/api/src/platform/simulation/simulation_worker_pending_commit_retry_state.test.ts
apps/api/src/platform/simulation/simulation_worker_pending_commit_reload.ts
apps/api/src/platform/simulation/simulation_worker_pending_commit_reload.test.ts
apps/api/src/platform/simulation/simulation_worker_pending_commit_reload_planner.ts
apps/api/src/platform/simulation/simulation_worker_pending_commit_reload_planner.test.ts
apps/api/src/platform/simulation/simulation_worker_pending_commit_reload_diagnostics.ts
apps/api/src/platform/simulation/simulation_worker_pending_commit_reload_diagnostics.test.ts
apps/api/src/platform/simulation/simulation_worker_pending_commit_retry_application.ts
apps/api/src/platform/simulation/simulation_worker_pending_commit_retry_application.test.ts
apps/api/src/platform/simulation/simulation_worker_pending_commit_recovery_cycle.ts
apps/api/src/platform/simulation/simulation_worker_pending_commit_recovery_cycle.test.ts
apps/api/src/platform/simulation/simulation_worker_pending_commit_recovery_cycle_summary.ts
apps/api/src/platform/simulation/simulation_worker_pending_commit_recovery_cycle_summary.test.ts
apps/api/src/platform/simulation/simulation_worker_pending_commit_recovery_cycle_event.ts
apps/api/src/platform/simulation/simulation_worker_pending_commit_recovery_cycle_event.test.ts
apps/api/src/platform/simulation/simulation_worker_pending_commit_recovery_cycle_event_sink.ts
apps/api/src/platform/simulation/simulation_worker_pending_commit_recovery_cycle_event_sink.test.ts
apps/api/src/platform/simulation/simulation_worker_pending_commit_recovery_cycle_event_sink_memory.ts
apps/api/src/platform/simulation/simulation_worker_pending_commit_recovery_cycle_event_sink_memory.test.ts
apps/api/src/platform/simulation/simulation_worker_pending_commit_recovery_scheduler.ts
apps/api/src/platform/simulation/simulation_worker_pending_commit_recovery_scheduler.test.ts
apps/api/src/platform/simulation/simulation_worker_pending_commit_recovery_scheduler_runner.ts
apps/api/src/platform/simulation/simulation_worker_pending_commit_recovery_scheduler_runner.test.ts
apps/api/src/platform/simulation/simulation_worker_pending_commit_recovery_scheduler_state.ts
apps/api/src/platform/simulation/simulation_worker_pending_commit_recovery_scheduler_state.test.ts
apps/api/src/platform/simulation/simulation_worker_pending_commit_recovery_scheduler_state_runner.ts
apps/api/src/platform/simulation/simulation_worker_pending_commit_recovery_scheduler_state_runner.test.ts
apps/api/src/platform/simulation/simulation_worker_pending_commit_recovery_scheduler_failure_event.ts
apps/api/src/platform/simulation/simulation_worker_pending_commit_recovery_scheduler_failure_event.test.ts
apps/api/src/platform/simulation/simulation_worker_pending_commit_recovery_scheduler_failure_event_sink.ts
apps/api/src/platform/simulation/simulation_worker_pending_commit_recovery_scheduler_failure_event_sink.test.ts
apps/api/src/platform/simulation/simulation_worker_pending_commit_recovery_scheduler_failure_event_sink_memory.ts
apps/api/src/platform/simulation/simulation_worker_pending_commit_recovery_scheduler_failure_event_sink_memory.test.ts
apps/api/src/platform/simulation/simulation_worker_pending_commit_recovery_scheduler_timer.ts
apps/api/src/platform/simulation/simulation_worker_pending_commit_recovery_scheduler_timer.test.ts
apps/api/src/platform/simulation/simulation_worker_pending_commit_recovery_scheduler_timer_node.ts
apps/api/src/platform/simulation/simulation_worker_pending_commit_recovery_scheduler_timer_node.test.ts
apps/api/src/platform/simulation/simulation_worker_pending_commit_recovery_scheduler_runtime_wiring.ts
apps/api/src/platform/simulation/simulation_worker_pending_commit_recovery_scheduler_runtime_wiring.test.ts
apps/api/src/platform/simulation/simulation_worker_pending_commit_recovery_scheduler_runtime_config.ts
apps/api/src/platform/simulation/simulation_worker_pending_commit_recovery_scheduler_runtime_config.test.ts
apps/api/src/platform/simulation/simulation_worker_pending_commit_recovery_scheduler_runtime_env.ts
apps/api/src/platform/simulation/simulation_worker_pending_commit_recovery_scheduler_runtime_env.test.ts
apps/api/src/platform/simulation/simulation_worker_pending_commit_recovery_scheduler_shutdown_hook.ts
apps/api/src/platform/simulation/simulation_worker_pending_commit_recovery_scheduler_shutdown_hook.test.ts
apps/api/src/platform/simulation/simulation_worker_pending_commit_recovery_scheduler_process_lifecycle.ts
apps/api/src/platform/simulation/simulation_worker_pending_commit_recovery_scheduler_process_lifecycle.test.ts
apps/api/src/platform/simulation/simulation_worker_pending_commit_recovery_scheduler_status.ts
apps/api/src/platform/simulation/simulation_worker_pending_commit_recovery_scheduler_status.test.ts
apps/api/src/platform/simulation/simulation_runtime_capability_descriptor.ts
apps/api/src/platform/simulation/simulation_runtime_capability_descriptor.test.ts
apps/api/src/core/runtime/platform_runtime_scheduler_lifecycle.ts
apps/api/src/core/runtime/platform_runtime_scheduler_lifecycle.test.ts
apps/api/src/platform/simulation/simulation_worker_pending_commit_recovery_scheduler_runtime_service.ts
apps/api/src/platform/simulation/simulation_worker_pending_commit_recovery_scheduler_runtime_service.test.ts
apps/api/src/platform/simulation/simulation_worker_pending_commit_recovery_scheduler_runtime_invocation.ts
apps/api/src/platform/simulation/simulation_worker_pending_commit_recovery_scheduler_runtime_invocation.test.ts
apps/api/src/platform/simulation/simulation_worker_pending_commit_recovery_runner_factory.ts
apps/api/src/platform/simulation/simulation_worker_pending_commit_recovery_runner_factory.test.ts
apps/api/src/presets/core/platform_core_runtime_services.test.ts
apps/api/src/routes/simulation.ts
apps/api/src/routes/simulation.test.ts
apps/api/src/routes/simulation_postgres.integration.test.ts
apps/api/schema/baseline/45_simulation_runtime.sql
```

这些代码只证明最小闭环，不代表最终大规模实现已经完成。

## 文件大小约束

为了防止大规模推进时形成难维护巨文件，后续新增或持续修改的 simulation 相关文件应遵守：

```text
hard limit: 1000 lines per file
target:     600 lines or less for active implementation files
preferred: split by responsibility before a file reaches 800 lines
```

例外必须写进对应设计文档，并说明为什么不能拆。

## 代码推进门槛

进入下一轮代码前，至少需要明确：

- 当前要实现的是 control plane、ledger store、runner、metric store、spatial adapter、proposal bridge 还是 UI。
- 该实现是否读取真实对象；如果读取，必须通过 snapshot/materializer adapter。
- 该实现是否写入真实对象；如果写入，只能通过 proposal bridge。
- 新增文件预计放在哪个目录，是否会推动任何现有文件接近 1000 行。
- 需要哪一组 contract test 来证明未来替换实现不会破坏语义。

## 与既有设计的关系

本目录是对以下文档的拆分和深化：

```text
docs/simulation/time-series-simulation-layer-integration-plan/README.md
docs/simulation/simulation-foundation-technical-design.md
```

原文档继续保留作为第一阶段背景和长文规划；本目录负责把大规模推进拆成可执行、可验收、可控文件体量的设计块。
