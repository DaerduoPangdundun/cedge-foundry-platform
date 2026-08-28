# Worker Callback Route Contract

## Current Status

The HTTP callback route registration gate now reuses this contract as a narrow
adapter. Runtime handler composition, callback idempotency, and worker token
validation remain separate gates.

## 目的

worker result 的计算、幂等、handoff 和 service commit 顺序已经拆开。下一步如果直接写 HTTP callback route，很容易把 auth、project scope、worker result normalization、job store、commitTick 和 result committed marker 混在一起。

本文件先定义 worker callback route contract：

- route 只接收 worker result envelope。
- route 必须先做 project/write access gate。
- route 通过 path params 固定 `runId`、`jobId`、`tickIndex`。
- request contract helper 只做输入归一化。
- coordinator、store、handoff、service commit 仍留在内部 service/orchestration 层。

## 当前阶段

允许落最小 request contract helper：

```text
apps/api/src/platform/simulation/simulation_worker_callback_contract.ts
apps/api/src/platform/simulation/simulation_worker_callback_contract.test.ts
apps/api/src/routes/simulation_worker_callback_route_contract.ts
apps/api/src/routes/simulation_worker_callback_route_contract.test.ts
```

当前不做：

```text
HTTP route registration
PlatformSimulationService public method
worker auth token validation
result store write
job lifecycle update
coordinator decision
commitTick
markResultCommitted
background retry
```

route contract helper 只允许做：

```text
match future callback path
enforce POST method
return write access mode
return project scope filters
mirror simulation write projectId gate when auth is enabled
```

它不允许做：

```text
read JSON body
call PlatformSimulationService
call SimulationWorkerStores
call commitTick
call markResultCommitted
```

## Future Route Shape

建议未来 route：

```text
POST /api/simulation-runs/:runId/worker-jobs/:jobId/ticks/:tickIndex/result
```

query scope 仍使用现有 simulation route 约定：

```text
projectId
resourceId
resourceType
organizationId
spaceId
```

body 是 `SimulationWorkerResultEnvelope`。

## Access Gate

route 必须先执行：

```text
requireSimulationProjectAccess(write)
```

没有 `projectId` 且 auth 已启用时，仍返回：

```text
simulation write access requires projectId
```

worker token 或 worker pool 身份之后可以独立增加，但不能替代 project write gate。

## Request Contract Helper

helper 输入：

```text
runId from path
jobId from path
tickIndex from path
body SimulationWorkerResultEnvelope
receivedAt
actor
```

helper 输出：

```text
expectation
normalized result envelope
receivedAt
actor
```

helper 不需要：

```text
SimulationStore
SimulationWorkerStores
PlatformSimulationService
route auth
project service
coordinator
commit handoff
```

## Validation Rules

path params 必须满足：

```text
runId non-empty string
jobId non-empty string
tickIndex positive integer
```

body 必须满足已有 worker result envelope contract：

```text
jobId matches path jobId
runId matches path runId
tickIndex matches path tickIndex
status completed or failed
failed result cannot include ledger output
outputHash matches canonical hash when supplied
```

## Error Mapping

helper 抛出的 `SimulationServiceError` 可以由未来 route 映射为 HTTP：

```text
400 invalid path/body shape
409 mismatch, hash conflict, invalid failed output
```

route 层错误仍由 `HttpRouteError` 或 `sendRouteError` 处理。

## Later Service Flow

未来 route 通过 helper 后，内部 service 可以按顺序执行：

```text
normalizeSimulationWorkerCallbackRequest
load run/job/current committed tick evidence
decideSimulationWorkerResult
applySimulationWorkerDecisionToJob
createSimulationWorkerResultRecord
prepareSimulationWorkerCommitHandoff
commitSimulationWorkerServiceTick
```

这条链路每一步都已有或应该有独立 contract test。route 不重新实现这些语义。

## Contract Tests

当前 helper 必须覆盖：

```text
path params become expectation
body is normalized and outputHash computed
job/run/tick mismatch rejected
invalid path tick rejected
failed result with ledger output rejected
helper exposes no store or commit capability
route helper returns write access mode
route helper rejects non-POST method
route helper mirrors authenticated projectId gate
```

## 后续升级

后续再进入：

```text
route-level auth tests
worker token or signed callback header
service internal worker result callback method
PostgreSQL transaction alignment
callback idempotency response shape
observability and readiness
```

这些要等 request contract 稳定后再接入，不要在第一版 route 内一次性完成。
