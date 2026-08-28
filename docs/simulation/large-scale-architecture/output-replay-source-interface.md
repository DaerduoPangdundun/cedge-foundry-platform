# Output Replay Source Interface

## 目的

output replay adapter 已经能验证一个已加载的 worker envelope，但还缺一层来源接口。未来 replay 来源可能是 blob、callback cache、deterministic recompute 或外部对象存储；如果 scheduler 直接知道这些实现，会把恢复、存储、网络和提交逻辑混成一个入口。

本文件定义第一版 output replay source interface：

- source 只负责按 result evidence 读取原始 worker result envelope。
- resolver 负责 normalize envelope。
- adapter 负责把 normalized envelope 转成 recovery-ready decision。
- source 不写 result store、ledger、job store。
- source 不读取真实对象，也不生成 proposal。

## 当前阶段

允许落最小 source resolver：

```text
apps/api/src/platform/simulation/simulation_worker_output_replay_source.ts
apps/api/src/platform/simulation/simulation_worker_output_replay_source.test.ts
```

允许同步：

```text
docs/simulation/large-scale-architecture/README.md
docs/simulation/large-scale-architecture/implementation-sequencing-and-code-gates.md
```

当前不做：

```text
PostgreSQL blob metadata table
object storage client
callback replay cache implementation
deterministic recompute runner
pending recovery scheduler
HTTP callback response replay
```

## Source Query

source query 只能使用 result evidence：

```text
resultId
jobId
runId
tickIndex
outputHash
```

这些字段足以定位 replay output。source 不接收 `SimulationRun`，避免 source 自己做 tick decision。

## Source Result

source 返回三类结果：

```text
found
not_found
unavailable
```

`found` 必须包含原始 `SimulationWorkerResultEnvelope`，resolver 再执行 normalization。

`not_found` 表示当前 source 没有对应 output。

`unavailable` 表示 source 临时不可用，调用方可以稍后重试。

## Resolver Flow

resolver 顺序：

```text
1. call source.loadWorkerOutput(query)
2. not_found -> return not_found
3. unavailable -> return source_unavailable
4. found -> normalizeSimulationWorkerResultEnvelope with result evidence expectation
5. normalization failure -> return invalid_replay
6. resolveSimulationWorkerOutputReplay
```

resolver 不捕获或转换 `resolveSimulationWorkerOutputReplay` 的 semantic outcomes：

```text
ready
mismatch
not_ready
skipped
```

这些保持由 adapter 定义。

## Output Hash Authority

`outputHash` 仍是权威证据：

```text
source outputHash can be present or absent
if present, it must match canonical computed outputHash
computed outputHash must match pending result outputHash
```

source 不能通过自己的 URI 或 metadata 覆盖 outputHash。

## Contract Tests

当前 resolver 必须覆盖：

```text
found source normalizes envelope and returns adapter ready outcome
not_found source returns not_found
unavailable source returns source_unavailable
invalid raw envelope returns invalid_replay
found source with different canonical output returns mismatch or invalid_replay
```

## 后续升级

后续再进入：

```text
outputRef schema design
blob metadata store
callback replay cache
deterministic recompute source
output replay source chain
source readiness metrics
```

source chain 只负责来源顺序和停止策略；scheduler 不应该直接知道具体 replay 存储实现。
