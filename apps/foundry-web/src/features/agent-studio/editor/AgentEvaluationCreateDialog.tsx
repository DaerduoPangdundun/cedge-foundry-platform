import { Button, Dialog, DialogBody, DialogFooter, FormGroup, InputGroup } from "@blueprintjs/core";
import { useEffect, useState } from "react";
import { useI18n } from "../../../i18n/context";

export function AgentEvaluationCreateDialog({
  isOpen,
  projectId,
  defaultTitle,
  creating,
  onClose,
  onCreate
}: {
  isOpen: boolean;
  projectId: string;
  defaultTitle: string;
  creating: boolean;
  onClose: () => void;
  onCreate: (title: string) => void;
}) {
  const i18n = useI18n();
  const [title, setTitle] = useState(defaultTitle);

  useEffect(() => {
    if (isOpen) setTitle(defaultTitle);
  }, [defaultTitle, isOpen]);

  return (
    <Dialog isOpen={isOpen} onClose={onClose} title={i18n.t("agentStudio.evaluation.createSuite")}>
      <DialogBody>
        <p>{i18n.t("agentStudio.evaluation.createSuiteHelp")}</p>
        <FormGroup label={i18n.t("agentStudio.evaluation.suiteName")} labelFor="agent-evaluation-suite-title">
          <InputGroup
            id="agent-evaluation-suite-title"
            autoFocus
            value={title}
            onChange={(event) => setTitle(event.currentTarget.value)}
          />
        </FormGroup>
        <FormGroup label={i18n.t("agentStudio.evaluation.project")}>
          <InputGroup value={projectId} readOnly />
        </FormGroup>
      </DialogBody>
      <DialogFooter actions={<>
        <Button onClick={onClose} disabled={creating}>{i18n.t("common.cancel")}</Button>
        <Button intent="primary" loading={creating} disabled={!title.trim()} onClick={() => onCreate(title.trim())}>
          {i18n.t("agentStudio.evaluation.create")}
        </Button>
      </>} />
    </Dialog>
  );
}
