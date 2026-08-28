# Vertex scenarios

Scenario is owned by Vertex and the Simulation runtime, not by a standalone application section. This matches Palantir's current model: a Scenario is an isolated fork of Ontology changes, while Vertex provides the simulation and case-study workspace for configuring, running, comparing, and evaluating those changes.

Official references:

- <https://www.palantir.com/docs/foundry/workshop/scenarios-overview>
- <https://www.palantir.com/docs/foundry/workshop/scenarios-concepts>
- <https://www.palantir.com/docs/foundry/vertex/scenarios-getting-started>

The `VertexScenarioPanel` and `useVertexScenarioRuntime` own the product experience. Simulation APIs own scenarios, runs, ticks, metrics, comparisons, and proposal-only external writes. AI workflow definitions formerly shown in the standalone Scenarios section belong to Agent Studio's workflow catalog and are not Vertex scenarios.
