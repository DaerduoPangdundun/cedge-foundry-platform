import { lazy } from "react";

export const LazyCodeRepositoryWorkspaceView = lazy(async () => {
  const module = await import("./CodeRepositoryWorkspaceView");
  return { default: module.CodeRepositoryWorkspaceView };
});
