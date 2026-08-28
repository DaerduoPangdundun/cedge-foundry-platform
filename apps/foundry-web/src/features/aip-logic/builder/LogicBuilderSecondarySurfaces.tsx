import { lazy, Suspense, type ComponentProps } from "react";

const LazyLogicBuilderPublishSuccessDialog = lazy(() =>
  import("./LogicBuilderPublishSuccess").then((module) => ({ default: module.LogicBuilderPublishSuccessDialog }))
);
const LazyLogicUsagePanel = lazy(() =>
  import("./usage/LogicUsagePanel").then((module) => ({ default: module.LogicUsagePanel }))
);
const LazyLogicVersionHistoryPanel = lazy(() =>
  import("./versions/LogicVersionHistoryPanel").then((module) => ({ default: module.LogicVersionHistoryPanel }))
);

export function LogicBuilderPublishSuccessSurface(
  props: ComponentProps<typeof LazyLogicBuilderPublishSuccessDialog>
) {
  return (
    <Suspense fallback={<span aria-busy="true" className="logic-publish-success-loading" role="status" />}>
      <LazyLogicBuilderPublishSuccessDialog {...props} />
    </Suspense>
  );
}

export function LogicBuilderUsageSurface(props: ComponentProps<typeof LazyLogicUsagePanel>) {
  return (
    <Suspense fallback={<div aria-busy="true" className="logic-builder-panel-loading" role="status" />}>
      <LazyLogicUsagePanel {...props} />
    </Suspense>
  );
}

export function LogicBuilderVersionHistorySurface(
  props: ComponentProps<typeof LazyLogicVersionHistoryPanel>
) {
  return (
    <Suspense fallback={<div aria-busy="true" className="logic-builder-panel-loading" role="status" />}>
      <LazyLogicVersionHistoryPanel {...props} />
    </Suspense>
  );
}
