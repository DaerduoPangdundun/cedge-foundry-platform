import { AnchorButton, Button, Callout, Dialog, DialogBody } from "@blueprintjs/core";
import { useState } from "react";
import { useWorkspaceEdition } from "../../shared/WorkspaceEdition";
import { useI18n } from "../../i18n/context";
import { platformMcpEndpoint } from "../../shared/platform-mcp";
import { PlatformMcpTools } from "../developer-console/application/PlatformMcpTools";
import "./OverviewMcp.css";

export function OverviewMcp({ projectId, projectName, identityScope, onSelectProject }: {
  projectId?: string; projectName?: string; identityScope: string; onSelectProject: () => void;
}) {
  const i18n = useI18n();
  const { mcpConnectionHelpHref } = useWorkspaceEdition();
  const [open, setOpen] = useState(() => new URLSearchParams(window.location.search).get("mcp") === "1");
  return <>
    <Button minimal className="overview-shortcut" icon="data-connection" onClick={() => setOpen(true)}>CEDGE MCP</Button>
    <Dialog className="overview-mcp-dialog" isOpen={open} onClose={() => setOpen(false)} title="CEDGE MCP">
      <DialogBody>
        <p>{i18n.t("developerConsole.mcp.workspaceDescription")}</p>
        {mcpConnectionHelpHref ? (
          <AnchorButton minimal icon="share" href={mcpConnectionHelpHref} target="_blank" rel="noopener noreferrer">
            {i18n.t("developerConsole.mcp.connectionHelp")}
          </AnchorButton>
        ) : null}
        {projectId ? <>
          <h3>{projectName ?? projectId}</h3>
          <p>{i18n.t("developerConsole.mcp.endpoint")}</p>
          <code className="overview-mcp-endpoint">{platformMcpEndpoint(window.location.origin, projectId)}</code>
          <Callout icon="lock" intent="primary">{i18n.t("developerConsole.mcp.authDescription")}</Callout>
          <PlatformMcpTools projectId={projectId} identityScope={identityScope} />
        </> : <Callout icon="folder-open">
          <p>{i18n.t("home.projectRequiredDescription")}</p>
          <Button onClick={() => { setOpen(false); onSelectProject(); }}>{i18n.t("sqlStudio.selectProject")}</Button>
        </Callout>}
      </DialogBody>
    </Dialog>
  </>;
}
