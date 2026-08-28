# Retry Decision Application Boundary

日期：2026-06-25

## 目的

retry policy 已经能把 pending recovery diagnostics 分类为 `retry_later`、`dead_letter` 或 `no_retry`。下一层需要把这个 decision 应用到 retry state provider，但仍然不能接 PostgreSQL schema、claim、lease、scheduler loop 或 recovery executor。

本文件定义第一版 retry decision application boundary：

- application 只消费 diagnostics 和注入的 retry state provider。
- application 只调用 policy、`getRetryState` 和 `putRetryState`。
- application 使用现有 `applySimulationWorkerPendingRecoveryRetryDecision` 生成新 state。
- application 不读取 worker result、run、tick 或 pending queue。
- application 不执行 recovery，不调用 replay source，不调用 planner。
- application 不 claim、lease、注册 route 或修改 schema。

## 当前阶段

允许落最小 application helper：

```text
apps/api/src/platform/simulation/simulation_worker_pending_commit_retry_application.ts
apps/api/src/platform/simulation/simulation_worker_pending_commit_retry_application.test.ts
```

允许同步：

```text
docs/simulation/large-scale-architecture/README.md
docs/simulation/large-scale-architecture/implementation-sequencing-and-code-gates.md
docs/simulation/large-scale-architecture/reload-skip-diagnostics-adapter-boundary.md
```

当前不做：

```text
PostgreSQL retry state table
dead-letter persistence table
queue claim or lease
scheduler loop
HTTP route
recovery execution
```

## Input

单条 application 输入：

```text
diagnostic
provider
now
baseDelayMs
maxAttempts
optional policy function
```

batch application 输入：

```text
diagnostics[]
provider
now
baseDelayMs
maxAttempts
optional policy function
```

## Output

单条结果：

```text
applied
skipped
```

`applied` 必须包含：

```text
diagnostic
decision
state
existing state if present
```

`skipped` 第一版只允许：

```text
missing_result_id
```

没有 `resultId` 的 diagnostic 不能写 retry state。典型例子是 batch-level limit diagnostic。

## Batch Rule

batch application 必须按输入顺序逐条执行：

```text
input order preserved
sequential application
provider state visible to later diagnostics for same resultId
no concurrency
```

这样同一个 result 的多条 diagnostics 不会互相覆盖 attempt count。

## Contract Tests

当前测试必须覆盖：

```text
applies retry_later decision through provider with incremented attempt
applies dead_letter decision without incrementing attempt
applies no_retry decision as completed state
skips diagnostics without resultId without provider writes
preserves batch order and lets later diagnostics see earlier state
```

## 后续升级

后续再进入：

```text
claim/lease schema design
bounded scheduler loop
```

bounded recovery cycle 进入代码阶段后，application helper 仍然只能依赖 provider 接口；cycle 可以调用 application helper，但不要引入任何数据库表、事务、锁或 claim 语义。
