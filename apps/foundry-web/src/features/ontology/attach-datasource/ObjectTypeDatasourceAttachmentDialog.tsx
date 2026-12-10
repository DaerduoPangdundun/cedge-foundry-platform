import {
  Button,
  Callout,
  DialogBody,
  DialogFooter,
  HTMLTable,
  Tag
} from "@blueprintjs/core";
import { useMemo, useState } from "react";
import { LocalizedDialog } from "../../../components/LocalizedDialog";
import type { I18nApi } from "../../../i18n";
import type { CreateObjectTypeInitialState } from "../../../shared/create-object-type-model";
import type { ObjectType, ObjectTypeConfigSaveResult } from "../../../shared/types";
import { objectTypeDisplayName } from "../../../shared/foundry-model";
import { buildObjectTypeDatasourceAttachmentPlan } from "./ObjectTypeDatasourceAttachmentModel";

export function ObjectTypeDatasourceAttachmentDialog({
  i18n,
  incoming,
  open,
  saving,
  target,
  onAttach,
  onClose
}: {
  i18n: I18nApi;
  incoming: CreateObjectTypeInitialState;
  open: boolean;
  saving: boolean;
  target: ObjectType;
  onAttach: (objectType: ObjectType, alreadyAttached: boolean) => Promise<ObjectTypeConfigSaveResult>;
  onClose: () => void;
}) {
  const plan = useMemo(
    () => buildObjectTypeDatasourceAttachmentPlan(target, incoming),
    [incoming, target]
  );
  const blocked = Boolean(plan.blockingReason || plan.conflicts.length || plan.propertyOwnershipConflicts.length || !plan.mergedObjectType);
  const targetName = objectTypeDisplayName(target, i18n);
  const actionLabel = i18n.t(plan.alreadyAttached ? "detail.openExistingObject" : "detail.attachDatasourceAction");
  const [saveError, setSaveError] = useState("");

  async function attachDatasource() {
    if (saving || blocked || !plan.mergedObjectType) return;
    setSaveError("");
    const result = await onAttach(plan.mergedObjectType, plan.alreadyAttached);
    if (result.status === "failed") setSaveError(result.message);
  }

  return (
    <LocalizedDialog
      className="object-type-datasource-attachment-dialog"
      icon="data-connection"
      isOpen={open}
      onClose={saving ? undefined : onClose}
      title={i18n.t("detail.attachDatasourceTitle", { objectType: targetName })}
    >
      <DialogBody>
        <p>{i18n.t("detail.attachDatasourceDescription")}</p>
        <Callout
          icon={blocked ? "error" : plan.alreadyAttached ? "tick-circle" : "info-sign"}
          intent={blocked ? "danger" : plan.alreadyAttached ? "success" : "primary"}
          title={plan.datasourceName || plan.datasourceId}
        >
          {plan.blockingReason
            ? i18n.t(`detail.attachDatasourceBlocked.${plan.blockingReason}`)
            : plan.alreadyAttached
              ? i18n.t("detail.attachDatasourceAlreadyAttached")
              : i18n.t("detail.attachDatasourceGovernance")}
        </Callout>
        {saveError ? <Callout intent="danger" role="alert">{saveError}</Callout> : null}

        <div className="object-type-datasource-attachment-summary">
          <Tag minimal intent="success">
            {i18n.t("detail.attachDatasourceMatched", { count: i18n.number(plan.matchedPropertyIds.length) })}
          </Tag>
          <Tag minimal intent={plan.addedProperties.length ? "primary" : "none"}>
            {i18n.t("detail.attachDatasourceAdded", { count: i18n.number(plan.addedProperties.length) })}
          </Tag>
          <Tag minimal intent={plan.conflicts.length ? "danger" : "success"}>
            {i18n.t("detail.attachDatasourceConflicts", { count: i18n.number(plan.conflicts.length) })}
          </Tag>
        </div>

        {plan.addedProperties.length ? (
          <>
            <h4>{i18n.t("detail.attachDatasourceNewProperties")}</h4>
            <HTMLTable bordered compact striped>
              <thead>
                <tr>
                  <th>{i18n.t("detail.property")}</th>
                  <th>{i18n.t("detail.type")}</th>
                  <th>{i18n.t("detail.sourceColumn")}</th>
                </tr>
              </thead>
              <tbody>
                {plan.addedProperties.map((property) => (
                  <tr key={property.id}>
                    <td>{property.id}</td>
                    <td>{property.type}</td>
                    <td>{property.sourceField ?? property.id}</td>
                  </tr>
                ))}
              </tbody>
            </HTMLTable>
          </>
        ) : null}

        {plan.conflicts.length ? (
          <>
            <h4>{i18n.t("detail.attachDatasourceTypeConflicts")}</h4>
            <HTMLTable bordered compact>
              <thead>
                <tr>
                  <th>{i18n.t("detail.property")}</th>
                  <th>{i18n.t("detail.attachDatasourceExistingType")}</th>
                  <th>{i18n.t("detail.attachDatasourceIncomingType")}</th>
                </tr>
              </thead>
              <tbody>
                {plan.conflicts.map((conflict) => (
                  <tr key={conflict.propertyId}>
                    <td>{conflict.propertyId}</td>
                    <td>{conflict.existingType}</td>
                    <td>{conflict.incomingType}</td>
                  </tr>
                ))}
              </tbody>
            </HTMLTable>
          </>
        ) : null}
        {plan.propertyOwnershipConflicts.length ? (
          <Callout intent="danger" title={i18n.t("detail.attachDatasourceOwnershipConflicts")}>
            {plan.propertyOwnershipConflicts.join(", ")}
          </Callout>
        ) : null}
      </DialogBody>
      <DialogFooter
        actions={(
          <>
            <Button disabled={saving} onClick={onClose} text={i18n.t("common.cancel")} />
            <Button
              aria-label={actionLabel}
              disabled={blocked || saving}
              intent="primary"
              loading={saving}
              onClick={attachDatasource}
              text={actionLabel}
            />
          </>
        )}
      />
    </LocalizedDialog>
  );
}
