import type { McpToolSurfaceResponse } from "#shared/mcp";
import { Button, Callout, Card, HTMLTable, Spinner, Tag } from "@blueprintjs/core";
import { useEffect, useState } from "react";
import { useI18n } from "../../../i18n/context";
import { loadPlatformMcpTools } from "../../../shared/platform-mcp";

import "./PlatformMcpTools.css";

type DiscoveryState = { scope: string; surface?: McpToolSurfaceResponse; error?: string; loading: boolean };

/** Never retain a previous project's catalog while loading or after access fails. */
export function PlatformMcpTools({ projectId, identityScope }: { projectId: string; identityScope: string }) {
  const i18n = useI18n();
  const scope = JSON.stringify([identityScope, projectId]);
  const [state, setState] = useState<DiscoveryState>({ scope, loading: true });
  const [refresh, setRefresh] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    setState({ scope, loading: true });
    loadPlatformMcpTools(projectId, controller.signal).then(surface => {
      if (!controller.signal.aborted) setState({ scope, surface, loading: false });
    }).catch(reason => {
      if (!controller.signal.aborted) setState({ scope, error: reason instanceof Error ? reason.message : String(reason), loading: false });
    });
    return () => controller.abort();
  }, [projectId, scope, refresh]);
  useEffect(() => {
    const revalidate = () => { setState({ scope, loading: true }); setRefresh(value => value + 1); };
    window.addEventListener("focus", revalidate);
    return () => window.removeEventListener("focus", revalidate);
  }, [scope]);
  const current: DiscoveryState = state.scope === scope ? state : { scope, loading: true };
  return <Card className="developer-console-mcp__tools" elevation={0}>
    <header><h2>{i18n.t("developerConsole.mcp.tools")}</h2>
      {current.surface ? <Tag minimal>{current.surface.tools.length}</Tag> : null}
      <Button minimal icon="refresh" aria-label={i18n.t("common.refresh")} disabled={current.loading}
        onClick={() => { setState({ scope, loading: true }); setRefresh(value => value + 1); }} />
    </header>
    {current.loading ? <div className="developer-console-detail__loading" role="status"><Spinner size={24} /><span>{i18n.t("developerConsole.mcp.loadingTools")}</span></div>
      : current.error ? <Callout icon="error" intent="danger" title={i18n.t("developerConsole.mcp.loadFailed")} role="alert">{current.error}</Callout>
      : current.surface ? <>
        <p>{i18n.t("developerConsole.mcp.catalogScope")}</p>
        <div className="platform-mcp-tools-scroll"><HTMLTable striped><thead><tr><th>{i18n.t("developerConsole.mcp.tool")}</th><th>{i18n.t("developerConsole.mcp.kind")}</th><th>{i18n.t("developerConsole.mcp.access")}</th></tr></thead><tbody>
          {current.surface.tools.map(tool => <tr key={tool.id}><td><strong>{tool.name}</strong><small>{tool.id}</small></td><td>{tool.kind}</td><td><Tag intent={tool.governance.permission === "write" ? "warning" : "none"}>{tool.governance.permission}</Tag></td></tr>)}
        </tbody></HTMLTable></div>
      </> : null}
  </Card>;
}
