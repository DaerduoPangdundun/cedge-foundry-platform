# Proposal Bridge Contract 设计

日期：2026-06-25

## 目标

`SimulationProposalBridge` 是 simulation 结果进入真实世界治理写入链路的唯一出口。它可以把 run 的事件、指标、状态和诊断转成 proposal draft，但不能在 tick 内直接改真实对象或源系统。

本文件定义 proposal bridge 的触发方式、证据包、权限、幂等和失败语义。

## 核心原则

- 仿真结果默认停留在 simulation ledger。
- 进入真实世界必须通过 proposal、dry-run、execution 链路。
- proposal bridge 只能生成治理写入建议，不直接执行真实写入。
- proposal 必须带 run/tick/event/metric evidence。
- bridge 不能在每个 tick 隐式触发。
- 用户或策略必须显式选择要推广的结果。

## 分层位置

```mermaid
flowchart TB
  run["SimulationRun\nledger evidence"]
  bridge["SimulationProposalBridge"]
  proposal["write.proposals\nproposal draft"]
  dryrun["dry-run"]
  execution["execution"]
  real["Real Object / Source System"]

  run --> bridge
  bridge --> proposal
  proposal --> dryrun
  dryrun --> execution
  execution --> real
```

禁止路径：

```text
tick runner -> real object writes
simulation service -> source plugin writes
proposal bridge -> execution without proposal
```

## 触发方式

### Manual Review

用户在 UI 中选择 run 结果，生成 proposal draft。

适合：

- 经营策略建议。
- 产线调参建议。
- 城市资源调度建议。

### Policy Gate

治理策略允许某类 run 自动生成 draft，但仍需审批。

适合：

- 低风险配置建议。
- 成本优化建议。
- 排程方案建议。

### Batch Candidate

多 run 对比后选择最佳结果生成 proposal。

适合：

- Monte Carlo。
- 参数扫描。
- 多策略对比。

不允许：

- tick 推进时自动真实写入。
- worker 完成时直接 execution。

## 输入契约

proposal bridge 输入：

```text
runId
scenarioId
selectedTickRange
selectedEventIds
selectedMetricKeys
selectedStateObjects
targetActionTypeId
proposalIntent
reviewPolicyId
scope
actor
```

输入必须来自已提交的 simulation ledger，不能来自未审计的 runner 临时输出。

## Evidence Bundle

proposal 必须保留证据包：

```text
simulationRunId
scenarioId
snapshotId
ontologyVersion
tickRange
eventIds
metricRefs
stateRefs
diagnosticsRefs
comparisonRunIds
generatedAt
generatedBy
bridgeVersion
```

证据包用于：

- 审批解释。
- dry-run 输入。
- execution 后追溯。
- 失败回滚分析。

## 输出契约

proposal bridge 输出：

```text
proposalId
status
targetActionTypeId
draftPayload
evidence
warnings
requiresApproval
createdAt
```

输出不是 execution result。

## 权限语义

生成 proposal 需要同时满足：

```text
read access to simulation run
write/propose access to target project/resource
permission to use target action type
policy gate approval if required
```

即使用户能查看 run，也不一定能生成真实写入 proposal。

## 幂等语义

Bridge 应支持幂等键：

```text
runId
selectedTickRange
targetActionTypeId
proposalIntent
evidenceHash
actor or policyId
```

重复请求：

- 相同 evidenceHash 可返回已有 draft。
- 不同 evidenceHash 必须创建新 draft 或返回 conflict。

不要静默覆盖已有 proposal。

## Dry-Run 关系

proposal bridge 不直接执行 dry-run，但应提供 dry-run 所需上下文：

```text
target action type
target object set or object ids
proposed parameters
simulation evidence
expected impact metrics
```

dry-run 由真实写入治理链路负责。

## 失败语义

建议错误分类：

```text
400 invalid proposal request
403 proposal access forbidden
404 simulation run or evidence not found
409 proposal evidence changed
422 target action incompatible with evidence
503 proposal service unavailable
```

失败不得修改 simulation ledger。失败也不得生成部分 execution。

## Contract Test 要求

后续代码测试至少覆盖：

- bridge 不在 tick 内自动触发。
- bridge 只读取已提交 run evidence。
- proposal draft 包含 run/tick/event/metric evidence。
- 无 target write permission 时拒绝。
- duplicate evidenceHash 返回稳定结果或 conflict。
- bridge failure 不修改 run ledger。
- dry-run/execution 不由 bridge 直接完成。

## 文件拆分建议

未来代码位置：

```text
apps/api/src/platform/simulation/simulation_proposal_bridge.ts
apps/api/src/platform/simulation/simulation_proposal_evidence.ts
apps/api/src/platform/simulation/simulation_proposal_policy.ts
```

测试位置：

```text
apps/api/src/platform/simulation/simulation_proposal_bridge.test.ts
apps/api/src/platform/simulation/simulation_proposal_evidence.test.ts
```

route 可后置：

```text
apps/api/src/routes/simulation_proposals.ts
```

## 不做清单

当前不要做：

- tick 内真实写入。
- runner 内创建 proposal。
- bridge 直接 execution。
- proposal draft 缺少 simulation evidence。
- 用 simulation state 覆盖真实对象。
- 自动把最佳 run 推送到生产系统。

## 结论

Proposal bridge 是仿真沙盘和真实世界之间的治理出口。它让 simulation 的价值可以落到真实操作建议上，但仍保留审批、dry-run、execution 和审计链路。
