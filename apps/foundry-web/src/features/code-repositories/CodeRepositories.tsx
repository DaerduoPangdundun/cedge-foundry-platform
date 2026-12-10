import { lazy, Suspense } from "react";
import type { CodeRepositoriesProps } from "./controllers/core/useCodeRepositoriesController";
import { useCodeRepositoriesController } from "./controllers/core/useCodeRepositoriesController";
import { CodeRepositoriesView } from "./app/CodeRepositoriesView";
import { Callout, Spinner } from "@blueprintjs/core";
import { useI18n } from "../../i18n/context";
import { codeRepositoryRouteTarget } from "../../shared/code-repository-route";
import { FreeApplicationEditor } from "../free-application/editor/FreeApplicationEditor";
import { codeFreeApplicationEditorBinding } from "./free-applications/codeFreeApplicationClient";
import "../../styles/code.css";

const CodeRepositoryPublishedSource = lazy(() => import("./workspace/CodeRepositoryPublishedSource")
  .then(module => ({ default: module.CodeRepositoryPublishedSource })));

export function CodeRepositories(props: CodeRepositoriesProps) {
  return <CodeRepositoryWorkspace {...props} />;
}

function CodeRepositoryWorkspace(props: CodeRepositoriesProps) {
  const i18n = useI18n();
  if (new URLSearchParams(window.location.search).get("freeApplicationResourceId")) {
    const binding = codeFreeApplicationEditorBinding(props.projectContext, window.location.search);
    return binding ? <FreeApplicationEditor key={`${binding.projectId}:${binding.resourceId}`} {...binding} theme={props.theme} />
      : <Callout intent="danger">{i18n.t("freeApplication.missingBinding")}</Callout>;
  }
  const source = codeRepositoryRouteTarget(window.location.href);
  if (source?.buildId) {
    return <Suspense fallback={<Spinner size={24} />}>
      <CodeRepositoryPublishedSource key={JSON.stringify(source)} route={source} projectContext={props.projectContext} theme={props.theme} />
    </Suspense>;
  }
  return <RepositoryControllerWorkspace {...props} />;
}

function RepositoryControllerWorkspace(props: CodeRepositoriesProps) {
  const controller = useCodeRepositoriesController(props);
  return <CodeRepositoriesView controller={controller} />;
}
