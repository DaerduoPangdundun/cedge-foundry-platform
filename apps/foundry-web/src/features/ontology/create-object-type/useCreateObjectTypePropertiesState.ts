import { useEffect, useMemo, useState } from "react";
import {
  ontologyPropertyPrimaryKeyEligibility,
  ontologyPropertyTitleKeyEligibility
} from "#shared/ontology";
import type { CreateObjectTypeProperty } from "../../../shared/types";
import { defaultProperties, slugifyPropertyId } from "./CreateObjectTypeModel";

export function useCreateObjectTypePropertiesState() {
  const [properties, setProperties] = useState<CreateObjectTypeProperty[]>(defaultProperties);
  const [primaryKeyId, setPrimaryKeyId] = useState(defaultProperties[0].id);
  const [titlePropertyId, setTitlePropertyId] = useState("");

  const propertyOptions = useMemo(() => properties.filter((property) => property.id.trim()), [properties]);
  const primaryKeyOptions = useMemo(
    () => propertyOptions.filter((property) => ontologyPropertyPrimaryKeyEligibility(property.type) !== "invalid"),
    [propertyOptions]
  );
  const titleKeyOptions = useMemo(
    () => propertyOptions.filter((property) =>
      ontologyPropertyTitleKeyEligibility(property.type, property.arrayItemType) !== "invalid"
    ),
    [propertyOptions]
  );
  const normalizedPropertyIds = useMemo(() => propertyOptions.map((property) => slugifyPropertyId(property.id)), [propertyOptions]);
  const hasDuplicatePropertyIds = normalizedPropertyIds.length !== new Set(normalizedPropertyIds).size;
  const hasValidPropertyConfigurations = propertyOptions.every((property) => {
    if (property.type === "array") return Boolean(property.arrayItemType);
    if (property.type === "struct" || (property.type === "array" && property.arrayItemType === "struct")) {
      return Boolean(property.structFields?.length);
    }
    if (property.type === "media_reference") return Boolean(property.mediaSourceRid?.trim());
    return true;
  });
  const selectedTitleProperty = titleKeyOptions.find((property) => property.id === titlePropertyId);
  const hasPrimaryKeyProperty = primaryKeyOptions.some((property) => property.id === primaryKeyId);
  const hasTitleProperty = titleKeyOptions.some((property) => property.id === titlePropertyId);

  useEffect(() => {
    if (!primaryKeyOptions.length) {
      if (primaryKeyId) setPrimaryKeyId("");
    } else if (!hasPrimaryKeyProperty) {
      setPrimaryKeyId(primaryKeyOptions[0].id);
    }
    if (titlePropertyId && !hasTitleProperty) setTitlePropertyId("");
  }, [
    hasPrimaryKeyProperty,
    hasTitleProperty,
    primaryKeyId,
    primaryKeyOptions,
    titlePropertyId
  ]);

  function resetProperties(
    nextProperties = defaultProperties,
    nextPrimaryKeyId = defaultProperties[0]?.id ?? "",
    nextTitlePropertyId = ""
  ) {
    setProperties(nextProperties);
    setPrimaryKeyId(nextPrimaryKeyId);
    setTitlePropertyId(nextTitlePropertyId);
  }

  function updateProperty(index: number, patch: Partial<CreateObjectTypeProperty>) {
    const previousId = properties[index]?.id;
    const nextId = patch.id;
    setProperties((items) => items.map((item, itemIndex) => {
      if (itemIndex !== index) return item;
      const next = { ...item, ...patch };
      if (patch.id !== undefined) next.label = patch.id;
      if (patch.type !== undefined) {
        if (patch.type !== "array") delete next.arrayItemType;
        if (patch.type !== "struct") {
          delete next.structTypeId;
          delete next.structFields;
        } else {
          delete next.structTypeId;
          next.structFields = next.structFields?.length
            ? next.structFields
            : [{ id: "field_1", apiName: "field_1", label: "field_1", type: "string" }];
        }
        if (patch.arrayItemType === "struct" && !next.structFields?.length) {
          next.structFields = [{ id: "field_1", apiName: "field_1", label: "field_1", type: "string" }];
        }
        if (patch.type !== "media_reference") delete next.mediaSourceRid;
      }
      return next;
    }));
    if (nextId !== undefined && previousId !== undefined) {
      if (primaryKeyId === previousId) setPrimaryKeyId(nextId);
      if (titlePropertyId === previousId) setTitlePropertyId(nextId);
    }
  }

  function addProperty() {
    const nextIndex = properties.filter((property) => !property.sourceField?.trim()).length + 1;
    const nextId = `New property ${nextIndex}`;
    setProperties((items) => [
      ...items,
      { id: nextId, label: nextId, type: "string", required: false }
    ]);
  }

  function removeProperty(index: number) {
    setProperties((items) => {
      const removed = items[index];
      const next = items.filter((_, itemIndex) => itemIndex !== index);
      if (removed?.id === primaryKeyId) setPrimaryKeyId(next[0]?.id ?? "");
      if (removed?.id === titlePropertyId) setTitlePropertyId("");
      return next;
    });
  }

  return {
    hasDuplicatePropertyIds,
    hasValidPropertyConfigurations,
    hasPrimaryKeyProperty,
    hasTitleProperty,
    primaryKeyId,
    primaryKeyOptions,
    properties,
    propertyOptions,
    selectedTitleProperty,
    titleKeyOptions,
    titlePropertyId,
    addProperty,
    removeProperty,
    resetProperties,
    setPrimaryKeyId,
    setTitlePropertyId,
    updateProperty
  };
}
