# Simulation runtime boundaries

The simulation implementation has three layers, not three independent domain
models:

1. `apps/api/src/platform/simulation` owns simulation execution, persistence,
   worker coordination, governed proposals, and runtime APIs.
2. `apps/foundry-web/src/features/simulation` owns the product UI and typed API
   clients. It must not import backend implementation modules.
3. `apps/sim-sandbox-web` is an isolated development harness. It may exercise
   public contracts, but it must not become a second persistence or execution
   implementation and must not import either application source tree.

Shared wire and ontology contracts belong under `packages/shared`. Cross-layer
communication uses those contracts and HTTP/runtime boundaries. The repository
debt gate rejects direct source imports between these three layers.
