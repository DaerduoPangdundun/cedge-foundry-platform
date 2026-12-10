import { Button, Callout, FormGroup, InputGroup } from "@blueprintjs/core";
import "../../../styles/vendor/blueprint-deferred-forms.scss";
import { useEffect, useRef, useState } from "react";
import { useI18n } from "../../../i18n/context";
import {
  isValidOntologyFunctionApiName,
  sqlStudioOntologyFunctionApiName
} from "../model/sqlStudioOntologyFunction";

export function SqlStudioPublishFunctionDialog({
  defaultName,
  error,
  parameterNames,
  publishing,
  onClose,
  onPublish
}: {
  defaultName: string;
  error?: string | null;
  parameterNames: string[];
  publishing: boolean;
  onClose: () => void;
  onPublish: (name: string, apiName: string) => void;
}) {
  const i18n = useI18n();
  const [name, setName] = useState(defaultName);
  const [apiName, setApiName] = useState(() => sqlStudioOntologyFunctionApiName(defaultName));
  const inputRef = useRef<HTMLInputElement | null>(null);
  const apiNameValid = isValidOntologyFunctionApiName(apiName);

  useEffect(() => {
    inputRef.current?.focus();
    inputRef.current?.select();
  }, []);

  return (
    <div className="sql-studio-dialog-backdrop" onMouseDown={(event) => {
      if (event.target === event.currentTarget && !publishing) onClose();
    }}>
      <section aria-modal="true" className="sql-studio-save-dialog sql-studio-publish-function-dialog" role="dialog">
        <header>
          <strong>{i18n.t("sqlStudio.function.publishTitle")}</strong>
          <Button aria-label={i18n.t("common.close")} disabled={publishing} icon="cross" minimal onClick={onClose} />
        </header>
        <Callout icon="info-sign" intent="primary">
          {i18n.t("sqlStudio.function.readOnlyDescription")}
        </Callout>
        {error ? <Callout intent="danger" role="alert">{error}</Callout> : null}
        <FormGroup label={i18n.t("sqlStudio.function.name")} labelFor="sql-studio-function-name">
          <InputGroup
            id="sql-studio-function-name"
            inputRef={inputRef}
            value={name}
            onChange={(event) => {
              const nextName = event.currentTarget.value;
              setName(nextName);
              setApiName(sqlStudioOntologyFunctionApiName(nextName));
            }}
          />
        </FormGroup>
        <FormGroup
          helperText={apiName && !apiNameValid ? i18n.t("sqlStudio.function.apiNameInvalid") : undefined}
          intent={apiName && !apiNameValid ? "danger" : "none"}
          label={i18n.t("sqlStudio.function.apiName")}
          labelFor="sql-studio-function-api-name"
        >
          <InputGroup
            id="sql-studio-function-api-name"
            intent={apiName && !apiNameValid ? "danger" : undefined}
            value={apiName}
            onChange={(event) => setApiName(event.currentTarget.value)}
          />
        </FormGroup>
        <div className="sql-studio-function-parameters">
          <strong>{i18n.t("sqlStudio.function.parameters")}</strong>
          {parameterNames.length ? (
            <div>{parameterNames.map((parameter) => <code key={parameter}>@{parameter}</code>)}</div>
          ) : (
            <span>{i18n.t("sqlStudio.function.noParameters")}</span>
          )}
        </div>
        <footer>
          <Button disabled={publishing} onClick={onClose}>{i18n.t("common.close")}</Button>
          <Button
            disabled={!name.trim() || !apiNameValid}
            icon="cloud-upload"
            intent="primary"
            loading={publishing}
            onClick={() => onPublish(name.trim(), apiName.trim())}
          >
            {i18n.t("sqlStudio.function.publish")}
          </Button>
        </footer>
      </section>
    </div>
  );
}
