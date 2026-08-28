import { Button, InputGroup } from "@blueprintjs/core";
import type { FormEvent } from "react";
import type { I18nApi } from "../../../i18n";
import type { PipelineNodeRenameState } from "../core/pipelineTypes";

export function PipelineNodeRenameDialog({
  i18n,
  state,
  onCancel,
  onChange,
  onSubmit
}: {
  i18n: I18nApi;
  state: NonNullable<PipelineNodeRenameState>;
  onCancel: () => void;
  onChange: (value: string) => void;
  onSubmit: (event: FormEvent<HTMLFormElement>) => void;
}) {
  const name = state.value.trim();
  return (
    <div className="pipeline-node-rename-backdrop" role="presentation">
      <form
        aria-label={i18n.t("pipeline.context.rename")}
        aria-modal="true"
        className="pipeline-node-rename-dialog"
        onSubmit={onSubmit}
        role="dialog"
      >
        <header>
          <strong>{i18n.t("pipeline.context.rename")}</strong>
          <Button aria-label={i18n.t("common.close")} icon="cross" minimal onClick={onCancel} type="button" />
        </header>
        <div className="pipeline-node-rename-dialog__body">
          <p>{i18n.t("pipeline.context.renameWarning")}</p>
          <InputGroup
            autoFocus
            leftIcon="panel-table"
            value={state.value}
            onChange={(event) => onChange(event.currentTarget.value)}
          />
        </div>
        <footer>
          <Button onClick={onCancel} type="button">{i18n.t("common.cancel")}</Button>
          <Button disabled={!name || name === state.originalName} intent="primary" type="submit">
            {i18n.t("common.save")}
          </Button>
        </footer>
      </form>
    </div>
  );
}
