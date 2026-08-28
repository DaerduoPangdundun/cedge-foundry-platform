# Worker Job Result Store Lifecycle

## 目的

前面已经定义了 worker result envelope 和 coordinator decision。接下来要设计 worker job/result store，但不能直接把 queue、lease、result、ledger commit 都塞进一张大表或一个 service 方法。

本文件定义 job/result store 生命周期：

- job store 管计算任务的调度状态。
- result store 管 worker 输出的幂等证据。
- coordinator 只做 result 决策。
- `PlatformSimulationService` 仍负责最终 `commitTick`。

## 当前阶段

允许落最小状态机 helper 和第一层 store contract：

```text
apps/api/src/platform/simulation/simulation_worker_job_lifecycle.ts
apps/api/src/platform/simulation/simulation_worker_job_lifecycle.test.ts
apps/api/src/platform/simulation/simulation_worker_store.ts
apps/api/src/platform/simulation/memory_simulation_worker_store.ts
apps/api/src/platform/simulation/simulation_worker_store.test.ts
```

当前不做：

```text
PostgreSQL schema
queue implementation
lease poller
worker callback route
background scheduler
readiness.workers
UI pending job panel
```

## Store Interface Boundary

第一层 store 只提供显式 job/result 持久化语义，不提供调度循环。

允许：

```text
createJob(job)
getJob(jobId)
listJobs(query, limit)
leaseJob(jobId, leaseRequest)
claimNextJob(query, leaseRequest)
applyDecisionToJob(jobId, coordinatorDecision, now)
cancelJob(jobId, now)
expireJob(jobId, now)
createResult(resultRecord)
getResult(resultId)
getResultByOutputHash(runId, tickIndex, outputHash)
listResultsForJob(jobId, limit)
listResultsForTick(runId, tickIndex, limit)
markResultCommitted(resultId, now)
```

不允许：

```text
lease poller
worker pool selection
priority queue ordering
ledger commit
real-world object read/write
```

`leaseJob(jobId)` 仍然保留显式 jobId 路径。`claimNextJob(query, leaseRequest)` 只领取一个 oldest queued/retry_wait job；
后续 scheduler 可以循环调用它，但循环、优先级和 worker pool 不属于当前 store helper。

## Job Record

job record 建议字段：

```text
jobId
runId
scenarioId
tickIndex
status
attempt
maxAttempts
rulePackId
inputHash
leaseOwner
leaseToken
leaseExpiresAt
lastError
createdAt
updatedAt
completedAt
```

第一阶段状态：

```text
queued
leased
retry_wait
succeeded
failed
cancelled
expired
conflict
```

状态含义：

- `queued`: 可以被 worker claim。
- `leased`: worker 已领取，lease 未结束。
- `retry_wait`: 上一次失败，等待下一次调度。
- `succeeded`: result 已被接受，后续可由 service commit 或已完成幂等确认。
- `failed`: 达到重试上限或不可重试失败。
- `cancelled`: 调用方取消。
- `expired`: job 过期，不再调度。
- `conflict`: result 与已提交 tick 或幂等证据冲突。

## Result Record

result record 建议字段：

```text
resultId
jobId
runId
tickIndex
status
outputHash
inputHash
workerVersion
decisionKind
diagnostics
createdAt
committedAt
```

result status 建议：

```text
pending_commit
committed
duplicate
conflict
failed
not_ready
```

result record 不保存完整大型 output。大型 output 后续可以放：

```text
worker output blob
temporary object storage
ledger commit payload
```

但第一阶段不做。

## 状态转换

job 状态转换允许：

```text
queued -> leased
leased -> succeeded
leased -> retry_wait
leased -> failed
leased -> conflict
leased -> expired
retry_wait -> leased
queued -> cancelled
leased -> cancelled
retry_wait -> cancelled
queued -> expired
retry_wait -> expired
```

不允许：

```text
succeeded -> any
failed -> any
cancelled -> any
expired -> leased
conflict -> leased
```

这些 terminal 状态只能由后续明确的 replay/requeue API 生成新 job。

## Coordinator Decision 映射

coordinator decision 到 job/result 的建议映射：

```text
ready_to_commit -> job.succeeded + result.pending_commit
already_committed -> job.succeeded + result.duplicate
conflict -> job.conflict + result.conflict
not_ready -> job.retry_wait + result.not_ready
failed_result with attempts left -> job.retry_wait + result.failed
failed_result without attempts left -> job.failed + result.failed
```

注意：`ready_to_commit` 仍不代表 ledger 已提交。它只表示 result 可以进入 service 的 commit 路径。

pending result 进入 service commit 路径前，还需要经过 [Worker Result Commit Handoff 设计](worker-result-commit-handoff.md)，用于补充 `outputHash` evidence diagnostic 并校验 next tick。

## Retry Policy

第一阶段只定义保守规则：

```text
attempt starts at 0
claim increments attempt by 1
attempt < maxAttempts can retry
attempt >= maxAttempts becomes failed
```

不要把指数退避、worker pool、priority queue、cron scheduler 混进这个 helper。后续可以在 scheduler 层使用 `retryAfter`。

## Idempotency

job store 不判断 ledger 幂等。

幂等判断来源：

```text
worker result outputHash
coordinator decision
committed tick evidence
future result table unique key
```

未来 result table 需要唯一约束：

```text
organization_id
space_id
run_id
tick_index
output_hash
```

冲突检测还需要：

```text
run_id
tick_index
different output_hash
```

## Contract Tests

当前 helper 必须覆盖：

```text
queued job can be leased and increments attempt
retry_wait job can be leased and increments attempt
terminal jobs cannot be leased
failed_result maps to retry_wait when attempts remain
failed_result maps to failed when attempts are exhausted
conflict decision maps to conflict terminal state
succeeded job cannot transition again
cancelled job cannot be leased
job store leases only by explicit jobId
job store claims one oldest queued or retry_wait job
result store is idempotent on runId + tickIndex + outputHash
result store does not persist full ledger output
committed marker only applies to pending_commit results
```

## 后续升级

后续再进入：

```text
PostgreSQL table design
RLS scope columns
lease query indexes
result unique constraints
callback route
readiness.workers
worker queue metrics
```

这些需要和 `operations-migration-readiness.md`、PostgreSQL migration gate 一起推进。
