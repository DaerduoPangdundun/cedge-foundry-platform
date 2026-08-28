import type { DataSource, OntologyInterface, OntologySourceMapping, ValueType } from "../../../shared/types";
import { CreateObjectTypeActionsStep } from "./CreateObjectTypeActionsStep";
import { CreateObjectTypeDatasourceStep } from "./CreateObjectTypeDatasourceStep";
import { CreateObjectTypeMetadataStep } from "./CreateObjectTypeMetadataStep";
import { CreateObjectTypePropertiesStep } from "./CreateObjectTypePropertiesStep";
import { CreateObjectTypeSaveLocationStep } from "./CreateObjectTypeSaveLocationStep";
import type { CreateObjectTypeWizardState } from "./useCreateObjectTypeWizardState";

export function CreateObjectTypeStepContent({
  dataSources,
  interfaces,
  valueTypes,
  sourceMappings,
  wizard
}: {
  dataSources: DataSource[];
  interfaces: OntologyInterface[];
  valueTypes?: ValueType[];
  sourceMappings: OntologySourceMapping[];
  wizard: CreateObjectTypeWizardState;
}) {
  if (wizard.activeStep === 0) {
    return (
      <CreateObjectTypeDatasourceStep
        backingDatasetLocation={wizard.backingDatasetLocation}
        backingMode={wizard.backingMode}
        dataSources={dataSources}
        datasourceId={wizard.datasourceId}
        hasBackingDataset={wizard.hasBackingDataset}
        permissionRowOpen={wizard.permissionRowOpen}
        sourceMappings={sourceMappings}
        selectedDatasourceSchema={wizard.selectedDatasourceSchema}
        selectedDatasourceColumnCount={wizard.selectedDatasourceColumnCount}
        selectedDatasourceHasKnownSchema={wizard.selectedDatasourceHasKnownSchema}
        onBackingModeChange={wizard.setBackingMode}
        onDatasourceIdChange={wizard.setDatasourceId}
        onOpenBackingDatasetDialog={wizard.openBackingDatasetDialog}
        onPermissionRowOpenChange={wizard.setPermissionRowOpen}
      />
    );
  }

  if (wizard.activeStep === 1) {
    return (
      <CreateObjectTypeMetadataStep
        description={wizard.description}
        developmentStatus={wizard.developmentStatus}
        displayVisibility={wizard.displayVisibility}
        groups={wizard.groups}
        groupIds={wizard.groupIds}
        icon={wizard.icon}
        iconColor={wizard.iconColor}
        id={wizard.id}
        name={wizard.name}
        pluralName={wizard.pluralName}
        onDescriptionChange={wizard.setDescription}
        onDevelopmentStatusChange={wizard.setDevelopmentStatus}
        onDisplayVisibilityChange={wizard.setDisplayVisibility}
        onApiNameChange={wizard.updateApiName}
        onApiNameClear={wizard.clearApiName}
        onGroupToggle={wizard.toggleGroup}
        onIconChange={wizard.setIcon}
        onIconColorChange={wizard.setIconColor}
        onNameChange={wizard.updateName}
        onNameClear={() => wizard.updateName("")}
        onPluralNameChange={wizard.updatePluralName}
        onPluralNameClear={wizard.clearPluralName}
      />
    );
  }

  if (wizard.activeStep === 2) {
    return (
      <CreateObjectTypePropertiesStep
        interfaces={interfaces}
        interfaceIds={wizard.interfaceIds}
        previewTitleProperty={wizard.previewTitleProperty}
        primaryKeyId={wizard.primaryKeyId}
        properties={wizard.properties}
        valueTypes={valueTypes}
        propertyOptions={wizard.primaryKeyOptions}
        selectedTitleProperty={wizard.selectedTitleProperty}
        titlePickerMenuRef={wizard.titlePickerMenuRef}
        titlePickerOpen={wizard.titlePickerOpen}
        titlePickerPosition={wizard.titlePickerPosition}
        titlePickerRef={wizard.titlePickerRef}
        titlePropertyId={wizard.titlePropertyId}
        titlePropertyOptions={wizard.titlePropertyOptions}
        titlePropertyQuery={wizard.titlePropertyQuery}
        titleTriggerRef={wizard.titleTriggerRef}
        onAddProperty={wizard.addProperty}
        onInterfaceToggle={wizard.toggleInterface}
        onOpenTitlePicker={wizard.openTitlePicker}
        onPrimaryKeyChange={wizard.setPrimaryKeyId}
        onPropertyChange={wizard.updateProperty}
        onRemoveProperty={wizard.removeProperty}
        onSelectTitleProperty={wizard.selectTitleProperty}
        onTitlePreviewPropertyChange={wizard.setTitlePreviewPropertyId}
        onTitlePropertyQueryChange={wizard.updateTitlePropertyQuery}
      />
    );
  }

  if (wizard.activeStep === 3) return (
    <CreateObjectTypeActionsStep
      generatedActionKinds={wizard.generatedActionKinds}
      generatedActionOptions={wizard.generatedActionOptions}
      submitterPrincipalId={wizard.submitterPrincipalId}
      submitterScope={wizard.submitterScope}
      submitterScopes={wizard.submitterScopes}
      submittingActionsOpen={wizard.submittingActionsOpen}
      onGeneratedActionToggle={wizard.toggleGeneratedAction}
      onSubmitterPrincipalIdChange={wizard.setSubmitterPrincipalId}
      onSubmitterScopeSelect={wizard.selectSubmitterScope}
      onSubmittingActionsOpenChange={wizard.setSubmittingActionsOpen}
    />
  );

  return (
    <CreateObjectTypeSaveLocationStep
      projectOptions={wizard.projectOptions}
      selectedProject={wizard.selectedProject}
      selectedProjectId={wizard.selectedProjectId}
      onProjectChange={wizard.setSelectedProjectId}
    />
  );
}
