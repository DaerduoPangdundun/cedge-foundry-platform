import type { ComponentProps } from "react";
import { SqlStudioController } from "./controller/SqlStudioController";

export function SqlStudio(props: ComponentProps<typeof SqlStudioController>) {
  return <SqlStudioController {...props} />;
}
