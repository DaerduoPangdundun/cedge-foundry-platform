# Output Replay Adapter Contract

## 目的

pending commit queue 已经能列出等待恢复的 result，但 `pending_commit` result 本身只保存轻量 evidence，不保存完整 worker output。要自动恢复 ledger commit，系统必须先从某个 replay 来源拿回完整 worker result envelope，再安全地转成 `ready_to_commit` decision。

本文件定义第一版 output replay adapter contract：

- adapter 不读 HTTP request。
- adapter 不读真实对象。
- adapter 不写 result store 或 ledger。
- adapter 只校验 replayed worker output 与 pending result evidence 是否一致。
- adapter 只在 replayed output 仍是 next tick 时返回 `ready_to_commit` decision。

## 当前阶段

允许落最小 helper：

```text
apps/api/src/platform/simulation/simulation_worker_output_replay.ts
apps/api/src/platform/simulation/simulation_worker_output_replay.test.ts
```

允许同步：

```text
docs/simulation/large-scale-architecture/README.md
docs/simulation/large-scale-architecture/implementation-sequencing-and-code-gates.md
```

当前不做：

```text
worker output blob table
object storage client
callback replay cache
deterministic recompute runner
pending recovery scheduler
HTTP route response replay
```

## 输入

helper 输入：

```text
pending result record
current run
replayed normalized worker result envelope
optional replay reference metadata
```

第一版调用方必须先完成：

```text
load output blob
or load callback replay cache
or recompute worker output
or otherwise produce NormalizedSimulationWorkerResultEnvelope
```

## Identity Checks

replayed output 必须匹配 pending result：

```text
jobId
runId
tickIndex
outputHash
```

不匹配时返回 mismatch，不进入 coordinator，也不调用 recovery commit helper。

## Decision Checks

匹配后调用 coordinator：

```text
decideSimulationWorkerResult({ run, result: replayedResult })
```

只接受：

```text
ready_to_commit
```

其它 decision 都返回 `not_ready` outcome：

```text
already_committed
conflict
failed_result
not_ready
```

过去 tick 的 `already_committed` 标记仍由 pending recovery helper 通过 committed tick evidence 处理；output replay adapter 不负责 mark committed。

## Outcome

第一版 outcome：

```text
ready
mismatch
not_ready
skipped
```

`ready` 返回 `SimulationWorkerReadyToCommitDecision`，可传给 `recoverSimulationWorkerPendingCommit`。

`mismatch` 表示 replayed output 和 result evidence 不一致。

`not_ready` 表示 replayed output 有效，但当前 run/tick 状态不允许重提 commit。

`skipped` 表示 result 不是 `pending_commit + ready_to_commit`，adapter 不处理。

## Output Reference Boundary

未来 `outputRef` 可以描述 replay 来源：

```text
kind
uri
outputHash
sizeBytes
expiresAt
contentType
```

但 resolver 必须满足：

```text
outputHash is still authoritative
outputRef never grants real object write access
result store does not dereference outputRef
adapter receives already loaded worker envelope
```

## Contract Tests

当前 helper 必须覆盖：

```text
matching pending result and next tick returns ready decision
outputHash mismatch returns mismatch
job/run/tick mismatch returns mismatch
future tick returns not_ready
failed replayed result returns not_ready
non pending result returns skipped
```

## 后续升级

后续再进入：

```text
output replay source interface
blob metadata schema
callback replay cache
pending recovery scheduler wiring
readiness metrics for replay failures
```

在 replay source 明确前，不要让 scheduler 直接调用 commit helper。
