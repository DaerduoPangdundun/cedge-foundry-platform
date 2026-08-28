import type { CodeRepositoriesProps } from "./controllers/core/useCodeRepositoriesController";
import { useCodeRepositoriesController } from "./controllers/core/useCodeRepositoriesController";
import { CodeRepositoriesView } from "./app/CodeRepositoriesView";
import "../../styles/code.css";

export function CodeRepositories(props: CodeRepositoriesProps) {
  const controller = useCodeRepositoriesController(props);
  return <CodeRepositoriesView controller={controller} />;
}
