import {
  Button,
  Dialog,
  DialogBody,
  DialogFooter,
  FormGroup,
  InputGroup,
  TextArea
} from "@blueprintjs/core";
import { useEffect, useId, useState } from "react";
import type { I18nApi } from "../../../i18n";

export function PipelineCreateBranchDialog({
  i18n,
  isOpen,
  onClose,
  onCreate
}: {
  i18n: I18nApi;
  isOpen: boolean;
  onClose: () => void;
  onCreate: (name: string, globalBranchName?: string) => Promise<boolean>;
}) {
  const [name, setName] = useState("");
  const [globalBranchName, setGlobalBranchName] = useState("");
  const [globalBranchNameCustomized, setGlobalBranchNameCustomized] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const formId = useId();

  useEffect(() => {
    if (!isOpen) return;
    setName("");
    setGlobalBranchName("");
    setGlobalBranchNameCustomized(false);
  }, [isOpen]);

  const submit = async () => {
    if (submitting || !name.trim()) return;
    setSubmitting(true);
    const created = await onCreate(name.trim(), globalBranchName.trim() || name.trim());
    setSubmitting(false);
    if (created) onClose();
  };

  return (
    <Dialog isOpen={isOpen} onClose={onClose} title={i18n.t("pipeline.branch.createTitle")}>
      <DialogBody>
        <p>{i18n.t("pipeline.branch.createDescription")}</p>
        <FormGroup label={i18n.t("pipeline.branch.name")} labelFor={`${formId}-branch`}>
          <InputGroup
            autoFocus
            disabled={submitting}
            id={`${formId}-branch`}
            leftIcon="git-branch"
            onChange={(event) => {
              const nextName = event.currentTarget.value;
              setName(nextName);
              if (!globalBranchNameCustomized) setGlobalBranchName(nextName);
            }}
            onKeyDown={(event) => {
              if (event.key === "Enter") void submit();
            }}
            placeholder={i18n.t("pipeline.branch.namePlaceholder")}
            value={name}
          />
        </FormGroup>
        <FormGroup
          helperText={i18n.t("pipeline.branch.globalBranchDescription")}
          label={i18n.t("pipeline.branch.globalBranchName")}
          labelFor={`${formId}-global-branch`}
        >
          <InputGroup
            disabled={submitting}
            id={`${formId}-global-branch`}
            leftIcon="globe-network"
            onChange={(event) => {
              setGlobalBranchName(event.currentTarget.value);
              setGlobalBranchNameCustomized(true);
            }}
            placeholder={i18n.t("pipeline.branch.globalBranchPlaceholder")}
            value={globalBranchName}
          />
        </FormGroup>
      </DialogBody>
      <DialogFooter
        actions={(
          <>
            <Button disabled={submitting} onClick={onClose}>{i18n.t("common.cancel")}</Button>
            <Button
              disabled={!name.trim()}
              intent="primary"
              loading={submitting}
              onClick={() => void submit()}
            >
              {i18n.t("pipeline.branch.create")}
            </Button>
          </>
        )}
      />
    </Dialog>
  );
}

export function PipelineCreateProposalDialog({
  branchName,
  i18n,
  initialDescription,
  isOpen,
  onClose,
  onCreate
}: {
  branchName: string;
  i18n: I18nApi;
  initialDescription: string;
  isOpen: boolean;
  onClose: () => void;
  onCreate: (title: string, description: string) => Promise<boolean>;
}) {
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const formId = useId();

  useEffect(() => {
    if (!isOpen) return;
    setTitle("");
    setDescription(initialDescription);
  }, [initialDescription, isOpen]);

  const submit = async () => {
    if (submitting || !title.trim()) return;
    setSubmitting(true);
    const created = await onCreate(title.trim(), description.trim());
    setSubmitting(false);
    if (created) onClose();
  };

  return (
    <Dialog isOpen={isOpen} onClose={onClose} title={i18n.t("pipeline.proposal.createTitle")}>
      <DialogBody>
        <p>{i18n.t("pipeline.proposal.createDescription", { branch: branchName })}</p>
        <FormGroup label={i18n.t("pipeline.proposal.title")} labelFor={`${formId}-title`}>
          <InputGroup
            autoFocus
            disabled={submitting}
            id={`${formId}-title`}
            onChange={(event) => setTitle(event.currentTarget.value)}
            value={title}
          />
        </FormGroup>
        <FormGroup label={i18n.t("pipeline.proposal.description")} labelFor={`${formId}-description`}>
          <TextArea
            disabled={submitting}
            fill
            id={`${formId}-description`}
            onChange={(event) => setDescription(event.currentTarget.value)}
            rows={5}
            value={description}
          />
        </FormGroup>
      </DialogBody>
      <DialogFooter
        actions={(
          <>
            <Button disabled={submitting} onClick={onClose}>{i18n.t("common.cancel")}</Button>
            <Button
              disabled={!title.trim()}
              intent="primary"
              loading={submitting}
              onClick={() => void submit()}
            >
              {i18n.t("pipeline.proposal.create")}
            </Button>
          </>
        )}
      />
    </Dialog>
  );
}
