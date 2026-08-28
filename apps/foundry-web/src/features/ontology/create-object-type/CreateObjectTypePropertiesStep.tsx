import type { Ref } from "react";
import type { CreateObjectTypeProperty, OntologyInterface, ValueType } from "../../../shared/types";
import { CreateObjectTypePropertiesInterfaceStrip } from "./CreateObjectTypePropertiesInterfaceStrip";
import { CreateObjectTypePropertiesTable } from "./CreateObjectTypePropertiesTable";
import { CreateObjectTypeTitlePropertyFields } from "./CreateObjectTypeTitlePropertyFields";
import type { TitlePickerPosition } from "./useCreateObjectTypeTitlePickerState";

type CreateObjectTypePropertiesStepProps = {
  previewTitleProperty?: CreateObjectTypeProperty;
  primaryKeyId: string;
  interfaces: OntologyInterface[];
  interfaceIds: string[];
  properties: CreateObjectTypeProperty[];
  valueTypes?: ValueType[];
  propertyOptions: CreateObjectTypeProperty[];
  selectedTitleProperty?: CreateObjectTypeProperty;
  titlePickerMenuRef: Ref<HTMLDivElement>;
  titlePickerOpen: boolean;
  titlePickerPosition: TitlePickerPosition | null;
  titlePickerRef: Ref<HTMLDivElement>;
  titlePropertyId: string;
  titlePropertyOptions: CreateObjectTypeProperty[];
  titlePropertyQuery: string;
  titleTriggerRef: Ref<HTMLButtonElement>;
  onAddProperty: () => void;
  onInterfaceToggle: (interfaceId: string) => void;
  onOpenTitlePicker: () => void;
  onPrimaryKeyChange: (propertyId: string) => void;
  onPropertyChange: (index: number, patch: Partial<CreateObjectTypeProperty>) => void;
  onRemoveProperty: (index: number) => void;
  onSelectTitleProperty: (propertyId: string) => void;
  onTitlePreviewPropertyChange: (propertyId: string) => void;
  onTitlePropertyQueryChange: (query: string) => void;
};

export function CreateObjectTypePropertiesStep({
  previewTitleProperty,
  primaryKeyId,
  interfaces,
  interfaceIds,
  properties,
  valueTypes,
  propertyOptions,
  selectedTitleProperty,
  titlePickerMenuRef,
  titlePickerOpen,
  titlePickerPosition,
  titlePickerRef,
  titlePropertyId,
  titlePropertyOptions,
  titlePropertyQuery,
  titleTriggerRef,
  onAddProperty,
  onInterfaceToggle,
  onOpenTitlePicker,
  onPrimaryKeyChange,
  onPropertyChange,
  onRemoveProperty,
  onSelectTitleProperty,
  onTitlePreviewPropertyChange,
  onTitlePropertyQueryChange
}: CreateObjectTypePropertiesStepProps) {
  return (
    <div className="object-wizard-stack object-wizard-properties-step">
      <CreateObjectTypePropertiesInterfaceStrip
        interfaceIds={interfaceIds}
        interfaces={interfaces}
        onInterfaceToggle={onInterfaceToggle}
      />
      <CreateObjectTypeTitlePropertyFields
        previewTitleProperty={previewTitleProperty}
        primaryKeyId={primaryKeyId}
        propertyOptions={propertyOptions}
        selectedTitleProperty={selectedTitleProperty}
        titlePickerMenuRef={titlePickerMenuRef}
        titlePickerOpen={titlePickerOpen}
        titlePickerPosition={titlePickerPosition}
        titlePickerRef={titlePickerRef}
        titlePropertyId={titlePropertyId}
        titlePropertyOptions={titlePropertyOptions}
        titlePropertyQuery={titlePropertyQuery}
        titleTriggerRef={titleTriggerRef}
        onOpenTitlePicker={onOpenTitlePicker}
        onPrimaryKeyChange={onPrimaryKeyChange}
        onSelectTitleProperty={onSelectTitleProperty}
        onTitlePreviewPropertyChange={onTitlePreviewPropertyChange}
        onTitlePropertyQueryChange={onTitlePropertyQueryChange}
      />
      <CreateObjectTypePropertiesTable
        primaryKeyId={primaryKeyId}
        properties={properties}
        valueTypes={valueTypes}
        titlePropertyId={titlePropertyId}
        onAddProperty={onAddProperty}
        onPropertyChange={onPropertyChange}
        onRemoveProperty={onRemoveProperty}
      />
    </div>
  );
}
