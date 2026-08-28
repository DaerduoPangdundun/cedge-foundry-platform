import { Icon, Tag } from "@blueprintjs/core";
import { useState } from "react";
import type { I18nApi } from "../../../i18n";
import type { AipControlSettingsResponse, AipRegisteredModel } from "../../../shared/types";
import type { ObjectPropertyRow } from "./ObjectTypeDetailModel";

export type VectorEmbeddingModelOption = {
  id: string;
  title: string;
  model: string;
  provider: string;
  status: string;
  endpoint: string;
  requestFormat: string;
  selected: boolean;
};

export type VectorPropertySettingsModel = {
  similarityFunction: string;
  defaultModelId: string;
  dimensionIssue: string;
  selectedModel: AipRegisteredModel | null;
  modelOptions: VectorEmbeddingModelOption[];
};

function embeddingModelOptions(
  aipControl: AipControlSettingsResponse | null | undefined,
  selectedModelId: string | undefined,
  i18n: I18nApi
): {
  defaultModelId: string;
  options: VectorEmbeddingModelOption[];
  selectedModel: AipRegisteredModel | null;
} {
  const models = aipControl?.settings.registeredModels.filter((model) => model.kind === "embedding") ?? [];
  const defaultModelId = aipControl?.settings.defaultEmbeddingModelId ?? "";
  const fallbackModel = models.find((model) => model.id === defaultModelId || model.model === defaultModelId)
    ?? models.find((model) => model.status === "enabled")
    ?? models[0]
    ?? null;
  const selectedModel = models.find((model) => model.id === selectedModelId || model.model === selectedModelId)
    ?? fallbackModel;
  return {
    defaultModelId,
    selectedModel,
    options: models.map((model) => {
      const endpoint = [model.apiBase, model.apiPath].filter(Boolean).join("");
      return {
        id: model.id,
        title: model.displayName || model.id,
        model: model.model,
        provider: model.provider,
        status: i18n.status(model.status),
        endpoint: endpoint || i18n.t("common.notAvailable"),
        requestFormat: model.requestFormat ?? i18n.t("common.notAvailable"),
        selected: selectedModel?.id === model.id
      };
    })
  };
}

export function vectorPropertySettingsModel(
  property: Pick<ObjectPropertyRow, "type">,
  i18n: I18nApi,
  aipControl?: AipControlSettingsResponse | null,
  selectedModelId?: string
): VectorPropertySettingsModel | null {
  if (property.type.trim().toLowerCase() !== "vector") return null;
  const { defaultModelId, options, selectedModel } = embeddingModelOptions(aipControl, selectedModelId, i18n);
  return {
    similarityFunction: i18n.t("detail.vector.similarity.cosine"),
    defaultModelId,
    selectedModel,
    dimensionIssue: i18n.t("detail.vector.dimensionIssue"),
    modelOptions: options
  };
}

export function VectorPropertySettings({
  aipControl,
  i18n,
  property
}: {
  aipControl: AipControlSettingsResponse | null;
  i18n: I18nApi;
  property: ObjectPropertyRow;
}) {
  const [selectedModelId, setSelectedModelId] = useState<string | undefined>();
  const settings = vectorPropertySettingsModel(property, i18n, aipControl, selectedModelId);
  if (!settings) return null;
  const selectedOption = settings.modelOptions.find((option) => option.selected) ?? null;

  return (
    <div className="vector-property-settings">
      <div className="vector-property-warning" role="status">
        <Icon icon="error" />
        <span>{settings.dimensionIssue}</span>
      </div>
      <label className="vector-property-field">
        <span>{i18n.t("detail.vector.similarityFunction")}</span>
        <select value={settings.similarityFunction} disabled>
          <option>{settings.similarityFunction}</option>
        </select>
      </label>
      <section className="vector-property-models" aria-label={i18n.t("detail.vector.embeddingModel")}>
        <h4>{i18n.t("detail.vector.registeredEmbeddingModels")}</h4>
        {settings.modelOptions.length ? settings.modelOptions.map((option) => (
          <label className={option.selected ? "vector-property-model selected" : "vector-property-model"} key={option.id}>
            <input
              checked={option.selected}
              name={`vector-registered-model-${property.id}`}
              onChange={() => setSelectedModelId(option.id)}
              type="radio"
            />
            <span>
              <strong>
                {option.title}
                {option.id === settings.defaultModelId ? <Tag minimal>{i18n.t("detail.vector.defaultModel")}</Tag> : null}
                <Tag minimal intent={option.status === i18n.status("enabled") ? "success" : undefined}>{option.status}</Tag>
              </strong>
              <small>{option.model}</small>
            </span>
          </label>
        )) : (
          <div className="vector-property-empty">
            <Icon icon="warning-sign" />
            <span>{i18n.t("detail.vector.noRegisteredModels")}</span>
          </div>
        )}
      </section>
      {selectedOption ? (
        <dl className="vector-property-model-metadata">
          <div>
            <dt>{i18n.t("detail.vector.provider")}</dt>
            <dd>{selectedOption.provider}</dd>
          </div>
          <div>
            <dt>{i18n.t("detail.vector.endpoint")}</dt>
            <dd>{selectedOption.endpoint}</dd>
          </div>
          <div>
            <dt>{i18n.t("detail.vector.requestFormat")}</dt>
            <dd>{selectedOption.requestFormat}</dd>
          </div>
        </dl>
      ) : null}
      <section className="vector-property-config">
        <h4>{i18n.t("detail.vector.configuration")}</h4>
        <label>
          <span>{i18n.t("objectWizard.titleProperty")}</span>
          <input checked={property.title} disabled type="checkbox" />
        </label>
        <label>
          <span>{i18n.t("detail.primaryKey")}</span>
          <input checked={property.required} disabled type="checkbox" />
        </label>
        <label>
          <span>{i18n.t("detail.required")}</span>
          <input checked={property.required} disabled type="checkbox" />
        </label>
      </section>
    </div>
  );
}
