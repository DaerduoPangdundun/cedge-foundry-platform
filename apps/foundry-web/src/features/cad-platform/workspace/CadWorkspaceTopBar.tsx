import { Button } from "@blueprintjs/core";
import { useMemo, useRef } from "react";
import {
  useProductContextActions,
  useProductContextAvailable,
  useProductContextCrumb,
  useProductContextMenu
} from "../../../components/layout/ProductContextActions";
import type { CadWorkspaceCopy } from "../i18n/cadWorkspaceCopy";

export function CadWorkspaceTopBar({ projectName, copy, ready, showTree, showProperties, onToggleTree, onToggleProperties }: {
  projectName: string;
  copy: CadWorkspaceCopy;
  ready: boolean | null;
  showTree: boolean;
  showProperties: boolean;
  onToggleTree: () => void;
  onToggleProperties: () => void;
}) {
  const inFoundry = useProductContextAvailable();
  const handlers = useRef({ onToggleTree, onToggleProperties });
  handlers.current = { onToggleTree, onToggleProperties };
  const identity = useMemo(() => <div className="cad-native-shell-identity">
    <span title={projectName}>{projectName}</span>
  </div>, [projectName]);
  const actions = useMemo(() => <div className="cad-native-title-actions cad-native-shell-actions">
    <span className={`cad-native-service-state${ready ? " is-ready" : ""}`} role="status">
      <i />{ready === null ? copy.loading : ready ? copy.ready : copy.unavailable}
    </span>
    <Button minimal small icon="panel-table" title={copy.showTree} aria-label={copy.showTree} aria-pressed={showTree}
      active={showTree} onClick={() => handlers.current.onToggleTree()} />
    <Button minimal small icon="properties" title={copy.showProperties} aria-label={copy.showProperties} aria-pressed={showProperties}
      active={showProperties} onClick={() => handlers.current.onToggleProperties()} />
  </div>, [copy, ready, showTree, showProperties]);
  useProductContextCrumb(identity);
  useProductContextMenu(null);
  useProductContextActions(actions);

  return inFoundry ? null : <div className="cad-native-titlebar">{identity}{actions}</div>;
}
