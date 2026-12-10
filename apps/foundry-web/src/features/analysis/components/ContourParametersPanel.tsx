import { Button, Icon, Tag } from "@blueprintjs/core";
import { useI18n } from "../../../i18n/context";

export type ContourParameterType = "String" | "Integer" | "Double" | "Boolean";

export type ContourParameterDraft = {
  name: string;
  defaultValue: string;
  type: ContourParameterType;
};

export type ContourParameter = ContourParameterDraft & {
  id: string;
  savedAt: string;
};

export const DEFAULT_CONTOUR_PARAMETER_DRAFT: ContourParameterDraft = {
  name: "Plant",
  defaultValue: "Austin",
  type: "String"
};

export function contourParameterId(name: string) {
  return name.trim().toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "parameter";
}

export function saveContourParameterDraft(draft: ContourParameterDraft, savedAt = "2026-06-15T00:00:00.000Z"): ContourParameter {
  const name = draft.name.trim() || DEFAULT_CONTOUR_PARAMETER_DRAFT.name;
  return {
    id: contourParameterId(name),
    name,
    defaultValue: draft.defaultValue.trim(),
    type: draft.type,
    savedAt
  };
}

export function ContourParametersPanel({
  canEdit,
  draft,
  open,
  parameters,
  onClose,
  onCreate,
  onDraftChange,
  onSave
}: {
  canEdit: boolean;
  draft: ContourParameterDraft;
  open: boolean;
  parameters: ContourParameter[];
  onClose: () => void;
  onCreate: () => void;
  onDraftChange: (draft: ContourParameterDraft) => void;
  onSave: () => void;
}) {
  const i18n = useI18n();

  if (!open) return null;

  return (
    <aside className="contour-parameters-panel" aria-label={i18n.t("contourAnalysis.parameters")}>
      <header className="contour-parameters-panel-header">
        <span>
          <Icon icon="variable" size={15} />
          <strong>{i18n.t("contourAnalysis.parameters")}</strong>
        </span>
        <Button aria-label={i18n.t("common.close")} icon="cross" minimal onClick={onClose} small />
      </header>

      {parameters.length === 0 ? (
        <section className="contour-parameters-empty">
          <Icon icon="variable" size={28} />
          <strong>{i18n.t("contourAnalysis.noParameters")}</strong>
          <span>{i18n.t("contourAnalysis.noParametersDescription")}</span>
          <Button disabled={!canEdit} icon="plus" intent="primary" onClick={onCreate} small>
            {i18n.t("contourAnalysis.createParameter")}
          </Button>
        </section>
      ) : (
        <section className="contour-parameters-list" aria-label={i18n.t("contourAnalysis.savedParameters")}>
          {parameters.map((parameter) => (
            <article className="contour-parameter-card" key={parameter.id}>
              <div>
                <strong>{parameter.name}</strong>
                <span>{parameter.defaultValue || i18n.t("contourAnalysis.emptyDefaultValue")}</span>
              </div>
              <Tag minimal>{parameter.type}</Tag>
            </article>
          ))}
          <Button disabled={!canEdit} icon="plus" minimal onClick={onCreate} small>
            {i18n.t("contourAnalysis.createParameter")}
          </Button>
        </section>
      )}

      <section className="contour-parameter-editor" aria-label={i18n.t("contourAnalysis.createParameter")}>
        <label>
          <span>{i18n.t("contourAnalysis.parameterName")}</span>
          <input
            disabled={!canEdit}
            onChange={(event) => onDraftChange({ ...draft, name: event.currentTarget.value })}
            value={draft.name}
          />
        </label>
        <label>
          <span>{i18n.t("contourAnalysis.defaultValue")}</span>
          <input
            disabled={!canEdit}
            onChange={(event) => onDraftChange({ ...draft, defaultValue: event.currentTarget.value })}
            value={draft.defaultValue}
          />
        </label>
        <label>
          <span>{i18n.t("contourAnalysis.parameterType")}</span>
          <select
            disabled={!canEdit}
            onChange={(event) => onDraftChange({ ...draft, type: event.currentTarget.value as ContourParameterType })}
            value={draft.type}
          >
            <option value="String">{i18n.t("contourAnalysis.parameterTypes.string")}</option>
            <option value="Integer">{i18n.t("contourAnalysis.parameterTypes.integer")}</option>
            <option value="Double">{i18n.t("contourAnalysis.parameterTypes.double")}</option>
            <option value="Boolean">{i18n.t("contourAnalysis.parameterTypes.boolean")}</option>
          </select>
        </label>
        <Button disabled={!canEdit} icon="floppy-disk" intent="success" onClick={onSave} small>
          {i18n.t("contourAnalysis.saveParameter")}
        </Button>
      </section>
    </aside>
  );
}
