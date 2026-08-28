# Foundry Platform Documentation

Last reviewed: 2026-08-22

This directory is the documentation home for the Foundry Platform repository.
The project is in an active refactor window, so the docs are split into:

- current-state documents that should be trusted for today;
- architecture standards that describe the target shape;
- deep-dive and historical notes that may contain older implementation details.

For current engineering decisions, start with the first section below.

## Current State

- [2026-08-22 Large-Scale Audit Status](project/2026-08-22-platform-audit-status.md)
  Four-round module-by-module audit: verified strengths, open findings by
  severity, fixes landed during the audit window, and the recommended
  priority order. Current for findings and risk tracking.
- [2026-07-23 Current Project Status](project/2026-07-23-current-project-status.md)
  Canonical worktree snapshot, measured scale, verified gates, known failing
  tests, engineering risks, and the recommended next cycle. Superseded for
  audit findings by the 2026-08-22 audit status.
- [Foundry Platform Architecture Standard](foundry-platform-architecture.md)
  Current source-neutral boundary, repository ownership, reviewed plugin
  activation, and the 2026-07-23 repository checkpoint.
- [20260710 Architecture Update Log](architecture/20260710-architecture-update.md)
  Current architecture cleanup and verification log, including removal of fixed-window Data Connection compatibility contracts.
- [2026-06-19 Progress Archive](project/2026-06-19-daily-current-progress.md)
  Historical baseline and implementation log; not current status.
- [Architecture Health Report](architecture/2026-06-19-daily-health-report.md)
  Baseline architecture verdict from the 2026-06-19 repository review.
- [20260703 Architecture Update Log](architecture/20260703-architecture-update.md)
  Cursor-paged persistence cleanup notes for platform registries, resolvers, and architecture guards.

## Architecture Standards

- [Foundry Platform Architecture Standard](foundry-platform-architecture.md)
  Source-neutral kernel, ontology-first product model, module ownership,
  network-only Agent proxy, plugin boundaries, runtime composition, route
  registry, and persistence standards.
- [Platform PostgreSQL Store Progress](platform-storage/2026-06-21-daily-postgresql-store-progress.md)
  PostgreSQL persistence split, destructive schema baseline modules, operations review SQL, runtime storage, dynamic-node projections, and verification commands.
- [Platform Storage Scale Optimization](platform-storage/2026-06-21-daily-scale-optimization.md)
  Large-scale storage target: control/data-plane split, dataset-style transactions, blob/media boundaries, object-index scale, and materialization workstreams.
- [Time-Series And Simulation Layer Integration Plan](simulation/time-series-simulation-layer-integration-plan/README.md)
  Boundary, data model, API shape, phased rollout, and scale path for `core.simulation` without mixing simulation state into ontology or real object ledgers.
- [Simulation Foundation Technical Design](simulation/simulation-foundation-technical-design.md)
  Concrete service, store, adapter, performance, and rollout boundary for the detached `core.simulation` foundation.
- [Large-Scale Simulation Architecture](simulation/large-scale-architecture/README.md)
  Design-first architecture map for scaling `core.simulation` across storage, runners, metrics, spatial adapters, proposal bridges, and file-size guardrails.
- [6-29 Sim Migration Progress](simulation/2026-06-29-sim-migration-progress/README.md)
  Current implementation progress for backend-summary-driven town sim scheduling, runtime migration, resident/policy summaries, and verification.
- [20260630 Sim API Progress](simulation/20260630-sim-api-progress/README.md)
  API-owned town simulation loop progress, shared contract status, backend read-model services, verification, and next integration steps.
- [Object Set Snapshot Materializer](simulation/object-set-snapshot-materializer/README.md)
  Design gate for letting simulation runs read saved ObjectSets through a narrow adapter without coupling simulation service code to the real object ledger.

## Backend And Domain Architecture

- [Data Connection Heavy Connectors](backend/data-connection-heavy-connectors.md)
  Boundary between the Data Connection control plane and heavy connector runtimes.
- [Data Connection Design](backend/数据连接设计.md)
  Older Chinese design note for Data Connection v1. Treat it as a historical/domain reference until its encoding and status are refreshed.
- [Agent Architecture Audit](backend/agent/2026-06-15-daily-architecture-audit.md)
  Deep audit of Agent Studio, orchestration, harness, dynamic nodes, runtime budgets, and hardening work.
- [Agent Harness Progress](backend/agent/2026-06-17-daily-harness-progress.md)
  Detailed progress record for harness suites, checkpoints, continuation, progress events, and diagnostics.
- [Agent Design Spec](backend/智能体设计规范.md)
  Backend design notes for agent manifests and agent behavior.
- [Ontology And Object Kernel Review](backend/本体与对象内核审查.md)
  Object provider, object set, ontology registry, and security-kernel review.
- [Model Resource Object Architecture](backend/模型资源对象架构.md)
  How LLMs, embedding models, endpoints, and vector indexes participate in the ontology.
- [Model Studio Architecture](backend/模型工作室架构.md)
  Model Studio runtime, training-job, and recovery boundaries.
- [MCP External Access](backend/MCP外部访问.md)
  MCP endpoint, authentication, and project-scope authorization boundaries.
- [AIP Logic Execution Replica](backend/AIP逻辑执行副本.md)
  AIP Logic execution model and parity notes.

## Frontend Architecture

- [Foundry Responsive Design](frontend/foundry-responsive-design.md)
- [Foundry Style Architecture](frontend/foundry-style-architecture.md)
- [Agent Studio](frontend/智能体工作室.md)
- [Application Builder](frontend/应用搭建.md)
- [AIP Logic](frontend/逻辑编排.md)
- [Pipeline Builder](frontend/数据流水线.md)
- [Workflow Lineage](frontend/数据血缘.md)
- [Ontology Manager](frontend/本体管理.md)
- [Action Registry](frontend/动作注册表.md)
- [Auth And Identity](frontend/权限与身份.md)

## Product Notes

- [Platform Business Capability Manifest](product/平台业务能力清单.md)
  Product capability model. Current strict validation passes; keep future Data Connection, Ontology, and ActionType references aligned.
- [Application Builder Product Design](product/应用搭建产品设计.md)
- [Manufacturing Module Gap Analysis](product/制造业模块差异分析.md)
- [Manufacturing Data Connection Seed](product/制造业数据连接种子.md)

## Connector Docs

- [Windchill Connector README](connectors/windchill/README.md)
- [Windchill Connector Current Progress](connectors/windchill/2026-06-15-daily-current-progress.md)
- [Windchill Connector Changelog](connectors/windchill/2026-06-15-daily-changelog.md)
- [Codebeamer Connector README](connectors/codebeamer/README.md)
- [Codebeamer Connector Current Progress](connectors/codebeamer/2026-06-14-daily-current-progress.md)
- [Codebeamer Connector Changelog](connectors/codebeamer/2026-06-14-daily-changelog.md)
- [MATLAB Connector README](connectors/matlab/README.md)
- [MATLAB Connector Current Progress](connectors/matlab/2026-06-23-daily-current-progress.md)
- [MATLAB Connector Changelog](connectors/matlab/2026-06-23-daily-changelog.md)

These connector documents contain useful implementation history. Check [Architecture Health Report](architecture/2026-06-19-daily-health-report.md) before treating any connector boundary claim as current, because connector work still has active runtime and deployment backlog.

## Operations

- [Docker And Local Development Runtime](docker.md)
  Full Docker deployment, host frontend/API development, storage ownership,
  safe mode switching, and runtime checks.
- [External Identity And Billing Setup](external-services-setup.md)
  Google OIDC and Stripe configuration for local, Docker, and cloud modes.
- [Operational Docker Deployment Guide](operational/Docker部署指南.md)
- [Platform SDK Guide](operational/平台SDK指南.md)
- [Logic Test Isolation Guide](operational/逻辑测试隔离指南.md)
- [Model Studio Task Recovery](operational/模型工作室任务恢复.md)

## Generated Or Evidence Reports

- [Long-Turn Memory Frame Coverage](long-turn-memory/2026-06-14-daily-frame-coverage-audit.md)
- [Long-Turn Memory Contour Coverage](long-turn-memory/2026-06-15-daily-contour-coverage-audit.md)
- [Long-Turn Memory Data Connection Coverage](long-turn-memory/2026-06-15-daily-data-connection-coverage-audit.md)
- [Windchill Demo Runbook](windchill_demo/demo_runbook.md)
- [Windchill Demo README](windchill_demo/README.md)

## Market And Use-Case Research

- [Singapore Ontology-AI Market Discussion](Singapore/README.md)
  Current exploration of a Singapore market entry focused exclusively on maritime port-call readiness; finance is retained as paused research material rather than an active product track.

## Documentation Rules

- Keep generated demo payloads, synthetic datasets, rendered media, and run
  artifacts under `docs/demos/<demo>/`; feature documentation directories are
  reserved for current contracts, architecture, and operator guidance.
- Archive dated implementation progress under `docs/archive/<domain>/` once it
  no longer describes the current implementation. Do not add new progress logs
  to a current architecture tree.
- Keep the checkpoint at the top of `foundry-platform-architecture.md` aligned
  with live verification. Historical progress and health reports remain dated
  evidence and must not be rewritten as current status.
- Do not mark `npm run check`, `npm run architecture:check`, or `business-capabilities:check` as green unless they were run in the current worktree.
- When a feature is midway through a refactor, say so explicitly and separate the target architecture from current implementation health.
- Prefer source-neutral platform wording. Windchill, Codebeamer, Dassault, CATIA, and similar systems are source/plugin examples, not the center of the platform.
