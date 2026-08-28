import type { DeveloperApplicationRecord } from "#shared/developer-applications";
import type { McpToolSurfaceResponse } from "#shared/mcp";
import { Button, Callout, Card, HTMLTable, Spinner, Tag } from "@blueprintjs/core";
import { useEffect, useState } from "react";
import { useI18n } from "../../../i18n/context";
import { loadDeveloperApplicationMcpTools } from "../developerConsoleClient";
import { copyToClipboard } from "../DeveloperConsoleModel";

export function DeveloperApplicationMcp({ application }: { application: DeveloperApplicationRecord }) {
  const i18n = useI18n();
  const [surface, setSurface] = useState<McpToolSurfaceResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const rpcPath = `/api/mcp/rpc?projectId=${encodeURIComponent(application.projectId)}`;
  const serverUrl = typeof window === "undefined" ? rpcPath : `${window.location.origin}${rpcPath}`;
  const clientConfig = JSON.stringify({ mcpServers: { [application.slug]: { url: serverUrl, transport: "streamable-http" } } }, null, 2);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setError(null);
    loadDeveloperApplicationMcpTools(application, controller.signal)
      .then(setSurface)
      .catch((reason) => { if (!controller.signal.aborted) setError(reason instanceof Error ? reason.message : String(reason)); })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [application.applicationId, application.projectId]);

  return (
    <section className="developer-console-mcp">
      <header><div><h1>{i18n.t("developerConsole.mcp.title")}</h1><p>{i18n.t("developerConsole.mcp.description")}</p></div><Tag intent={surface?.ok ? "success" : "none"}>{surface?.ok ? i18n.t("developerConsole.mcp.available") : i18n.t("developerConsole.mcp.checking")}</Tag></header>
      {error ? <Callout icon="error" intent="danger" title={i18n.t("developerConsole.mcp.loadFailed")}>{error}</Callout> : null}
      <Card className="developer-console-mcp__endpoint" elevation={0}>
        <h2>{i18n.t("developerConsole.mcp.endpoint")}</h2>
        <div><code>{serverUrl}</code><Button icon="clipboard" minimal onClick={() => void copyToClipboard(serverUrl)} text={i18n.t("common.copy")} /></div>
        <Callout icon="lock" intent="primary">{i18n.t("developerConsole.mcp.authDescription")}</Callout>
      </Card>
      <Card className="developer-console-mcp__config" elevation={0}>
        <header><h2>{i18n.t("developerConsole.mcp.clientConfig")}</h2><Button icon="clipboard" minimal onClick={() => void copyToClipboard(clientConfig)} text={i18n.t("common.copy")} /></header>
        <pre><code>{clientConfig}</code></pre>
      </Card>
      {loading ? <div className="developer-console-detail__loading"><Spinner size={28} /><span>{i18n.t("developerConsole.mcp.loadingTools")}</span></div> : surface ? (
        <Card className="developer-console-mcp__tools" elevation={0}>
          <header><h2>{i18n.t("developerConsole.mcp.tools")}</h2><Tag minimal>{surface.summary.total}</Tag></header>
          <HTMLTable striped><thead><tr><th>{i18n.t("developerConsole.mcp.tool")}</th><th>{i18n.t("developerConsole.mcp.kind")}</th><th>{i18n.t("developerConsole.mcp.access")}</th></tr></thead><tbody>
            {surface.tools.map((tool) => <tr key={tool.id}><td><strong>{tool.name}</strong><small>{tool.id}</small></td><td>{tool.kind}</td><td><Tag intent={tool.governance.permission === "write" ? "warning" : "none"}>{tool.governance.permission}</Tag></td></tr>)}
          </tbody></HTMLTable>
        </Card>
      ) : null}
    </section>
  );
}
