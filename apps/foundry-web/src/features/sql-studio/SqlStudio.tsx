import type { ComponentProps } from "react";
import { SqlStudioPublishedFunctionSource } from "./components/SqlStudioPublishedFunctionSource";
import { SqlStudioController } from "./controller/SqlStudioController";
import { sqlStudioPublishedFunctionRouteTarget } from "./model/sqlStudioRoute";

export function SqlStudio(props: ComponentProps<typeof SqlStudioController>) {
  const publishedSource = typeof window === "undefined" ? undefined : sqlStudioPublishedFunctionRouteTarget(window.location.href);
  if (publishedSource !== undefined) {
    return <SqlStudioPublishedFunctionSource key={JSON.stringify(publishedSource)} route={publishedSource}
      projectId={props.projectContext?.id} theme={props.theme} />;
  }
  return <SqlStudioController {...props} />;
}
