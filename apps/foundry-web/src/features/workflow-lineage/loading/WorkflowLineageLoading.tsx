import "./WorkflowLineageLoading.css";

export function WorkflowLineageLoading({ label, workspace = false }: { label: string; workspace?: boolean }) {
  return <div className={`workflow-lineage-loading${workspace ? " workflow-lineage-loading-workspace" : ""}`} role="status" aria-busy="true" aria-label={label}>
    <div className="workflow-lineage-loading-toolbar" aria-hidden="true"><span /><span /><span /></div>
    <div className="workflow-lineage-loading-graph" aria-hidden="true">
      <span /><span /><span /><i />
    </div>
    <span className="workflow-lineage-loading-label">{label}</span>
  </div>;
}
