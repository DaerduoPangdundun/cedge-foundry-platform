import assert from "node:assert/strict";
import test from "node:test";
import { checkPipelinePreviewBoundary } from "./platform_feature_pipeline_checks.mjs";

const resourceTypeFile = "apps/foundry-web/src/shared/project-resource-types.ts";

test("project resource type facade accepts the lightweight resource identity entrypoint", () => {
  const errors = [];
  checkPipelinePreviewBoundary(resourceTypeFile, `
    export {
      CODE_REPOSITORY_RESOURCE_TYPE,
      DATA_PIPELINE_RESOURCE_TYPE,
      MODEL_RESOURCE_TYPE,
      MODEL_STUDIO_RESOURCE_TYPE,
      MODEL_TRAINING_JOB_RESOURCE_TYPE,
      RUNTIME_NOTEPAD_RESOURCE_TYPE
    } from "#shared/projects";
  `, errors);
  assert.deepEqual(errors, []);
});

test("project resource type facade rejects the shared root barrel", () => {
  const errors = [];
  checkPipelinePreviewBoundary(resourceTypeFile, `
    export {
      CODE_REPOSITORY_RESOURCE_TYPE,
      DATA_PIPELINE_RESOURCE_TYPE,
      MODEL_RESOURCE_TYPE,
      MODEL_STUDIO_RESOURCE_TYPE,
      MODEL_TRAINING_JOB_RESOURCE_TYPE,
      RUNTIME_NOTEPAD_RESOURCE_TYPE
    } from "#shared";
  `, errors);
  assert(errors.some((error) => error.includes("must not import the shared root barrel")));
  assert(errors.some((error) => error.includes("lightweight Projects resource identity entrypoint")));
});

test("project resource type facade rejects feature protocol entrypoints", () => {
  const errors = [];
  checkPipelinePreviewBoundary(resourceTypeFile, `
    export { CODE_REPOSITORY_RESOURCE_TYPE, RUNTIME_NOTEPAD_RESOURCE_TYPE } from "#shared/projects";
    export { DATA_PIPELINE_RESOURCE_TYPE } from "#shared/pipeline";
    export { MACHINERY_RESOURCE_TYPE } from "#shared/machinery";
    export { MODEL_RESOURCE_TYPE } from "#shared/models";
  `, errors);
  for (const entrypoint of ["#shared/pipeline", "#shared/machinery", "#shared/models"]) {
    assert(errors.some((error) => error.includes(`must not import feature protocol ${entrypoint}`)));
  }
});

test("Pipeline architecture checks execute against relocated controller and client files", () => {
  const controllerErrors = [];
  checkPipelinePreviewBoundary(
    "apps/foundry-web/src/features/pipeline/controllers/usePipelineResourceBindingController.ts",
    "export function placeholder() {}",
    controllerErrors
  );
  assert(controllerErrors.some((error) => error.includes("must own Pipeline project/resource binding retention")));

  const clientErrors = [];
  checkPipelinePreviewBoundary(
    "apps/foundry-web/src/features/pipeline/clients/pipelineGraphClient.ts",
    "export function placeholder() {}",
    clientErrors
  );
  assert(clientErrors.some((error) => error.includes("must own graph and preview API calls")));
});

test("Pipeline feature root rejects implementation files outside domain directories", () => {
  const errors = [];
  checkPipelinePreviewBoundary(
    "apps/foundry-web/src/features/pipeline/pipelineOrphanModel.ts",
    "export const orphan = true;",
    errors
  );
  assert(errors.some((error) => error.includes("root is reserved for public runtime entrypoints")));
});

test("Pipeline runtime composition controller has a bounded size", () => {
  const errors = [];
  checkPipelinePreviewBoundary(
    "apps/foundry-web/src/features/pipeline/controllers/usePipelineBuilderRuntimeController.tsx",
    Array.from({ length: 1_251 }, (_, index) => `export const line${index} = ${index};`).join("\n"),
    errors
  );
  assert(errors.some((error) => error.includes("must stay within 1250 lines")));
});

test("Pipeline deployment rejects per-output Ontology publication", () => {
  const errors = [];
  checkPipelinePreviewBoundary(
    "apps/api/src/pipeline/core/workspace.ts",
    `
      import { DATA_PIPELINE_RESOURCE_TYPE } from "#shared/pipeline";
      await preparePipelineObjectTypeOutputs(input);
      await publishPipelineLinkTypeOutputs(input);
    `,
    errors
  );
  assert(errors.some((error) => error.includes("one atomic Ontology change set")));
  assert(errors.some((error) => error.includes("must not restore per-output")));
});

test("Pipeline Ontology publication boundary rejects resource fanout", () => {
  const errors = [];
  checkPipelinePreviewBoundary(
    "apps/api/src/pipeline/outputs/ontology_output_publication.ts",
    `
      export async function preparePipelineOntologyOutputs() {
        return Promise.all(objectTypes.map(createDraft));
      }
      export async function publishPipelineOntologyOutputs() {
        return Promise.all(links.map(publishDraft));
      }
    `,
    errors
  );
  assert(errors.some((error) => error.includes("publication boundary is incomplete")));
  assert(errors.some((error) => error.includes("must not fan out per resource")));
});

test("Pipeline secondary panels remain interaction-gated lazy chunks", () => {
  const errors = [];
  checkPipelinePreviewBoundary(
    "apps/foundry-web/src/features/pipeline/view/PipelineBuilderAppView.tsx",
    `
      import { PipelineOutputsPanel } from "../panels/PipelineOutputsPanel";
      const selected = layoutState.tab === "history";
      const started = layoutState.pipelineStarted;
    `,
    errors
  );
  assert(errors.some((error) => error.includes("interaction-gated lazy chunks")));
  assert(errors.some((error) => error.includes("must not return to eager value imports")));
});
