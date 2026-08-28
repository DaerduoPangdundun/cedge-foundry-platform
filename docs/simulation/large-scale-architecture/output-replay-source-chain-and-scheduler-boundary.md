# Output Replay Source Chain And Scheduler Boundary

日期：2026-06-25

## 目的

single source resolver 已经能把一个 replay source 的原始 worker output 转成 recovery 可用语义。下一层需要解决的是多来源选择，但不能把 scheduler、锁、队列 claim、blob/cache/recompute 细节混在一起。

本文件定义 output replay source chain：

- source chain 只负责按顺序尝试多个 replay source。
- source chain 不读取或写入 job/result store。
- source chain 不 claim pending_commit 队列。
- source chain 不注册 scheduler、HTTP route 或后台 worker。
- source chain 不知道 blob、cache、recompute 的内部实现。

## 当前阶段

允许落最小 source chain helper：

```text
apps/api/src/platform/simulation/simulation_worker_output_replay_chain.ts
apps/api/src/platform/simulation/simulation_worker_output_replay_chain.test.ts
```

允许同步：

```text
apps/api/src/platform/simulation/simulation_worker_output_replay_source.ts
docs/simulation/large-scale-architecture/README.md
docs/simulation/large-scale-architecture/implementation-sequencing-and-code-gates.md
```

当前不做：

```text
pending recovery scheduler
queue claim or lock
lease table
PostgreSQL schema change
blob metadata store
object storage client
deterministic recompute runner
HTTP route
```

## Chain Input

source chain 输入保持窄边界：

```text
result
run.currentTick
run.runId
sources[]
```

`result` 是 pending recovery 的证据来源。`run` 只提供 adapter 决策所需的最小上下文。`sources` 是已构造好的 replay source 列表，chain 不负责创建具体 source。

## Stop Policy

source chain 按顺序调用 `resolveSimulationWorkerOutputReplayFromSource`。

继续尝试后续 source：

```text
not_found
source_unavailable
```

停止并返回当前 source 语义：

```text
ready
mismatch
not_ready
skipped
invalid_replay
```

原因是：一旦某个 source 找到了 output，后续 source 不应该掩盖它的语义。尤其是 `invalid_replay` 和 `mismatch`，它们代表证据损坏或证据冲突，不应该被后续 source 的成功结果覆盖。

## Exhausted Outcome

全部 source 尝试结束后：

```text
all not_found -> not_found
at least one source_unavailable and no found output -> source_unavailable
empty sources -> not_found
```

chain outcome 必须携带 attempts：

```text
sourceId
kind
reason when available
errorMessage when invalid_replay
```

这些 attempts 是未来 scheduler 记录恢复诊断、指标和重试策略的输入，但当前 chain 自己不写入这些地方。

## Scheduler Boundary

未来 pending recovery scheduler 可以按这个顺序组合现有模块：

```text
1. resultStore.listPendingCommit(limit)
2. load run/tick evidence through simulation store or service boundary
3. resolveSimulationWorkerOutputReplaySourceChain
4. recoverPendingSimulationWorkerResultCommit
5. record diagnostics and retry metadata
```

scheduler 不应该：

```text
directly parse blob/cache/recompute payload
directly call normalizeSimulationWorkerResultEnvelope
directly construct commit payload
directly mutate commit ledger
directly know proposal or real-world object writes
```

这样 source chain、output replay adapter、pending commit recovery 和 commit handoff 仍然可以分别测试。

## Performance Position

source chain 是性能地基的一小块，不是最终吞吐实现。

当前版本只保证：

```text
ordered lookup
early stop on semantic output
attempt evidence
no global lock
no queue claim
```

未来性能扩展应该放在 scheduler 和 source 实现层：

```text
batch listPendingCommit
bounded concurrency
source readiness circuit breaker
source-level cache
lease/claim table after schema design
metrics around attempts and latency
```

不要把这些能力塞进 chain helper，否则 chain 会变成第二个 scheduler。

## Contract Tests

当前测试必须覆盖：

```text
continues after not_found
continues after source_unavailable
returns source_unavailable when no source is found but one is unavailable
returns not_found when all sources miss or source list is empty
stops on invalid_replay
stops on adapter semantic outcomes such as mismatch
```

## 后续升级

后续可以进入：

```text
pending recovery scheduler design
source readiness metrics
bounded recovery batch executor
lease/claim schema design
blob/cache/recompute concrete source design
```

在 scheduler design 完成前，不要把 source chain 直接接到后台循环或 route。
