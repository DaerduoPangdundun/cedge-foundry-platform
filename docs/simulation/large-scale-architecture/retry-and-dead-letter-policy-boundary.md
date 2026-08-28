# Retry And Dead Letter Policy Boundary

日期：2026-06-25

## 目的

recovery diagnostics sink 已经能把 batch/executor outcome 转成结构化诊断记录。下一层需要根据诊断判断是否应该重试、停止或进入 dead-letter，但仍然不能直接修改 worker result、job、queue、数据库或 scheduler loop。

本文件定义第一版 retry and dead-letter policy boundary：

- policy 只消费 diagnostics record。
- policy 只返回决策，不执行决策。
- policy 不写 job/result store。
- policy 不定义数据库表。
- policy 不注册后台循环或 HTTP route。

## 当前阶段

允许落最小 policy helper：

```text
apps/api/src/platform/simulation/simulation_worker_pending_commit_retry_policy.ts
apps/api/src/platform/simulation/simulation_worker_pending_commit_retry_policy.test.ts
```

允许同步：

```text
docs/simulation/large-scale-architecture/README.md
docs/simulation/large-scale-architecture/implementation-sequencing-and-code-gates.md
docs/simulation/large-scale-architecture/recovery-diagnostics-sink-boundary.md
```

当前不做：

```text
retry metadata table
dead-letter table
job status mutation
result status mutation
queue claim or lease
HTTP route
background scheduler loop
```

## Policy Input

policy 输入保持可替换：

```text
diagnostic
attemptCount
maxAttempts
baseDelayMs
now
```

`attemptCount` 和 `maxAttempts` 由未来 scheduler 或 retry state provider 传入。当前 policy 不读取这些值的来源。

## Policy Output

policy 只返回三类决策：

```text
no_retry
retry_later
dead_letter
```

决策字段：

```text
action
reason
diagnostic
nextRetryAt when retry_later
```

## Default Rules

当前默认规则：

```text
recovered committed or marked_committed -> no_retry
not_executed skip -> no_retry
batch skipped_by_limit -> retry_later
warning diagnostics -> retry_later
error diagnostics -> dead_letter
info diagnostics -> no_retry
retry_later with attempts exhausted -> dead_letter
```

这是一版保守策略：可恢复的临时状态继续重试，证据冲突或损坏进入 dead-letter，已经成功或跳过的不再重试。

## Relationship To Diagnostics

policy 不重新解释 recovery output。它只读 diagnostics code/severity/workKind/details：

```text
diagnostics builder owns outcome to diagnostic mapping
retry policy owns diagnostic to retry decision mapping
```

这样后续 diagnostics 持久化和 retry state 可以独立替换。

## Contract Tests

当前测试必须覆盖：

```text
committed diagnostic maps to no_retry
warning diagnostic maps to retry_later with nextRetryAt
error diagnostic maps to dead_letter
skip diagnostic maps to no_retry
retryable diagnostic exceeding max attempts maps to dead_letter
```

## 后续升级

后续再进入：

```text
dead-letter persistence design
claim/lease schema design
bounded scheduler loop
operator review workflow
```

即使 retry state provider 存在，也不要让 policy 直接读写持久化状态；policy 仍然只返回决策。
