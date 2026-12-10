import { lazy, Suspense, useState, type ComponentProps } from "react";
import type { PipelineProposalsPanel } from "../panels/PipelineProposalsPanel";
import type { PipelineHistoryPanel } from "../panels/PipelineHistoryPanel";
import type { PipelineOutputsPanel } from "../panels/PipelineOutputsPanel";
import type { PipelineBuilderGraphContentProps } from "./PipelineBuilderGraphContent";
import { PipelineBuilderLayout } from "./PipelineBuilderLayout";
import type { PipelineBuilderOverlays } from "./PipelineBuilderOverlays";
import { PipelineNotificationLayer } from "./PipelineNotificationLayer";
import { PipelineProjectBar } from "./PipelineProjectBar";

const LazyPipelineProposalsPanel = lazy(() =>
  import("../panels/PipelineProposalsPanel").then((module) => ({ default: module.PipelineProposalsPanel }))
);
const LazyPipelineHistoryPanel = lazy(() =>
  import("../panels/PipelineHistoryPanel").then((module) => ({ default: module.PipelineHistoryPanel }))
);
const LazyPipelineOutputsPanel = lazy(() =>
  import("../panels/PipelineOutputsPanel").then((module) => ({ default: module.PipelineOutputsPanel }))
);
const LazyPipelineBuilderGraphContent = lazy(() =>
  import("./PipelineBuilderGraphContent").then((module) => ({ default: module.PipelineBuilderGraphContent }))
);
const LazyPipelineBuilderOverlays = lazy(() =>
  import("./PipelineBuilderOverlays").then((module) => ({ default: module.PipelineBuilderOverlays }))
);

export type PipelineProjectBarProps = Omit<ComponentProps<typeof PipelineProjectBar>, "buildSettingsOpen" | "onBuildSettingsOpenChange">;
export type PipelineOutputsPanelProps = ComponentProps<typeof PipelineOutputsPanel>;
export type PipelineProposalsPanelProps = ComponentProps<typeof PipelineProposalsPanel>;
export type PipelineHistoryPanelProps = ComponentProps<typeof PipelineHistoryPanel>;
export type PipelineBuilderLayoutProps = ComponentProps<typeof PipelineBuilderLayout>;
export type PipelineBuilderOverlaysProps = ComponentProps<typeof PipelineBuilderOverlays> & {
  notificationProps: ComponentProps<typeof PipelineNotificationLayer>;
};

export type PipelineBuilderAppViewProps = {
  proposalsPanelProps: PipelineProposalsPanelProps;
  graphContentProps: PipelineBuilderGraphContentProps;
  historyPanelProps: PipelineHistoryPanelProps;
  layoutState: Omit<PipelineBuilderLayoutProps, "activeContent" | "outputsPanel">;
  outputsPanelProps: PipelineOutputsPanelProps;
  overlaysProps: PipelineBuilderOverlaysProps;
  projectBarProps: PipelineProjectBarProps;
};

export function PipelineBuilderAppView({
  graphContentProps,
  historyPanelProps,
  layoutState,
  outputsPanelProps,
  overlaysProps,
  proposalsPanelProps,
  projectBarProps
}: PipelineBuilderAppViewProps) {
  const [buildSettingsOpen, setBuildSettingsOpen] = useState(false);
  const { notificationProps, ...interactionOverlaysProps } = overlaysProps;
  const interactionOverlaysActive = Boolean(
    interactionOverlaysProps.contextMenuProps
    || interactionOverlaysProps.dataPickerProps
    || interactionOverlaysProps.renameDialogProps
    || interactionOverlaysProps.uploadDialogProps
  );
  const graphRegionContent = layoutState.tab === "graph"
    ? (
        <Suspense fallback={<div className="loading-state" role="status">{projectBarProps.i18n.t("common.loading")}</div>}>
          <LazyPipelineBuilderGraphContent {...graphContentProps} />
        </Suspense>
      )
    : layoutState.tab === "history"
      ? (
          <Suspense fallback={null}>
            <LazyPipelineHistoryPanel {...historyPanelProps} />
          </Suspense>
        )
      : (
          <Suspense fallback={null}>
            <LazyPipelineProposalsPanel {...proposalsPanelProps} />
          </Suspense>
        );
  const outputsPanel = layoutState.pipelineStarted ? (
    <Suspense fallback={null}>
      <LazyPipelineOutputsPanel
        {...outputsPanelProps}
        onConfigureBuildSettings={layoutState.workspaceReadOnly ? undefined : () => setBuildSettingsOpen(true)}
      />
    </Suspense>
  ) : null;

  return (
    <div className={`pipeline-app${layoutState.hasNotice ? " has-notice" : ""}`}>
      <PipelineProjectBar
        {...projectBarProps}
        buildSettingsOpen={buildSettingsOpen}
        onBuildSettingsOpenChange={setBuildSettingsOpen}
      />

      <PipelineBuilderLayout
        {...layoutState}
        activeContent={graphRegionContent}
        outputsPanel={outputsPanel}
      />

      {interactionOverlaysActive ? (
        <Suspense fallback={null}>
          <LazyPipelineBuilderOverlays {...interactionOverlaysProps} />
        </Suspense>
      ) : null}
      <PipelineNotificationLayer {...notificationProps} />
    </div>
  );
}
