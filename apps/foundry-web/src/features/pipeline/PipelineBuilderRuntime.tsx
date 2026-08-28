import type {
  DataConnectionRegistryResponse,
  FileExplorerRecord,
  PlatformAuthSessionResponse,
  PlatformRuntimeResponse,
  SectionId,
  Selection
} from "../../shared/types";
import { PipelineBuilderAppView } from "./view/PipelineBuilderAppView";
import { usePipelineBuilderRuntimeController } from "./controllers/usePipelineBuilderRuntimeController";
import "../../styles/pipeline-builder.css";
import "../../styles/vendor/blueprint-deferred-forms.scss";

export function PipelineBuilderRuntime({
  authSession,
  dataConnection,
  projectContext,
  query,
  runtime,
  selection,
  onNavigate,
  onAssistQuestion,
  onOpenWorkflowLineage,
  onSelect
}: {
  authSession: PlatformAuthSessionResponse | null;
  dataConnection: DataConnectionRegistryResponse | null;
  projectContext: FileExplorerRecord | null;
  query: string;
  runtime: PlatformRuntimeResponse | null;
  selection: Selection;
  onNavigate: (section: SectionId) => void;
  onAssistQuestion: (question: string) => void;
  onOpenWorkflowLineage?: (objectTypeId: string) => void;
  onSelect: (selection: Selection) => void;
}) {
  const controller = usePipelineBuilderRuntimeController({
    authSession,
    dataConnection,
    projectContext,
    query,
    runtime,
    selection,
    onNavigate,
    onAssistQuestion,
    onOpenWorkflowLineage,
    onSelect
  });

  return <PipelineBuilderAppView {...controller.appViewProps} />;
}
