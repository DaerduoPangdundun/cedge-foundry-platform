import type {
  DataConnectionRegistryResponse,
  FileExplorerRecord,
  PlatformAuthSessionResponse,
  PlatformRuntimeResponse,
  SectionId,
  Selection
} from "../../shared/types";
import { PipelineBuilderRuntime } from "./PipelineBuilderRuntime";

export function PipelineBuilder({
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
  return (
    <PipelineBuilderRuntime
      authSession={authSession}
      dataConnection={dataConnection}
      projectContext={projectContext}
      query={query}
      runtime={runtime}
      selection={selection}
      onNavigate={onNavigate}
      onAssistQuestion={onAssistQuestion}
      onOpenWorkflowLineage={onOpenWorkflowLineage}
      onSelect={onSelect}
    />
  );
}
