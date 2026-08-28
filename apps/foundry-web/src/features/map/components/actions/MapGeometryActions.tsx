import type { WriteProposalRecord } from "#shared/actions";
import {
  Button,
  Callout,
  Dialog,
  DialogBody,
  DialogFooter,
  Menu,
  MenuItem,
  Popover,
  Tag
} from "@blueprintjs/core";
import { useState } from "react";
import { useI18n } from "../../../../i18n/context";
import { actionTitle } from "../../model/actions/mapActions";
import {
  mapGeometryActionBinding,
  mapGeometryActionOperatorParameters
} from "../../model/actions/mapGeometryActions";
import type { MapDrawing } from "../../model/tools/mapTools";
import { useMapGeometryActionRuntime } from "../../runtime/hooks/useMapGeometryActionRuntime";
import { MapActionParameterField } from "./MapObjectActions";

export function MapGeometryActions({
  actionParameterDefaults,
  availableActionIds,
  drawing,
  onActionApplied,
  projectId
}: {
  actionParameterDefaults?: Readonly<Record<string, Readonly<Record<string, string>>>>;
  availableActionIds?: readonly string[];
  drawing: MapDrawing;
  onActionApplied?: (proposal: WriteProposalRecord) => void;
  projectId?: string;
}) {
  const i18n = useI18n();
  const [dialogOpen, setDialogOpen] = useState(false);
  const runtime = useMapGeometryActionRuntime({
    actionParameterDefaults,
    availableActionIds,
    drawing,
    onActionApplied,
    projectId
  });
  const binding = runtime.selectedAction
    ? mapGeometryActionBinding(runtime.selectedAction, drawing)
    : null;
  const parameters = runtime.selectedAction && binding
    ? mapGeometryActionOperatorParameters(runtime.selectedAction, binding)
    : [];

  if (runtime.registryLoading || runtime.registryError || !runtime.actions.length) {
    return null;
  }

  return (
    <>
      <Popover
        content={(
          <Menu>
            {runtime.actions.map((action) => (
              <MenuItem
                key={action.id}
                icon="endorsed"
                onClick={() => {
                  runtime.onSelectAction(action.id);
                  setDialogOpen(true);
                }}
                text={actionTitle(action)}
              />
            ))}
          </Menu>
        )}
        placement="bottom-start"
      >
        <Button
          icon="endorsed"
          minimal
          rightIcon="caret-down"
          small
          text={i18n.t("map.actions")}
        />
      </Popover>
      <Dialog
        className="map-geometry-actions-dialog"
        isOpen={dialogOpen}
        onClose={() => setDialogOpen(false)}
        title={runtime.selectedAction ? actionTitle(runtime.selectedAction) : i18n.t("map.actions")}
      >
        <DialogBody>
          {runtime.selectedAction ? (
            <div className="map-object-actions">
              <div className="map-object-actions__summary">
                <span>{runtime.selectedAction.description}</span>
                <div>
                  <Tag minimal intent="warning">{i18n.t("map.proposalOnly")}</Tag>
                  {runtime.selectedAction.approvalRequired ? (
                    <Tag minimal icon="lock">{i18n.t("map.approvalRequired")}</Tag>
                  ) : null}
                </div>
              </div>
              <Callout compact icon="geosearch">
                {i18n.t("map.geometryActionBinding")}
              </Callout>
              {parameters.length ? (
                <div className="map-object-actions__form">
                  {parameters.map((parameter) => (
                    <MapActionParameterField
                      key={parameter.id}
                      parameter={parameter}
                      value={runtime.drafts[parameter.id] ?? ""}
                      onChange={(value) => runtime.onDraftChange(parameter.id, value)}
                    />
                  ))}
                </div>
              ) : null}
              {runtime.submissionError ? (
                <Callout compact intent="danger">
                  {parameters.some(({ id }) => id === runtime.submissionError)
                    ? i18n.t("map.actionRequiredInput")
                    : runtime.submissionError}
                </Callout>
              ) : null}
              {runtime.proposal ? (
                <Callout compact intent="success" title={i18n.t("map.actionProposalCreated")}>
                  {runtime.proposal.proposalId}
                </Callout>
              ) : null}
            </div>
          ) : null}
        </DialogBody>
        <DialogFooter actions={(
          <>
            <Button onClick={() => setDialogOpen(false)}>
              {i18n.t(runtime.proposal ? "common.close" : "common.cancel")}
            </Button>
            <Button
              disabled={!runtime.selectedAction || Boolean(runtime.proposal)}
              icon="endorsed"
              intent="primary"
              loading={runtime.submitting}
              onClick={() => void runtime.onSubmitProposal()}
              text={i18n.t("map.createActionProposal")}
            />
          </>
        )} />
      </Dialog>
    </>
  );
}
