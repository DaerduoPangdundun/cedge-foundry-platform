# Cycle Observability Sink Boundary

日期：2026-06-25

## 目的

cycle observability event shape 已经能把单次 pending recovery cycle 包成稳定 event。下一层需要定义一个注入式 sink，让调用方可以选择记录 event，但当前仍然不能接真实日志、metrics store、数据库、HTTP route 或 scheduler loop。

本文件定义第一版 cycle observability sink：

- sink 只消费 `SimulationWorkerPendingRecoveryCycleEvent`。
- sink 只通过注入接口调用。
- cycle 可以在构造 event 后调用 sink。
- sink helper 返回已记录的 event，方便测试和后续编排。
- sink 不拥有后台生命周期。
- sink 不读取 store、retry provider、worker result、run 或 tick。
- sink 不写数据库、metrics store 或真实 logger。
- sink 不注册 route、timer 或 scheduler loop。

## 当前阶段

允许落最小 sink helper：

```text
apps/api/src/platform/simulation/simulation_worker_pending_commit_recovery_cycle_event_sink.ts
apps/api/src/platform/simulation/simulation_worker_pending_commit_recovery_cycle_event_sink.test.ts
```

允许同步：

```text
apps/api/src/platform/simulation/simulation_worker_pending_commit_recovery_cycle.ts
apps/api/src/platform/simulation/simulation_worker_pending_commit_recovery_cycle.test.ts
docs/simulation/large-scale-architecture/README.md
docs/simulation/large-scale-architecture/implementation-sequencing-and-code-gates.md
docs/simulation/large-scale-architecture/cycle-observability-event-shape-boundary.md
```

当前不做：

```text
metrics store persistence
logger integration
HTTP route
UI panel
timer registration
scheduler loop
queue claim or lease
PostgreSQL schema change
```

## Sink Interface

第一版接口：

```text
recordPendingRecoveryCycleEvent(event) -> Promise<void>
```

helper 输入：

```text
event
sink
```

helper 输出：

```text
event
```

helper 不生成 event；event 仍然由 event builder 负责。

## Cycle Integration

bounded cycle 允许可选输入：

```text
observability?: SimulationWorkerPendingRecoveryCycleEventSink
```

如果提供 sink，cycle 在生成 event 后调用 sink。没有 sink 时，cycle 只返回 event，不做额外动作。

## Contract Tests

当前测试必须覆盖：

```text
records cycle event through injected sink
returns the same event after recording
cycle records event when optional sink is supplied
cycle still returns event without sink
does not call sink before event is built
```

## 后续升级

后续再进入：

```text
retry state persistence design
claim/lease schema design
bounded scheduler loop
```

cycle observability sink adapters 进入代码阶段后，sink 仍然只是接口和注入点；memory adapter 只能保存内存副本，不要把真实 logger、metrics store 或数据库写入放进本层。
