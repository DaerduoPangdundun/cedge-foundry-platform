import { projectDisplayName } from "../../../shared/project-records";
import { Button, Callout, Icon } from "@blueprintjs/core";
import { useMemo, useRef, type ReactNode } from "react";
import { useProductContextActions, useProductContextCrumb, useProductContextMenu } from "../../../components/layout/ProductContextActions";
import type { I18nApi } from "../../../i18n";
import type { FileExplorerRecord } from "../../../shared/types";

export type CodeDeveloperHomeDashboardProps = {
  codeSources: ReactNode;
  i18n: I18nApi;
  loading: boolean;
  notice: string | null;
  projectContext: FileExplorerRecord | null;
  onCreateFlowOpen: () => void;
};

export function CodeDeveloperHomeDashboard({ codeSources, i18n, loading, notice, projectContext, onCreateFlowOpen }: CodeDeveloperHomeDashboardProps) {
  const handlersRef = useRef({ onCreateFlowOpen });
  handlersRef.current = { onCreateFlowOpen };
  const currentProjectDisplayName = projectDisplayName(projectContext, i18n.t("code.home.noProjectSelected"));
  const contextActions = useMemo(() => (
    <Button disabled={loading || projectContext?.role === "viewer"} intent="primary" icon="plus" loading={loading} onClick={() => handlersRef.current.onCreateFlowOpen()}>
      {i18n.t("code.home.newRepository")}
    </Button>
  ), [i18n, loading, projectContext?.role]);
  useProductContextCrumb(null);
  useProductContextMenu(false);
  useProductContextActions(contextActions);

  return <div className="code-developer-home">
    <section className="code-home-hero code-home-hero--compact" aria-labelledby="code-home-title">
      <div className="code-home-hero__inner"><div className="code-home-hero__copy">
        <h1 id="code-home-title">{i18n.t("code.title")}</h1>
        <p>{i18n.t("code.subtitle")}</p>
        <span className="code-home-project-context"><Icon icon="folder-close" size={13} />{currentProjectDisplayName}</span>
      </div></div>
    </section>
    <main className="code-developer-home__main code-developer-home__main--repositories">
      {notice ? <Callout className="code-home-notice" intent="primary" icon="info-sign">{notice}</Callout> : null}
      {codeSources}
    </main>
  </div>;
}
