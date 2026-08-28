import type { FileExplorerRecord, OntologyRegistryResponse, Selection } from "../../../shared/types";
import { useVertexController } from "../controllers/useVertexController";
import { VertexHome } from "../home/VertexHome";
import { VertexWorkspace } from "./VertexWorkspace";
import "../styles/Vertex.css";
import "../../../styles/vendor/blueprint-deferred-forms.scss";

export function VertexAppView({
  ontology,
  projectContext,
  selection
}: {
  ontology: OntologyRegistryResponse | null;
  projectContext: FileExplorerRecord | null;
  selection: Selection;
}) {
  const controller = useVertexController({ ontology, projectContext, selection });
  if (controller.graph) return <VertexWorkspace controller={controller} ontology={ontology} />;
  return (
    <VertexHome
      projectName={projectContext?.name ?? ""}
      resources={controller.resources}
      loading={controller.loading}
      saving={controller.saving}
      canWrite={controller.canWrite}
      onCreate={controller.createGraph}
      onOpen={(resource) => void controller.openGraph(resource)}
    />
  );
}
