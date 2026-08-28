import { lazy, Suspense, type ComponentProps } from "react";
import type { JoinEditorProps } from "../join/JoinEditor";
import type { ModelBatchInferenceEditorProps } from "../model-inference/ModelBatchInferenceEditor";
import type { TransformEditorProps } from "../transform/TransformEditor";
import { PipelineCanvasSurface } from "./PipelineCanvasSurface";

const JoinEditor = lazy(() =>
  import("../join/JoinEditor").then((module) => ({ default: module.JoinEditor }))
);
const ModelBatchInferenceEditor = lazy(() =>
  import("../model-inference/ModelBatchInferenceEditor").then((module) => ({ default: module.ModelBatchInferenceEditor }))
);
const TransformEditor = lazy(() =>
  import("../transform/TransformEditor").then((module) => ({ default: module.TransformEditor }))
);

export type PipelineCanvasSurfaceProps = ComponentProps<typeof PipelineCanvasSurface>;

export type PipelineBuilderGraphContentProps = {
  batchInferenceEditorProps: ModelBatchInferenceEditorProps | null;
  canvasProps: PipelineCanvasSurfaceProps;
  joinEditorProps: JoinEditorProps | null;
  transformEditorProps: TransformEditorProps | null;
};

export function PipelineBuilderGraphContent({
  batchInferenceEditorProps,
  canvasProps,
  joinEditorProps,
  transformEditorProps
}: PipelineBuilderGraphContentProps) {
  if (batchInferenceEditorProps) {
    return (
      <Suspense fallback={<PipelineInteractionLoading label={batchInferenceEditorProps.i18n.t("common.loading")} />}>
        <ModelBatchInferenceEditor {...batchInferenceEditorProps} />
      </Suspense>
    );
  }

  if (transformEditorProps) {
    return (
      <Suspense fallback={<PipelineInteractionLoading label={transformEditorProps.i18n.t("common.loading")} />}>
        <TransformEditor
          key={`${transformEditorProps.node.id}:${transformEditorProps.initialTransformKind ?? "catalog"}`}
          {...transformEditorProps}
        />
      </Suspense>
    );
  }

  if (joinEditorProps) {
    return (
      <Suspense fallback={<PipelineInteractionLoading label={joinEditorProps.i18n.t("common.loading")} />}>
        <JoinEditor {...joinEditorProps} />
      </Suspense>
    );
  }

  return <PipelineCanvasSurface {...canvasProps} />;
}

function PipelineInteractionLoading({ label }: { label: string }) {
  return <div className="loading-state" role="status">{label}</div>;
}
