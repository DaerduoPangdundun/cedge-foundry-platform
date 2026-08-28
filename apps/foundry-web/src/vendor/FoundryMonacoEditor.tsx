import Editor, { type EditorProps } from "@monaco-editor/react";
import { useEffect, useState } from "react";
import { configureMonacoLocalRuntime } from "./monaco-local-runtime";

export function FoundryMonacoEditor(props: EditorProps) {
  const [state, setState] = useState<"loading" | "ready" | Error>("loading");

  useEffect(() => {
    let active = true;
    void configureMonacoLocalRuntime().then(
      () => {
        if (active) setState("ready");
      },
      (error: unknown) => {
        if (active) setState(error instanceof Error ? error : new Error(String(error)));
      }
    );
    return () => {
      active = false;
    };
  }, []);

  if (state instanceof Error) throw state;
  if (state !== "ready") {
    return (
      <div className={props.className} style={{ height: props.height ?? "100%" }}>
        {props.loading ?? null}
      </div>
    );
  }
  return <Editor {...props} />;
}
